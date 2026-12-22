import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalObjectStorage } from "@everlast-lm/cloud";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createTestApp, type TestApp } from "../../src/testing/index.ts";

/**
 * [022-guest-invitation-access] T034 — US5: Restricted guest account surface & FR-WM-04 tenant isolation
 * (FR-GA-06, FR-WM-01, FR-WM-04, NFR-SEC-02).
 */
describe("US5: Guest account restrictions & notebook isolation (FR-GA-06, FR-WM-04)", () => {
  let db: TestDatabase;
  let storageRoot: string;
  let app: TestApp;

  beforeAll(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-us5-"));
    const storage = new LocalObjectStorage({
      root: storageRoot,
      publicBaseUrl: "http://127.0.0.1:8080",
    });
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: "test-guest-secret-key-us5",
      },
      overrides: { storage },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  it("blocks guest access to account preferences and isolates owner notebooks from guests", async () => {
    const ownerToken = app.token("owner-isolation", { email: "owner@example.com" });
    const ownerAuth = { authorization: `Bearer ${ownerToken}`, "content-type": "application/json" };

    // Owner creates a private notebook and accesses /api/preferences normally.
    const ownerNbRes = await fetch(`${app.baseUrl}/api/notebooks`, {
      method: "POST",
      headers: ownerAuth,
      body: JSON.stringify({ title: "Owner Secret Notebook" }),
    });
    expect(ownerNbRes.status).toBe(201);
    const ownerNbId = ((await ownerNbRes.json()) as { notebook: { id: string } }).notebook.id;
    expect((await fetch(`${app.baseUrl}/api/preferences`, { headers: ownerAuth })).status).toBe(
      200,
    );

    // Onboard guest.
    const seeded = await seedTestGuestInvitation(db.pool);
    const redeemRes = await fetch(`${app.baseUrl}/guest/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: seeded.code }),
    });
    const { session_token: guestToken } = (await redeemRes.json()) as { session_token: string };
    const guestAuth = { authorization: `Bearer ${guestToken}`, "content-type": "application/json" };
    await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: guestAuth,
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });

    // Account settings endpoints are strictly blocked for guests (403 GuestAccountRestricted).
    const getPrefs = await fetch(`${app.baseUrl}/api/preferences`, { headers: guestAuth });
    expect(getPrefs.status).toBe(403);
    expect(((await getPrefs.json()) as { error: { code: string } }).error.code).toBe(
      "GuestAccountRestricted",
    );
    const patchPrefs = await fetch(`${app.baseUrl}/api/preferences`, {
      method: "PATCH",
      headers: guestAuth,
      body: JSON.stringify({ theme: "dark" }),
    });
    expect(patchPrefs.status).toBe(403);

    // Guest cannot access owner's notebook (FR-WM-04).
    const foreignRes = await fetch(`${app.baseUrl}/api/notebooks/${ownerNbId}`, {
      headers: guestAuth,
    });
    expect([403, 404]).toContain(foreignRes.status);

    // Guest creates and lists their own notebook normally.
    const guestNbRes = await fetch(`${app.baseUrl}/api/notebooks`, {
      method: "POST",
      headers: guestAuth,
      body: JSON.stringify({ title: "Guest Workspace Notebook" }),
    });
    expect(guestNbRes.status).toBe(201);
    const listRes = await fetch(`${app.baseUrl}/api/notebooks`, { headers: guestAuth });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as { notebooks: Array<{ title: string }> };
    expect(listed.notebooks.map((n) => n.title)).toEqual(["Guest Workspace Notebook"]);
  });
});
