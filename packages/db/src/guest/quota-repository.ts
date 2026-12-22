import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { GuestStatus, GuestWorkspaceLimits } from "@everlast-lm/contracts";
import { withTransaction } from "../transaction.ts";

/**
 * Atomic per-guest LLM & workspace quota ledger persistence (FR-GA-05, Q1 -> A, D16, CC-09).
 * Uses `SELECT ... FOR UPDATE` on `guest_quota_ledgers` so concurrent API/worker calls cannot bypass ceilings.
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

export type ReserveGuestAiQuotaResult =
  | { status: "owner" }
  | { status: "locked" }
  | {
      status: "exhausted";
      requestsUsed: number;
      maxRequests: number;
      tokensUsed: number;
      maxTokens: number;
    }
  | {
      status: "admitted";
      reservationId: string;
      maxOutputTokens: number;
    };

export async function reserveGuestAiQuota(
  pool: Pool,
  input: { userId: string; feature: string; now?: Date | undefined },
): Promise<ReserveGuestAiQuotaResult> {
  const now = input.now ?? new Date();
  return withTransaction(pool, async (tx) => {
    const userRes = await tx.query<{
      account_type: "owner" | "guest";
      guest_status: GuestStatus | null;
      guest_expires_at: Date | null;
    }>(`SELECT account_type, guest_status, guest_expires_at FROM users WHERE id = $1`, [
      input.userId,
    ]);
    const user = userRes.rows[0];
    if (user?.account_type !== "guest") return { status: "owner" };
    if (
      user.guest_status !== "active" ||
      (user.guest_expires_at !== null && user.guest_expires_at.getTime() <= now.getTime())
    ) {
      return { status: "locked" };
    }

    const ledgerRes = await tx.query<{
      requests_used: number;
      max_ai_requests: number;
      tokens_used: string | number;
      max_total_tokens: number;
      max_output_tokens_per_call: number;
      active_reservations: number;
    }>(
      `SELECT requests_used, max_ai_requests, tokens_used, max_total_tokens,
              max_output_tokens_per_call, active_reservations
       FROM guest_quota_ledgers
       WHERE guest_user_id = $1
       FOR UPDATE`,
      [input.userId],
    );
    const ledger = ledgerRes.rows[0];
    if (!ledger) return { status: "locked" };

    const tokensUsed = Number(ledger.tokens_used);
    if (
      ledger.requests_used + ledger.active_reservations >= ledger.max_ai_requests ||
      tokensUsed >= ledger.max_total_tokens
    ) {
      return {
        status: "exhausted",
        requestsUsed: ledger.requests_used,
        maxRequests: ledger.max_ai_requests,
        tokensUsed,
        maxTokens: ledger.max_total_tokens,
      };
    }

    const reservationId = randomUUID();
    await tx.query(
      `INSERT INTO guest_quota_reservations (id, guest_user_id, feature, status, created_at)
       VALUES ($1, $2, $3, 'reserved', $4)`,
      [reservationId, input.userId, input.feature.slice(0, 64), now],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET active_reservations = active_reservations + 1, updated_at = $2
       WHERE guest_user_id = $1`,
      [input.userId, now],
    );
    return {
      status: "admitted",
      reservationId,
      maxOutputTokens: ledger.max_output_tokens_per_call,
    };
  });
}

export async function settleGuestAiQuota(
  pool: Pool,
  input: {
    reservationId: string;
    inputTokens: number;
    outputTokens: number;
    now?: Date | undefined;
  },
): Promise<boolean> {
  const now = input.now ?? new Date();
  const inTok = Math.max(0, Math.floor(input.inputTokens));
  const outTok = Math.max(0, Math.floor(input.outputTokens));
  return withTransaction(pool, async (tx) => {
    const res = await tx.query<{ guest_user_id: string; status: string }>(
      `SELECT guest_user_id, status FROM guest_quota_reservations WHERE id = $1 FOR UPDATE`,
      [input.reservationId],
    );
    const row = res.rows[0];
    if (row?.status !== "reserved") return false;
    await tx.query(
      `UPDATE guest_quota_reservations
       SET status = 'settled', input_tokens = $2, output_tokens = $3, settled_at = $4
       WHERE id = $1`,
      [input.reservationId, inTok, outTok, now],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET active_reservations = GREATEST(0, active_reservations - 1),
           requests_used = requests_used + 1,
           tokens_used = tokens_used + $2,
           updated_at = $3
       WHERE guest_user_id = $1`,
      [row.guest_user_id, inTok + outTok, now],
    );
    return true;
  });
}

export async function releaseGuestAiQuota(
  pool: Pool,
  reservationId: string,
  now: Date = new Date(),
): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    const res = await tx.query<{ guest_user_id: string; status: string }>(
      `SELECT guest_user_id, status FROM guest_quota_reservations WHERE id = $1 FOR UPDATE`,
      [reservationId],
    );
    const row = res.rows[0];
    if (row?.status !== "reserved") return false;
    await tx.query(
      `UPDATE guest_quota_reservations SET status = 'released', settled_at = $2 WHERE id = $1`,
      [reservationId, now],
    );
    await tx.query(
      `UPDATE guest_quota_ledgers
       SET active_reservations = GREATEST(0, active_reservations - 1), updated_at = $2
       WHERE guest_user_id = $1`,
      [row.guest_user_id, now],
    );
    return true;
  });
}

/** D16 restart sweep: releases orphaned in-flight guest reservations from a stopped API/worker process. */
export async function releaseOrphanedGuestReservations(
  pool: Pool,
  now: Date = new Date(),
): Promise<number> {
  return withTransaction(pool, async (tx) => {
    const open = await tx.query<{ id: string; guest_user_id: string }>(
      `UPDATE guest_quota_reservations
       SET status = 'released', settled_at = $1
       WHERE status = 'reserved'
       RETURNING id, guest_user_id`,
      [now],
    );
    if (open.rows.length === 0) return 0;
    const counts = new Map<string, number>();
    for (const r of open.rows) {
      counts.set(r.guest_user_id, (counts.get(r.guest_user_id) ?? 0) + 1);
    }
    for (const [guestUserId, count] of counts.entries()) {
      await tx.query(
        `UPDATE guest_quota_ledgers
         SET active_reservations = GREATEST(0, active_reservations - $2), updated_at = $3
         WHERE guest_user_id = $1`,
        [guestUserId, count, now],
      );
    }
    return open.rows.length;
  });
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
