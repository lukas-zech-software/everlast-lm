import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { GuestLimitKind, GuestStatus, GuestWorkspaceLimits } from "@everlast-lm/contracts";
import { withTransaction } from "../transaction.ts";
import { reachedLimit } from "./allowance.ts";

/**
 * Guest allowance ledger (FR-GA-05, FR-GA-07, D16, D36, CC-09; specs/027 data-model.md). An attempt holds one request;
 * each AI call inside it reserves its tokens. `SELECT ... FOR UPDATE` on `guest_quota_ledgers` keeps both limits.
 */

export async function getGuestWorkspaceLimits(
  pool: Pool,
  userId: string,
): Promise<GuestWorkspaceLimits | null> {
  const res = await pool.query<{
    max_notebooks: number;
    max_sources_per_notebook: number;
    max_source_bytes: string | number;
    max_source_words: number;
    max_prompt_chars: number;
    max_output_tokens_per_call: number;
  }>(
    `SELECT q.max_notebooks, q.max_sources_per_notebook, q.max_source_bytes,
            q.max_source_words, q.max_prompt_chars, q.max_output_tokens_per_call
     FROM guest_quota_ledgers q
     JOIN users u ON u.id = q.guest_user_id
     WHERE u.id = $1 AND u.account_type = 'guest'`,
    [userId],
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    maxNotebooks: r.max_notebooks,
    maxSourcesPerNotebook: r.max_sources_per_notebook,
    maxSourceBytes: Number(r.max_source_bytes),
    maxSourceWords: r.max_source_words,
    maxPromptChars: r.max_prompt_chars,
    maxOutputTokensPerCall: r.max_output_tokens_per_call,
  };
}

export type GuestProcess = "api" | "worker";

export interface GuestAllowanceExhausted {
  status: "exhausted";
  limit: GuestLimitKind;
  requestsUsed: number;
  maxRequests: number;
  tokensUsed: number;
  maxTokens: number;
}

export type GuestAllowanceCheck =
  { status: "owner" } | { status: "locked" } | { status: "available" } | GuestAllowanceExhausted;

export type BeginGuestAttemptResult =
  | Exclude<GuestAllowanceCheck, { status: "available" }>
  | { status: "admitted"; attemptId: string; maxOutputTokens: number };

/** A Cloud Run request ends after 60 minutes at the latest, so an older open attempt belongs to a dead process. */
const STALE_ATTEMPT_MS = 60 * 60_000;

interface LedgerRow {
  requests_used: number;
  active_reservations: number;
  max_ai_requests: number;
  tokens_used: string;
  tokens_reserved: string;
  max_total_tokens: number;
  max_output_tokens_per_call: number;
}

type Queryable = Pick<Pool, "query">;

const nonNegativeInt = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.ceil(value)) : 0;

/** Every change locks the guest's ledger row first, then the attempt, so that calls cannot pass a limit together. */
async function readLedger(
  db: Queryable,
  userId: string,
  lock: boolean,
): Promise<LedgerRow | undefined> {
  const { rows } = await db.query<LedgerRow>(
    `SELECT requests_used, active_reservations, max_ai_requests, tokens_used, tokens_reserved,
            max_total_tokens, max_output_tokens_per_call
     FROM guest_quota_ledgers WHERE guest_user_id = $1 ${lock ? "FOR UPDATE" : ""}`,
    [userId],
  );
  return rows[0];
}

async function accountState(
  db: Queryable,
  userId: string,
  now: Date,
): Promise<"owner" | "locked" | "active"> {
  const { rows } = await db.query<{
    account_type: "owner" | "guest";
    guest_status: GuestStatus | null;
    guest_expires_at: Date | null;
  }>(`SELECT account_type, guest_status, guest_expires_at FROM users WHERE id = $1`, [userId]);
  const user = rows[0];
  if (user?.account_type !== "guest") return "owner";
  const expired = user.guest_expires_at !== null && user.guest_expires_at <= now;
  return user.guest_status !== "active" || expired ? "locked" : "active";
}

function evaluate(ledger: LedgerRow, holdsRequest: boolean): GuestAllowanceCheck {
  const numbers = {
    requestsUsed: ledger.requests_used,
    maxRequests: ledger.max_ai_requests,
    tokensUsed: Number(ledger.tokens_used),
    maxTokens: ledger.max_total_tokens,
    maxOutputTokensPerCall: ledger.max_output_tokens_per_call,
  };
  const allHeld =
    holdsRequest && ledger.requests_used + ledger.active_reservations >= ledger.max_ai_requests;
  const limit = reachedLimit(numbers) ?? (allHeld ? "requests" : null);
  if (!limit) return { status: "available" };
  return {
    status: "exhausted",
    limit,
    requestsUsed: numbers.requestsUsed,
    maxRequests: numbers.maxRequests,
    tokensUsed: numbers.tokensUsed,
    maxTokens: numbers.maxTokens,
  };
}

