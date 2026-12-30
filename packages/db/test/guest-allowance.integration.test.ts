import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import {
  beginGuestAttempt,
  checkGuestAllowance,
  endGuestAttempt,
  endOrphanedGuestAttempts,
  finishGuestTokens,
  getGuestSessionState,
  redeemGuestInvitation,
  reserveGuestTokens,
} from "../src/index.ts";
import { createTestDatabase, seedTestGuestInvitation, type TestDatabase } from "../src/testing.ts";

/**
 * [027-fair-guest-allowance] T004 — The allowance ledger: an attempt holds a request, every AI call reserves its
 * tokens, and neither limit can be passed (FR-GA-05, FR-GA-07, D16, Gate v4.7 #2).
 */
describe("Guest allowance ledger (FR-GA-05, FR-GA-07)", () => {
  let db: TestDatabase;
  let second: Pool;

  beforeAll(async () => {
    db = await createTestDatabase();
    second = new Pool({ connectionString: db.url, max: 10 });
    // Dropping the database can end a connection of this pool that is still closing.
    second.on("error", () => undefined);
  });

  afterAll(async () => {
    await second.end();
    await db.drop();
  });

  async function guest(limits: Parameters<typeof seedTestGuestInvitation>[1] = {}) {
    const seeded = await seedTestGuestInvitation(db.pool, limits);
    const redeemed = await redeemGuestInvitation(db.pool, { codeHash: seeded.codeHash });
    if (!redeemed.ok) throw new Error("redeem failed");
    return { userId: seeded.guestUserId, sessionId: redeemed.sessionId };
  }

  async function begin(
    userId: string,
    options: { holdsRequest?: boolean; process?: "api" | "worker"; now?: Date; pool?: Pool } = {},
  ) {
    const started = await beginGuestAttempt(options.pool ?? db.pool, {
      userId,
      feature: "chat",
      holdsRequest: options.holdsRequest ?? true,
      process: options.process ?? "api",
      now: options.now,
    });
    if (started.status !== "admitted") throw new Error(`not admitted: ${started.status}`);
    return started;
  }

  async function ledger(userId: string) {
    const { rows } = await db.pool.query<{
      requests_used: number;
      active_reservations: number;
      tokens_used: string;
      tokens_reserved: string;
    }>(
      `SELECT requests_used, active_reservations, tokens_used, tokens_reserved
       FROM guest_quota_ledgers WHERE guest_user_id = $1`,
      [userId],
    );
    const row = rows[0]!;
    return {
      requests: row.requests_used,
      held: row.active_reservations,
      tokens: Number(row.tokens_used),
      reserved: Number(row.tokens_reserved),
    };
  }

  it("counts one request for a counted attempt and replaces reserved with reported tokens", async () => {
    const { userId } = await guest();
    const attempt = await begin(userId);
    expect(attempt.maxOutputTokens).toBe(2_048);
    expect(await ledger(userId)).toEqual({ requests: 0, held: 1, tokens: 0, reserved: 0 });

    const { attemptId } = attempt;
    expect(await reserveGuestTokens(db.pool, { attemptId, tokens: 9_000 })).toBe(true);
    expect(await ledger(userId)).toMatchObject({ tokens: 0, reserved: 9_000 });
    await finishGuestTokens(db.pool, {
      attemptId,
      reserved: 9_000,
      inputTokens: 1_500,
      outputTokens: 200,
    });
    expect(await ledger(userId)).toMatchObject({ tokens: 1_700, reserved: 0 });

    expect(await endGuestAttempt(db.pool, { attemptId, counted: true })).toBe(true);
    expect(await endGuestAttempt(db.pool, { attemptId, counted: true })).toBe(false);
    expect(await ledger(userId)).toEqual({ requests: 1, held: 0, tokens: 1_700, reserved: 0 });
  });

  it("counts no request, but the tokens, for an uncounted attempt and for the app's own calls", async () => {
    const { userId } = await guest();
    for (const holdsRequest of [true, false]) {
      const { attemptId } = await begin(userId, { holdsRequest });
      expect((await ledger(userId)).held).toBe(holdsRequest ? 1 : 0);
      await reserveGuestTokens(db.pool, { attemptId, tokens: 500 });
      await finishGuestTokens(db.pool, {
        attemptId,
        reserved: 500,
        inputTokens: 300,
        outputTokens: 100,
      });
      await endGuestAttempt(db.pool, { attemptId, counted: false });
    }
    expect(await ledger(userId)).toEqual({ requests: 0, held: 0, tokens: 800, reserved: 0 });
  });

  it("never passes the request limit with 20 simultaneous attempts on two pools", async () => {
    const { userId } = await guest({ maxAiRequests: 5 });
    const started = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        beginGuestAttempt(i % 2 ? db.pool : second, {
          userId,
          feature: "chat",
          holdsRequest: true,
          process: i % 2 ? "api" : "worker",
        }),
      ),
    );
    expect(started.filter((s) => s.status === "admitted")).toHaveLength(5);
    const refused = started.filter((s) => s.status === "exhausted");
    expect(refused).toHaveLength(15);
    expect(refused.every((s) => s.limit === "requests")).toBe(true);
  });

  it("never passes the token limit with 20 simultaneous calls on two pools", async () => {
    const { userId } = await guest({ maxTotalTokens: 100_000 });
    const { attemptId } = await begin(userId);
    const reserved = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        reserveGuestTokens(i % 2 ? db.pool : second, { attemptId, tokens: 15_000 }),
      ),
    );
    expect(reserved.filter(Boolean)).toHaveLength(6);
    expect(await ledger(userId)).toMatchObject({ tokens: 0, reserved: 90_000 });
    // Exactly the rest fits, one token more does not.
    expect(await reserveGuestTokens(db.pool, { attemptId, tokens: 10_001 })).toBe(false);
    expect(await reserveGuestTokens(db.pool, { attemptId, tokens: 10_000 })).toBe(true);
  });

  it("lets the last held request block a second question, but not the app's own calls", async () => {
    const { userId } = await guest({ maxAiRequests: 1 });
    const question = await begin(userId);
    const next = await beginGuestAttempt(db.pool, {
      userId,
      feature: "chat",
      holdsRequest: true,
      process: "api",
    });
    expect(next).toMatchObject({ status: "exhausted", limit: "requests" });
    const own = await begin(userId, { holdsRequest: false });
    await endGuestAttempt(db.pool, { attemptId: own.attemptId, counted: false });
    // An uncounted end gives the held request back; a counted one uses the allowance up for everything.
    await endGuestAttempt(db.pool, { attemptId: question.attemptId, counted: false });
    expect((await checkGuestAllowance(db.pool, { userId, holdsRequest: true })).status).toBe(
      "available",
    );
    const last = await begin(userId);
    await endGuestAttempt(db.pool, { attemptId: last.attemptId, counted: true });
    expect(await checkGuestAllowance(db.pool, { userId, holdsRequest: false })).toMatchObject({
      status: "exhausted",
      limit: "requests",
    });
  });

  it.each([
    { name: "default limits", limits: {}, usable: 200_000 - 8_192 },
    { name: "a small token limit", limits: { maxTotalTokens: 10_000 }, usable: 10_000 - 500 },
  ])("treats the token limit as reached close to its end: $name", async ({ limits, usable }) => {
    const { userId, sessionId } = await guest(limits);
    const { attemptId } = await begin(userId);
    const use = async (tokens: number) => {
      expect(await reserveGuestTokens(db.pool, { attemptId, tokens })).toBe(true);
      await finishGuestTokens(db.pool, {
        attemptId,
        reserved: tokens,
        inputTokens: tokens,
        outputTokens: 0,
      });
    };
    await use(usable);
    expect((await checkGuestAllowance(db.pool, { userId, holdsRequest: true })).status).toBe(
      "available",
    );
    expect((await getGuestSessionState(db.pool, sessionId))?.quota).toMatchObject({
      tokens_low: true,
      exhausted: false,
      exhausted_limit: null,
    });
    await use(1);
    expect(await checkGuestAllowance(db.pool, { userId, holdsRequest: false })).toMatchObject({
      status: "exhausted",
      limit: "tokens",
    });
    expect((await getGuestSessionState(db.pool, sessionId))?.quota).toMatchObject({
      exhausted: true,
      exhausted_limit: "tokens",
    });
  });

  it("shows requests left without running ones and warns below 20% of the tokens", async () => {
    const { userId, sessionId } = await guest({ maxAiRequests: 1 });
    const { attemptId } = await begin(userId);
    const use = async (tokens: number) => {
      await reserveGuestTokens(db.pool, { attemptId, tokens });
      await finishGuestTokens(db.pool, {
        attemptId,
        reserved: tokens,
        inputTokens: tokens,
        outputTokens: 0,
      });
    };
    await use(160_000);
    expect((await getGuestSessionState(db.pool, sessionId))?.quota).toMatchObject({
      requests_left: 1,
      tokens_low: false,
      exhausted: false,
    });
    await use(1);
    expect((await getGuestSessionState(db.pool, sessionId))?.quota.tokens_low).toBe(true);
    await endGuestAttempt(db.pool, { attemptId, counted: true });
    expect((await getGuestSessionState(db.pool, sessionId))?.quota).toMatchObject({
      requests_left: 0,
      exhausted: true,
      exhausted_limit: "requests",
    });
  });

  it("counts a call that finishes after its attempt, and starts none after it", async () => {
    const { userId } = await guest();
    const { attemptId } = await begin(userId, { holdsRequest: false });
    await reserveGuestTokens(db.pool, { attemptId, tokens: 400 });
    await endGuestAttempt(db.pool, { attemptId, counted: false });
    expect(await reserveGuestTokens(db.pool, { attemptId, tokens: 1 })).toBe(false);
    await finishGuestTokens(db.pool, {
      attemptId,
      reserved: 400,
      inputTokens: 250,
      outputTokens: 0,
    });
    expect(await ledger(userId)).toMatchObject({ tokens: 250, reserved: 0 });
  });

  it("ends API attempts after a restart, keeps worker attempts, and never gives sent tokens back (D16)", async () => {
    const { userId } = await guest();
    const api = await begin(userId);
    const worker = await begin(userId, { process: "worker" });
    await reserveGuestTokens(db.pool, { attemptId: api.attemptId, tokens: 3_000 });
    await reserveGuestTokens(second, { attemptId: worker.attemptId, tokens: 700 });

    expect(await endOrphanedGuestAttempts(db.pool, { process: "api" })).toBeGreaterThanOrEqual(1);
    expect(await ledger(userId)).toEqual({ requests: 0, held: 1, tokens: 3_000, reserved: 700 });

    // A late report of the swept call is not counted twice.
    await finishGuestTokens(db.pool, {
      attemptId: api.attemptId,
      reserved: 3_000,
      inputTokens: 1_000,
      outputTokens: 0,
    });
    expect(await endGuestAttempt(db.pool, { attemptId: api.attemptId, counted: true })).toBe(false);
    expect(await ledger(userId)).toEqual({ requests: 0, held: 1, tokens: 3_000, reserved: 700 });

    await finishGuestTokens(second, {
      attemptId: worker.attemptId,
      reserved: 700,
      inputTokens: 600,
      outputTokens: 0,
    });
    expect(await endGuestAttempt(second, { attemptId: worker.attemptId, counted: true })).toBe(
      true,
    );
    expect(await ledger(userId)).toEqual({ requests: 1, held: 0, tokens: 3_600, reserved: 0 });
  });

  it("frees the request of an attempt whose worker died more than an hour ago", async () => {
    const { userId } = await guest({ maxAiRequests: 1 });
    const dead = await begin(userId, {
      process: "worker",
      now: new Date(Date.now() - 61 * 60_000),
    });
    // The guest redeemed just now, so only the age of the attempt matters here.
    await reserveGuestTokens(db.pool, { attemptId: dead.attemptId, tokens: 500 });
    await begin(userId);
    expect(await ledger(userId)).toEqual({ requests: 0, held: 1, tokens: 500, reserved: 0 });
  });

  it("does not touch owner accounts and refuses locked guests", async () => {
    const ownerId = randomUUID();
    await db.pool.query("INSERT INTO users (id, issuer, subject) VALUES ($1, 'iss', 'owner')", [
      ownerId,
    ]);
    const input = { feature: "chat", holdsRequest: true, process: "api" as const };
    expect(await beginGuestAttempt(db.pool, { ...input, userId: ownerId })).toEqual({
      status: "owner",
    });
    expect(await checkGuestAllowance(db.pool, { userId: ownerId, holdsRequest: true })).toEqual({
      status: "owner",
    });
    const { userId } = await guest();
    await db.pool.query(
      "UPDATE users SET guest_status = 'locked', guest_locked_at = now() WHERE id = $1",
      [userId],
    );
    expect(await beginGuestAttempt(db.pool, { ...input, userId })).toEqual({ status: "locked" });
  });
});
