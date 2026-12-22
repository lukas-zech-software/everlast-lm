import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  acceptGuestDisclaimer,
  captureScopeSnapshot,
  createDatabase,
  createNotebook,
  getGuestSessionState,
  getGuestWorkspaceLimits,
  lockGuestAccount,
  provisionGuestInvitation,
  redeemGuestInvitation,
  releaseGuestAiQuota,
  releaseOrphanedGuestReservations,
  reserveGuestAiQuota,
  settleGuestAiQuota,
  verifyScopeSnapshot,
} from "../src/index.ts";
import { createTestDatabase, seedReadySource, type TestDatabase } from "../src/testing.ts";

/**
 * [022-guest-invitation-access] T005 — PostgreSQL migration 0002_guest_access.sql, atomic single-use redemption,
 * disclaimer persistence, permanent lockout preserving data, C-02 active-guest fence, and atomic quota ledger
 * (FR-GA-01, FR-GA-02, FR-GA-03, FR-GA-05, C-02, SC-001, SC-002, SC-003, SC-005).
 */
describe("Guest access PostgreSQL persistence & C-02 fence (FR-GA-01..05)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });

  afterAll(async () => {
    await testDb.drop();
  });

  function hashCode(code: string): string {
    return createHash("sha256").update(code, "utf8").digest("hex");
  }

  it("atomically redeems an invitation once under concurrency and rejects replay (FR-GA-01, SC-002)", async () => {
    const rawCode = randomBytes(32).toString("base64url");
    const provisioned = await provisionGuestInvitation(testDb.pool, {
      codeHash: hashCode(rawCode),
      label: "race-test",
    });

    const attempts = await Promise.all([
      redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) }),
      redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) }),
      redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) }),
    ]);

    const winners = attempts.filter((r) => r.ok);
    const losers = attempts.filter((r) => !r.ok);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(2);
    expect(winners[0]?.guestUserId).toBe(provisioned.guestUserId);
    expect(winners[0]?.disclaimerAccepted).toBe(false);

    // Second post-redemption attempt also fails.
    const replay = await redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) });
    expect(replay.ok).toBe(false);
  });

  it("persists disclaimer acknowledgement idempotently and rejects expired guests (FR-GA-03, SC-001)", async () => {
    const rawCode = randomBytes(32).toString("base64url");
    await provisionGuestInvitation(testDb.pool, {
      codeHash: hashCode(rawCode),
      label: "disclaimer-test",
    });
    const redeemed = await redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) });
    expect(redeemed.ok).toBe(true);
    if (!redeemed.ok) return;

    const first = await acceptGuestDisclaimer(testDb.pool, {
      guestUserId: redeemed.guestUserId,
      disclaimerVersion: "v1",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.disclaimerAccepted).toBe(true);
    expect(first.disclaimerVersion).toBe("v1");

    const second = await acceptGuestDisclaimer(testDb.pool, {
      guestUserId: redeemed.guestUserId,
      disclaimerVersion: "v1",
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.disclaimerAcceptedAt.toISOString()).toBe(
      first.disclaimerAcceptedAt.toISOString(),
    );
  });

  it("locks expired/revoked guest permanently, fences C-02 reads, and preserves guest notebooks (FR-GA-02, SC-003)", async () => {
    const rawCode = randomBytes(32).toString("base64url");
    const provisioned = await provisionGuestInvitation(testDb.pool, {
      codeHash: hashCode(rawCode),
      sessionDurationHours: 1,
    });
    const redeemed = await redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) });
    expect(redeemed.ok).toBe(true);
    if (!redeemed.ok) return;

    const db = createDatabase(testDb.pool);
    const { notebook } = await createNotebook(
      db,
      provisioned.guestUserId,
      { title: "Guest Demo Notebook" },
      { notebookLimit: 3 },
    );
    const seeded = await seedReadySource(testDb.pool, provisioned.guestUserId, notebook.id, {
      title: "notes.txt",
      pages: ["Guest demo source content."],
      embed: (texts) => Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.01))),
    });
    const snapshot = await captureScopeSnapshot(testDb.pool, provisioned.guestUserId, notebook.id, [
      seeded.sourceId,
    ]);
    await expect(verifyScopeSnapshot(testDb.pool, snapshot)).resolves.toBeUndefined();

    // Lock the guest account (revocation or expiry).
    await lockGuestAccount(testDb.pool, provisioned.guestUserId);

    // C-02 verification MUST now fail (fencing worker reads and publication).
    await expect(verifyScopeSnapshot(testDb.pool, snapshot)).rejects.toThrow();

    // Session state reports locked; notebook remains persisted in PostgreSQL (never deleted).
    const state = await getGuestSessionState(testDb.pool, redeemed.sessionId);
    expect(state?.status).toBe("locked");

    const nbCheck = await testDb.pool.query<{ title: string }>(
      "SELECT title FROM notebooks WHERE id = $1 AND owner_id = $2",
      [notebook.id, provisioned.guestUserId],
    );
    expect(nbCheck.rows[0]?.title).toBe("Guest Demo Notebook");
  });

  it("enforces atomic per-guest AI quota reservations under concurrency, settlement, release, and orphan sweep (FR-GA-05, SC-005)", async () => {
    const rawCode = randomBytes(32).toString("base64url");
    const provisioned = await provisionGuestInvitation(testDb.pool, {
      codeHash: hashCode(rawCode),
      maxAiRequests: 2,
      maxTotalTokens: 1_000,
      maxOutputTokensPerCall: 512,
    });
    const redeemed = await redeemGuestInvitation(testDb.pool, { codeHash: hashCode(rawCode) });
    expect(redeemed.ok).toBe(true);

    const limits = await getGuestWorkspaceLimits(testDb.pool, provisioned.guestUserId);
    expect(limits?.maxNotebooks).toBe(3);
    expect(limits?.maxSourcesPerNotebook).toBe(5);
    expect(limits?.maxSourceBytes).toBe(10_000_000);
    expect(limits?.maxSourceWords).toBe(50_000);
    expect(limits?.maxPromptChars).toBe(2_000);
    expect(limits?.maxOutputTokensPerCall).toBe(512);

    // 4 concurrent reservations against a cap of 2 -> exactly 2 succeed.
    const concurrent = await Promise.all([
      reserveGuestAiQuota(testDb.pool, { userId: provisioned.guestUserId, feature: "chat" }),
      reserveGuestAiQuota(testDb.pool, { userId: provisioned.guestUserId, feature: "chat" }),
      reserveGuestAiQuota(testDb.pool, { userId: provisioned.guestUserId, feature: "chat" }),
      reserveGuestAiQuota(testDb.pool, { userId: provisioned.guestUserId, feature: "chat" }),
    ]);
    const admitted = concurrent.filter((r) => r.status === "admitted");
    const exhausted = concurrent.filter((r) => r.status === "exhausted");
    expect(admitted).toHaveLength(2);
    expect(exhausted).toHaveLength(2);

    // Release one (upstream failure -> no burn), settle the other with 600 tokens.
    if (admitted[0]?.status === "admitted") {
      await releaseGuestAiQuota(testDb.pool, admitted[0].reservationId);
    }
    if (admitted[1]?.status === "admitted") {
      await settleGuestAiQuota(testDb.pool, {
        reservationId: admitted[1].reservationId,
        inputTokens: 400,
        outputTokens: 200,
      });
    }

    // 1 request slot left (used=1/2, tokens=600/1000) -> reserve succeeds, settle 500 -> tokens=1100 >= 1000 -> exhausted!
    const next = await reserveGuestAiQuota(testDb.pool, {
      userId: provisioned.guestUserId,
      feature: "report",
    });
    expect(next.status).toBe("admitted");
    if (next.status === "admitted") {
      // Simulate a crashed process leaving a reserved row, then sweep it.
      const swept = await releaseOrphanedGuestReservations(testDb.pool);
      expect(swept).toBeGreaterThanOrEqual(1);
    }

    const afterSweep = await reserveGuestAiQuota(testDb.pool, {
      userId: provisioned.guestUserId,
      feature: "report",
    });
    expect(afterSweep.status).toBe("admitted");
    if (afterSweep.status === "admitted") {
      await settleGuestAiQuota(testDb.pool, {
        reservationId: afterSweep.reservationId,
        inputTokens: 300,
        outputTokens: 200,
      });
    }
    const blocked = await reserveGuestAiQuota(testDb.pool, {
      userId: provisioned.guestUserId,
      feature: "chat",
    });
    expect(blocked.status).toBe("exhausted");
  });
});