/** Reads whether a guest could start an attempt now, without holding anything (FR-GA-05). */
export async function checkGuestAllowance(
  pool: Pool,
  input: { userId: string; holdsRequest: boolean; now?: Date | undefined },
): Promise<GuestAllowanceCheck> {
  const state = await accountState(pool, input.userId, input.now ?? new Date());
  if (state !== "active") return { status: state };
  const ledger = await readLedger(pool, input.userId, false);
  return ledger ? evaluate(ledger, input.holdsRequest) : { status: "locked" };
}

export async function beginGuestAttempt(
  pool: Pool,
  input: {
    userId: string;
    feature: string;
    holdsRequest: boolean;
    process: GuestProcess;
    now?: Date | undefined;
  },
): Promise<BeginGuestAttemptResult> {
  const now = input.now ?? new Date();
  return withTransaction(pool, async (tx) => {
    const state = await accountState(tx, input.userId, now);
    if (state !== "active") return { status: state };
    if (!(await readLedger(tx, input.userId, true))) return { status: "locked" };
    await abandonAttempts(tx, input.userId, {
      startedBefore: new Date(now.getTime() - STALE_ATTEMPT_MS),
      now,
    });
    const ledger = await readLedger(tx, input.userId, true);
    if (!ledger) return { status: "locked" };
    const check = evaluate(ledger, input.holdsRequest);
    if (check.status !== "available") return check;

    const attemptId = randomUUID();
    await tx.query(
      `INSERT INTO guest_quota_reservations
         (id, guest_user_id, feature, status, holds_request, process, created_at)
       VALUES ($1, $2, $3, 'reserved', $4, $5, $6)`,
      [attemptId, input.userId, input.feature.slice(0, 64), input.holdsRequest, input.process, now],
    );
    if (input.holdsRequest) {
      await tx.query(
        `UPDATE guest_quota_ledgers
         SET active_reservations = active_reservations + 1, updated_at = $2
         WHERE guest_user_id = $1`,
        [input.userId, now],
      );
    }
    return {
      status: "admitted",
      attemptId,
      maxOutputTokens: ledger.max_output_tokens_per_call,
    };
  });
}

interface AttemptRow {
  guest_user_id: string;
  status: string;
  holds_request: boolean;
  tokens_reserved: string;
}

/** Locks the ledger and then the attempt; undefined when the attempt does not exist. */
async function lockAttempt(
  tx: Queryable,
  attemptId: string,
): Promise<{ ledger: LedgerRow; attempt: AttemptRow } | undefined> {
  const owner = await tx.query<{ guest_user_id: string }>(
    `SELECT guest_user_id FROM guest_quota_reservations WHERE id = $1`,
    [attemptId],
  );
  const userId = owner.rows[0]?.guest_user_id;
  if (userId === undefined) return undefined;
  const ledger = await readLedger(tx, userId, true);
  const { rows } = await tx.query<AttemptRow>(
    `SELECT guest_user_id, status, holds_request, tokens_reserved
     FROM guest_quota_reservations WHERE id = $1 FOR UPDATE`,
    [attemptId],
  );
  const attempt = rows[0];
  return ledger && attempt ? { ledger, attempt } : undefined;
}

/** Reserves the largest possible use of one AI call. False: it does not fit, so the call must not start (FR-GA-05). */
export async function reserveGuestTokens(
  pool: Pool,
  input: { attemptId: string; tokens: number },
): Promise<boolean> {
  const tokens = nonNegativeInt(input.tokens);
  return withTransaction(pool, async (tx) => {
    const locked = await lockAttempt(tx, input.attemptId);
    if (locked?.attempt.status !== "reserved") return false;
    const { ledger, attempt } = locked;
    const taken = Number(ledger.tokens_used) + Number(ledger.tokens_reserved);
    if (taken + tokens > ledger.max_total_tokens) return false;
    await tx.query(
      `UPDATE guest_quota_reservations SET tokens_reserved = tokens_reserved + $2 WHERE id = $1`,
      [input.attemptId, tokens],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET tokens_reserved = tokens_reserved + $2, updated_at = now() WHERE guest_user_id = $1`,
      [attempt.guest_user_id, tokens],
    );
    return true;
  });
}

/** Replaces a reservation with the reported use. Also valid after the attempt ended, e.g. for a call that timed out. */
export async function finishGuestTokens(
  pool: Pool,
  input: { attemptId: string; reserved: number; inputTokens: number; outputTokens: number },
): Promise<void> {
  const reserved = nonNegativeInt(input.reserved);
  const inputTokens = nonNegativeInt(input.inputTokens);
  const outputTokens = nonNegativeInt(input.outputTokens);
  await withTransaction(pool, async (tx) => {
    const locked = await lockAttempt(tx, input.attemptId);
    if (!locked) return;
    const { attempt } = locked;
    const open = Math.min(reserved, Number(attempt.tokens_reserved));
    // A restart may have counted this reservation already; only what goes beyond it is new.
    const used = Math.max(0, inputTokens + outputTokens - (reserved - open));
    await tx.query(
      `UPDATE guest_quota_reservations
       SET tokens_reserved = tokens_reserved - $2, input_tokens = input_tokens + $3,
           output_tokens = output_tokens + $4,
           status = CASE WHEN status = 'released' AND $5 > 0 THEN 'settled' ELSE status END
       WHERE id = $1`,
      [input.attemptId, open, inputTokens, outputTokens, used],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET tokens_reserved = tokens_reserved - $2, tokens_used = tokens_used + $3, updated_at = now()
       WHERE guest_user_id = $1`,
      [attempt.guest_user_id, open, used],
    );
  });
}

