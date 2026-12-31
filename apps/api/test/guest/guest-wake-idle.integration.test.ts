import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GcsGuestGateStorage,
  LocalObjectStorage,
  type SqlEnvironmentState,
  type SqlInstanceController,
} from "@everlast-lm/cloud";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createTestApp, type TestApp, type TestAppOptions } from "../../src/testing/index.ts";

/**
 * [022-guest-invitation-access] T017 — US2: Lazy DB boot while paused, pre-wake code/token validation
 * (0 DB starts on invalid), idempotent wake, 30-min idle auto-pause via OIDC-guarded /internal/idle-check,
 * and seamless re-wake for active returning guest (FR-GA-04, D16, D31, SC-004).
 */
describe("US2: Lazy wake-up & 30-min idle auto-pause (FR-GA-04, SC-004)", () => {
  let db: TestDatabase;
  let storageRoot: string;
  let storage: LocalObjectStorage;
  let gate: GcsGuestGateStorage;
  let sqlState: SqlEnvironmentState = "paused";
  let startCalls = 0;
  let pauseCalls = 0;
  let scheduledIdleChecks = 0;
  let nowMs = Date.now();
  let app: TestApp;

  const fakeSql: SqlInstanceController = {
    getState() {
      return Promise.resolve(sqlState);
    },
    ensureStarted() {
      if (sqlState === "ready") return Promise.resolve("ready");
      if (sqlState === "paused") {
        startCalls += 1;
        sqlState = "starting";
      }
      return Promise.resolve("starting");
    },
    pause() {
      if (sqlState !== "paused") {
        pauseCalls += 1;
        sqlState = "paused";
      }
      return Promise.resolve();
    },
  };

  const options = (): TestAppOptions => ({
    databaseUrl: db.url,
    env: {
      GUEST_ACCESS_ENABLED: "true",
      GUEST_CONTACT_EMAIL: "demo-owner@example.com",
      GUEST_SESSION_SECRET: "test-guest-secret-key-us2",
      GUEST_IDLE_PAUSE_MINUTES: "30",
    },
    overrides: {
      storage,
      sqlController: fakeSql,
      idleTaskScheduler: {
        scheduleIdleCheck: () => {
          scheduledIdleChecks += 1;
          return Promise.resolve();
        },
      },
      guestNow: () => new Date(nowMs),
    },
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-us2-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage, { now: () => new Date(nowMs), activityThrottleMs: 0 });
    app = await createTestApp(options());
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  it("rejects invalid codes while paused with 0 SQL starts, wakes once on valid code, auto-pauses after 30m idle, and re-wakes active guest", async () => {
    const seeded = await seedTestGuestInvitation(db.pool, {
      label: "us2-wake-guest",
      now: new Date(nowMs),
    });
    await gate.putInvitationManifest({
      codeHash: seeded.codeHash,
      invitationId: seeded.invitationId,
      guestUserId: seeded.guestUserId,
      inviteExpiresAt: seeded.inviteExpiresAt,
    });

    // While paused: /healthz is 200, /readyz is 503.
    expect((await fetch(`${app.baseUrl}/healthz`)).status).toBe(200);
    expect((await fetch(`${app.baseUrl}/readyz`)).status).toBe(503);

    // Invalid code triggers ZERO start calls.
    const badWake = await fetch(`${app.baseUrl}/guest/wake`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "definitely-not-a-valid-code" }),
    });
    expect(badWake.status).toBe(403);
    expect(startCalls).toBe(0);

    // Concurrent valid wake requests trigger at most 1 start call.
    const [w1, w2] = await Promise.all([
      fetch(`${app.baseUrl}/guest/wake`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: seeded.code }),
      }),
      fetch(`${app.baseUrl}/guest/wake`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: seeded.code }),
      }),
    ]);
    expect(w1.status).toBe(202);
    expect(w2.status).toBe(202);
    expect(startCalls).toBe(1);

    // Simulate Cloud SQL reaching RUNNABLE.
    sqlState = "ready";
    const wReady = await fetch(`${app.baseUrl}/guest/wake`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: seeded.code }),
    });
    expect(wReady.status).toBe(200);
    expect(await wReady.json()).toEqual({ state: "ready" });
    expect(scheduledIdleChecks).toBeGreaterThanOrEqual(1);

    // Redeem & accept disclaimer.
    const redeemRes = await fetch(`${app.baseUrl}/guest/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: seeded.code }),
    });
    expect(redeemRes.status).toBe(200);
    const { session_token: guestToken } = (await redeemRes.json()) as { session_token: string };
    await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });

    // Unauthenticated call to /internal/idle-check is rejected (403).
    const unauthIdle = await fetch(`${app.baseUrl}/internal/idle-check`, { method: "POST" });
    expect(unauthIdle.status).toBe(403);

    // Idle check before 30 min reschedules without pausing.
    const earlyIdle = await fetch(`${app.baseUrl}/internal/idle-check`, {
      method: "POST",
      headers: { "x-everlast-dev-idle-check": "1" },
    });
    expect(earlyIdle.status).toBe(200);
    expect(((await earlyIdle.json()) as { action: string }).action).toBe("rescheduled");
    expect(pauseCalls).toBe(0);

    // Advance clock by 31 minutes -> idle check pauses Cloud SQL.
    nowMs += 31 * 60 * 1000;
    const pauseRes = await fetch(`${app.baseUrl}/internal/idle-check`, {
      method: "POST",
      headers: { "x-everlast-dev-idle-check": "1" },
    });
    expect(pauseRes.status).toBe(200);
    expect(((await pauseRes.json()) as { action: string }).action).toBe("paused");
    expect(pauseCalls).toBe(1);
    expect(sqlState).toBe("paused");

    // Returning guest with valid non-expired token seamlessly re-wakes Cloud SQL!
    const reWake = await fetch(`${app.baseUrl}/guest/wake`, {
      method: "POST",
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(reWake.status).toBe(202);
    expect(startCalls).toBe(2);

    // Once ready again, guest continues using workspace without a new code.
    sqlState = "ready";
    const reReady = await fetch(`${app.baseUrl}/guest/wake`, {
      method: "POST",
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(reReady.status).toBe(200);
    const nbRes = await fetch(`${app.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(nbRes.status).toBe(200);
  });

  it("starts the database for the owner's sign-in and never for an invalid one (T054)", async () => {
    sqlState = "paused";
    await app.close();
    app = await createTestApp(options());
    startCalls = 0;
    const wake = (token: string) =>
      fetch(`${app.baseUrl}/guest/wake`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
    const owner = app.token("owner-wake");

    const refused = await fetch(`${app.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({
      error: { details: { environment_state: "paused" } },
    });
    expect((await wake("not-a-valid-token")).status).toBe(401);
    expect(startCalls).toBe(0);

    expect((await wake(owner)).status).toBe(202);
    expect(startCalls).toBe(1);
    sqlState = "ready";
    expect((await wake(owner)).status).toBe(200);
    const notebooks = await fetch(`${app.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${owner}` },
    });
    expect(notebooks.status).toBe(200);
  });
});
