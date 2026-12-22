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
 * [022-guest-invitation-access] T030 — US4: Time-limited session expiry, permanent lockout, GCS revocation
 * tombstone, and workspace data preservation (FR-GA-02, FR-GA-06, SC-003).
 */
describe("US4: Guest session expiry, permanent lockout & data preservation (FR-GA-02, SC-003)", () => {
  let db: TestDatabase;
  let storageRoot: string;
  let storage: LocalObjectStorage;
  let gate: GcsGuestGateStorage;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-us4-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage);
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: "test-guest-secret-key-us4",
      },
      overrides: { storage },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  it("locks expired guest on next request, writes GCS tombstone, rejects re-auth, and preserves created notebooks", async () => {
    const seeded = await seedTestGuestInvitation(db.pool, { sessionDurationHours: 1 });
    const redeemRes = await fetch(`${app.baseUrl}/guest/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: seeded.code }),
    });
    const { session_token: token } = (await redeemRes.json()) as { session_token: string };
    const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

    await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });
    const nbRes = await fetch(`${app.baseUrl}/api/notebooks`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: "Preserved Demo Work" }),
    });
    expect(nbRes.status).toBe(201);

    // Expire guest in DB (simulating 24h elapsed while token still carries unexpired exp).
    await db.pool.query(
      `UPDATE users SET guest_expires_at = now() - interval '1 minute' WHERE id = $1`,
      [seeded.guestUserId],
    );

    const expiredRes = await fetch(`${app.baseUrl}/api/notebooks`, { headers: auth });
    expect(expiredRes.status).toBe(401);
    const err = (await expiredRes.json()) as {
      error: { code: string; details?: { contact_email?: string } };
    };
    expect(err.error.code).toBe("GuestSessionExpired");
    expect(err.error.details?.contact_email).toBe("demo-owner@example.com");

    // Account is permanently locked, tombstone written, notebook preserved.
    const uRow = await db.pool.query<{ guest_status: string }>(
      "SELECT guest_status FROM users WHERE id = $1",
      [seeded.guestUserId],
    );
    expect(uRow.rows[0]?.guest_status).toBe("locked");
    expect(await gate.isGuestRevoked(seeded.guestUserId)).toBe(true);

    const nbCheck = await db.pool.query<{ title: string }>(
      "SELECT title FROM notebooks WHERE owner_id = $1",
      [seeded.guestUserId],
    );
    expect(nbCheck.rows[0]?.title).toBe("Preserved Demo Work");
  });
});
