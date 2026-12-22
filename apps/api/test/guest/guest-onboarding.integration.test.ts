import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsGuestGateStorage, LocalObjectStorage } from "@everlast-lm/cloud";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createTestApp, type TestApp } from "../../src/testing/index.ts";

/**
 * [022-guest-invitation-access] T012 — US1: One-time invitation redemption & mandatory disclaimer gate
 * (FR-GA-01, FR-GA-03, FR-GA-06, SC-001, SC-002).
 */
describe("US1: Guest onboarding, single-use redemption & disclaimer gate (FR-GA-01, FR-GA-03)", () => {
  let db: TestDatabase;
  let storageRoot: string;
  let storage: LocalObjectStorage;
  let gate: GcsGuestGateStorage;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-us1-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage);
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: "test-guest-secret-key-us1",
      },
      overrides: { storage },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  it("exposes guest config with configured owner contact email (FR-GA-06)", async () => {
    const res = await fetch(`${app.baseUrl}/guest/config`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      enabled: true,
      contact_email: "demo-owner@example.com",
    });
  });

  it("redeems a valid code atomically, blocks workspace until disclaimer accepted, and rejects reuse (SC-001, SC-002)", async () => {
    const seeded = await seedTestGuestInvitation(db.pool, { label: "us1-guest" });
    await gate.putInvitationManifest({
      codeHash: seeded.codeHash,
      invitationId: seeded.invitationId,
      guestUserId: seeded.guestUserId,
      inviteExpiresAt: seeded.inviteExpiresAt,
    });

    // Concurrent redemption: exactly 1 winner.
    const responses = await Promise.all([
      fetch(`${app.baseUrl}/guest/redeem`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: seeded.code }),
      }),
      fetch(`${app.baseUrl}/guest/redeem`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: seeded.code }),
      }),
    ]);
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 403]);
    const winnerRes = responses.find((r) => r.status === 200)!;
    const loserRes = responses.find((r) => r.status === 403)!;

    const loserBody = (await loserRes.json()) as {
      error: { code: string; details?: { contact_email?: string } };
    };
    expect(loserBody.error.code).toBe("GuestInvitationInvalid");
    expect(loserBody.error.details?.contact_email).toBe("demo-owner@example.com");

    const redeemed = (await winnerRes.json()) as {
      session_token: string;
      disclaimer_accepted: boolean;
      contact_email: string;
      email?: unknown;
      subject?: unknown;
    };
    expect(redeemed.session_token.startsWith("everlast_gst_v1.")).toBe(true);
    expect(redeemed.disclaimer_accepted).toBe(false);
    expect(redeemed.contact_email).toBe("demo-owner@example.com");
    expect(redeemed.email).toBeUndefined();
    expect(redeemed.subject).toBeUndefined();

    // GCS pre-wake manifest must now be marked redeemed.
    expect((await gate.readInvitationManifest(seeded.codeHash))?.status).toBe("redeemed");

    // Workspace APIs MUST return 403 DisclaimerRequired before acceptance.
    const blockedNotebooks = await fetch(`${app.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${redeemed.session_token}` },
    });
    expect(blockedNotebooks.status).toBe(403);
    expect(((await blockedNotebooks.json()) as { error: { code: string } }).error.code).toBe(
      "DisclaimerRequired",
    );

    // GET /guest/session is allowed before disclaimer.
    const sessionRes = await fetch(`${app.baseUrl}/guest/session`, {
      headers: { authorization: `Bearer ${redeemed.session_token}` },
    });
    expect(sessionRes.status).toBe(200);

    // Rejects disclaimer accept with acknowledged: false.
    const badAccept = await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${redeemed.session_token}`,
      },
      body: JSON.stringify({ acknowledged: false, disclaimer_version: "v1" }),
    });
    expect(badAccept.status).toBe(422);

    // Accepts disclaimer and unlocks workspace.
    const acceptRes = await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${redeemed.session_token}`,
      },
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });
    expect(acceptRes.status).toBe(200);
    const acceptBody = (await acceptRes.json()) as {
      disclaimer_accepted: boolean;
      disclaimer_accepted_at: string;
      disclaimer_version: string;
    };
    expect(acceptBody.disclaimer_accepted).toBe(true);
    expect(acceptBody.disclaimer_version).toBe("v1");

    // Idempotent repeat acceptance keeps timestamp.
    const repeatAccept = await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${redeemed.session_token}`,
      },
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });
    expect(repeatAccept.status).toBe(200);
    expect(
      ((await repeatAccept.json()) as { disclaimer_accepted_at: string }).disclaimer_accepted_at,
    ).toBe(acceptBody.disclaimer_accepted_at);

    // Workspace is now unlocked.
    const unlockedNotebooks = await fetch(`${app.baseUrl}/api/notebooks`, {
      headers: { authorization: `Bearer ${redeemed.session_token}` },
    });
    expect(unlockedNotebooks.status).toBe(200);
  });
});