/** Ends an attempt and counts its request or gives it back. False when it had ended before. */
export async function endGuestAttempt(
  pool: Pool,
  input: { attemptId: string; counted: boolean; now?: Date | undefined },
): Promise<boolean> {
  const now = input.now ?? new Date();
  return withTransaction(pool, async (tx) => {
    const locked = await lockAttempt(tx, input.attemptId);
    if (locked?.attempt.status !== "reserved") return false;
    const { attempt } = locked;
    const counted = input.counted && attempt.holds_request;
    await tx.query(
      `UPDATE guest_quota_reservations
       SET counted = $2, settled_at = $3,
           status = CASE WHEN $2 OR input_tokens + output_tokens > 0 THEN 'settled' ELSE 'released' END
       WHERE id = $1`,
      [input.attemptId, counted, now],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET active_reservations = GREATEST(0, active_reservations - $2),
           requests_used = requests_used + $3, updated_at = $4
       WHERE guest_user_id = $1`,
      [attempt.guest_user_id, attempt.holds_request ? 1 : 0, counted ? 1 : 0, now],
    );
    return true;
  });
}

/**
 * Ends attempts whose process is gone: held requests are free again, but reserved tokens count as used, because the
 * calls may have been sent. The caller holds the ledger lock.
 */
async function abandonAttempts(
  tx: Queryable,
  userId: string,
  options: { process?: GuestProcess | undefined; startedBefore?: Date | undefined; now: Date },
): Promise<number> {
  const { rows } = await tx.query<{ ended: number; held: number; tokens: string }>(
    `WITH gone AS (
       SELECT id, status, holds_request, tokens_reserved
       FROM guest_quota_reservations
       WHERE guest_user_id = $1 AND (status = 'reserved' OR tokens_reserved > 0)
         AND ($2::text IS NULL OR process = $2)
         AND ($3::timestamptz IS NULL OR created_at < $3)
       FOR UPDATE
     ), ended AS (
       UPDATE guest_quota_reservations r
       SET status = CASE WHEN r.input_tokens + r.output_tokens + r.tokens_reserved > 0
                         THEN 'settled' ELSE 'released' END,
           tokens_reserved = 0, settled_at = COALESCE(r.settled_at, $4)
       FROM gone WHERE r.id = gone.id
     )
     SELECT count(*)::int AS ended,
            (count(*) FILTER (WHERE status = 'reserved' AND holds_request))::int AS held,
            COALESCE(sum(tokens_reserved), 0)::bigint AS tokens
     FROM gone`,
    [userId, options.process ?? null, options.startedBefore ?? null, options.now],
  );
  const gone = rows[0];
  if (!gone || gone.ended === 0) return 0;
  await tx.query(
    `UPDATE guest_quota_ledgers
     SET active_reservations = GREATEST(0, active_reservations - $2),
         tokens_reserved = GREATEST(0, tokens_reserved - $3),
         tokens_used = tokens_used + $3, updated_at = $4
     WHERE guest_user_id = $1`,
    [userId, gone.held, gone.tokens, options.now],
  );
  return gone.ended;
}

/** D16 restart: the one API instance ends the attempts of its predecessor. Worker attempts keep running. */
export async function endOrphanedGuestAttempts(
  pool: Pool,
  input: { process: GuestProcess; now?: Date | undefined },
): Promise<number> {
  const { rows } = await pool.query<{ guest_user_id: string }>(
    `SELECT DISTINCT guest_user_id FROM guest_quota_reservations
     WHERE process = $1 AND (status = 'reserved' OR tokens_reserved > 0)`,
    [input.process],
  );
  let ended = 0;
  for (const { guest_user_id } of rows) {
    ended += await withTransaction(pool, async (tx) => {
      await readLedger(tx, guest_user_id, true);
      return abandonAttempts(tx, guest_user_id, {
        process: input.process,
        now: input.now ?? new Date(),
      });
    });
  }
  return ended;
}

/** Returns true if any background job in the outbox is currently queued or running (used by idle auto-pause). */
export async function hasActiveOutboxJobs(pool: Pool): Promise<boolean> {
  const res = await pool.query<{ active: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM jobs WHERE status IN ('queued', 'running')
     ) AS active`,
  );
  return res.rows[0]?.active === true;
}
