import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type Server, type Socket } from "node:net";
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
import { DatabaseLifecycle } from "../../src/database/database-lifecycle.ts";
import { createTestApp, type TestApp } from "../../src/testing/index.ts";

/**
 * [022-guest-invitation-access] T055 — Cloud SQL reports RUNNABLE seconds after the start command, but PostgreSQL
 * accepts connections only minutes later and restarts once. The start screen must stay until the database can really
 * be used (FR-GA-04, FR-018, FR-019, D32). Found in the smoke check on dev, 2026-12-30.
 */

/** Forwards to the test database while it is open and refuses connections while it is closed. */
class DatabaseRelay {
  port = 0;
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();

  constructor(private readonly target: { host: string; port: number }) {}

  async open(): Promise<void> {
    const server = createServer((inbound) => {
      const outbound = connect(this.target);
      for (const socket of [inbound, outbound]) {
        this.sockets.add(socket);
        socket.on("error", () => undefined);
        socket.on("close", () => {
          this.sockets.delete(socket);
          inbound.destroy();
          outbound.destroy();
        });
      }
      inbound.pipe(outbound).pipe(inbound);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.port, "127.0.0.1", resolve);
    });
    this.port = (server.address() as { port: number }).port;
    this.server = server;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    for (const socket of this.sockets) socket.destroy();
    await closed;
  }
}

describe("T055: the environment is ready only when the database can be used (FR-GA-04, FR-018)", () => {
  let db: TestDatabase;
  let relay: DatabaseRelay;
  let relayUrl: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    const url = new URL(db.url);
    relay = new DatabaseRelay({ host: url.hostname, port: Number(url.port || 5432) });
    await relay.open();
    url.hostname = "127.0.0.1";
    url.port = String(relay.port);
    relayUrl = url.toString();
    await relay.close();
  });

  afterAll(async () => {
    await relay.close();
    await db.drop();
  });

  describe("POST /guest/wake", () => {
    let storageRoot: string;
    let gate: GcsGuestGateStorage;
    let app: TestApp;
    let sqlState: SqlEnvironmentState = "paused";
    let startCalls = 0;
    let scheduledIdleChecks = 0;

    // Like Cloud SQL: "ready" directly after the start command, long before PostgreSQL accepts connections.
    const earlySql: SqlInstanceController = {
      getState: () => Promise.resolve(sqlState),
      ensureStarted: () => {
        if (sqlState === "ready") return Promise.resolve("ready");
        startCalls += 1;
        sqlState = "ready";
        return Promise.resolve("starting");
      },
      pause: () => {
        sqlState = "paused";
        return Promise.resolve();
      },
    };

    const post = (path: string, body: unknown) =>
      fetch(`${app.baseUrl}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    beforeAll(async () => {
      storageRoot = mkdtempSync(join(tmpdir(), "everlast-t055-"));
      const storage = new LocalObjectStorage({
        root: storageRoot,
        publicBaseUrl: "http://127.0.0.1:8080",
      });
      gate = new GcsGuestGateStorage(storage, { activityThrottleMs: 0 });
      app = await createTestApp({
        databaseUrl: relayUrl,
        env: {
          GUEST_ACCESS_ENABLED: "true",
          GUEST_CONTACT_EMAIL: "demo-owner@example.com",
          GUEST_SESSION_SECRET: "test-guest-secret-key-t055",
        },
        overrides: {
          storage,
          sqlController: earlySql,
          idleTaskScheduler: {
            scheduleIdleCheck: () => {
              scheduledIdleChecks += 1;
              return Promise.resolve();
            },
          },
        },
      });
    });

    afterAll(async () => {
      await app.close();
      rmSync(storageRoot, { recursive: true, force: true });
    });

    it("answers starting until a connection works, then opens the invitation", async () => {
      const seeded = await seedTestGuestInvitation(db.pool, { label: "t055", now: new Date() });
      await gate.putInvitationManifest({
        codeHash: seeded.codeHash,
        invitationId: seeded.invitationId,
        guestUserId: seeded.guestUserId,
        inviteExpiresAt: seeded.inviteExpiresAt,
      });
      const wake = () => post("/guest/wake", { code: seeded.code });

      for (let poll = 0; poll < 3; poll++) {
        const starting = await wake();
        expect(starting.status).toBe(202);
        expect(await starting.json()).toMatchObject({ state: "starting" });
      }
      expect(startCalls).toBe(1);
      // Each scheduled check starts a chain of its own, so polling must not add more of them.
      expect(scheduledIdleChecks).toBe(1);

      await relay.open();
      const ready = await wake();
      expect(ready.status).toBe(200);
      expect(await ready.json()).toEqual({ state: "ready" });

      // The connection is lost without the API pausing the database itself.
      await relay.close();
      expect((await wake()).status).toBe(202);
      await relay.open();
      expect((await wake()).status).toBe(200);

      expect((await post("/guest/redeem", { code: seeded.code })).status).toBe(200);
      await relay.close();
    });
  });

  describe("DatabaseLifecycle.tryReady", () => {
    it("waits until the server has been up for the settling time", async () => {
      const settling = new DatabaseLifecycle({
        databaseUrl: db.url,
        lazy: true,
        minUptimeSeconds: 10 * 365 * 24 * 3600,
      });
      expect(await settling.tryReady()).toBe(false);
      expect(settling.state).toBe("paused");

      const settled = new DatabaseLifecycle({
        databaseUrl: db.url,
        lazy: true,
        minUptimeSeconds: 0,
      });
      expect(await settled.tryReady()).toBe(true);
      expect(settled.isReady()).toBe(true);
      await settled.suspend();
    });

    it("reports a real failure instead of waiting for it", async () => {
      const missing = new URL(db.url);
      missing.pathname = "/no_such_database_t055";
      const lifecycle = new DatabaseLifecycle({ databaseUrl: missing.toString(), lazy: true });
      await expect(lifecycle.tryReady()).rejects.toMatchObject({ code: "3D000" });
    });
  });
});
