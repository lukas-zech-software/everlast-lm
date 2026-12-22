import type { Pool } from "pg";
import {
  GUEST_DEFAULT_LIMITS,
  type GuestQuotaSummary,
  type GuestStatus,
} from "@everlast-lm/contracts";
import { withTransaction } from "../transaction.ts";
import { toQuotaSummary } from "./invitation-repository.ts";

/**
 * Guest session lookup, persisted disclaimer acceptance, and permanent lockout persistence (FR-GA-02, FR-GA-03).
 */

export interface GuestSessionStateRecord {
  sessionId: string;
  guestUserId: string;
  issuer: string;
  subject: string;
  status: GuestStatus;
  expiresAt: Date;
  revokedAt: Date | null;
  sessionDurationHours: number;
  disclaimerAccepted: boolean;
  disclaimerAcceptedAt: Date | null;
  disclaimerVersion: string;
  quota: GuestQuotaSummary;
}

export async function getGuestSessionState(
  pool: Pool,
  sessionId: string,
): Promise<GuestSessionStateRecord | null> {
  const res = await pool.query<{
    session_id: string;
    guest_user_id: string;
    issuer: string;
    subject: string;
    guest_status: GuestStatus;
    expires_at: Date;
    revoked_at: Date | null;
    session_duration_hours: number;
    disclaimer_accepted: boolean;
    disclaimer_accepted_at: Date | null;
    disclaimer_version: string | null;
    requests_used: number;
    max_ai_requests: number;
    tokens_used: string | number;
    max_total_tokens: number;
    max_output_tokens_per_call: number;
    max_prompt_chars: number;
    max_notebooks: number;
    max_sources_per_notebook: number;
    max_source_bytes: string | number;
    max_source_words: number;
    active_reservations: number;
  }>(
    `SELECT s.id AS session_id, u.id AS guest_user_id, u.issuer, u.subject, u.guest_status,
            COALESCE(u.guest_expires_at, s.expires_at) AS expires_at, s.revoked_at,
            i.session_duration_hours,
            u.disclaimer_accepted, u.disclaimer_accepted_at, u.disclaimer_version,
            q.requests_used, q.max_ai_requests, q.tokens_used, q.max_total_tokens,
            q.max_output_tokens_per_call, q.max_prompt_chars, q.max_notebooks,
            q.max_sources_per_notebook, q.max_source_bytes, q.max_source_words, q.active_reservations
     FROM guest_sessions s
     JOIN users u ON u.id = s.guest_user_id
     JOIN guest_invitations i ON i.id = s.invitation_id
     JOIN guest_quota_ledgers q ON q.guest_user_id = u.id
     WHERE s.id = $1 AND u.account_type = 'guest'`,
    [sessionId],
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    sessionId: r.session_id,
    guestUserId: r.guest_user_id,
    issuer: r.issuer,
    subject: r.subject,
    status: r.guest_status,
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
    sessionDurationHours: r.session_duration_hours,
    disclaimerAccepted: r.disclaimer_accepted,
    disclaimerAcceptedAt: r.disclaimer_accepted_at,
    disclaimerVersion: r.disclaimer_version ?? GUEST_DEFAULT_LIMITS.disclaimerVersion,
    quota: toQuotaSummary(r),
  };
}

export type AcceptGuestDisclaimerResult =
  | {
      ok: true;
      disclaimerAccepted: true;
      disclaimerAcceptedAt: Date;
      disclaimerVersion: string;
    }
  | {
      ok: false;
      reason: "not_found" | "expired_or_locked";
    };

export async function acceptGuestDisclaimer(
  pool: Pool,
  input: { guestUserId: string; disclaimerVersion: string; now?: Date | undefined },
): Promise<AcceptGuestDisclaimerResult> {
  const now = input.now ?? new Date();
  return withTransaction(pool, async (tx) => {
    const res = await tx.query<{
      guest_status: GuestStatus;
      guest_expires_at: Date | null;
      disclaimer_accepted: boolean;
      disclaimer_accepted_at: Date | null;
      disclaimer_version: string | null;
    }>(
      `SELECT guest_status, guest_expires_at, disclaimer_accepted, disclaimer_accepted_at, disclaimer_version
       FROM users
       WHERE id = $1 AND account_type = 'guest'
       FOR UPDATE`,
      [input.guestUserId],
    );
    const row = res.rows[0];
    if (!row) return { ok: false, reason: "not_found" };
    if (
      row.guest_status !== "active" ||
      (row.guest_expires_at !== null && row.guest_expires_at.getTime() <= now.getTime())
    ) {
      return { ok: false, reason: "expired_or_locked" };
    }
    if (row.disclaimer_accepted && row.disclaimer_accepted_at && row.disclaimer_version) {
      return {
        ok: true,
        disclaimerAccepted: true,
        disclaimerAcceptedAt: row.disclaimer_accepted_at,
        disclaimerVersion: row.disclaimer_version,
      };
    }
    await tx.query(
      `UPDATE users
       SET disclaimer_accepted = true, disclaimer_accepted_at = $2, disclaimer_version = $3, updated_at = $2
       WHERE id = $1`,
      [input.guestUserId, now, input.disclaimerVersion],
    );
    return {
      ok: true,
      disclaimerAccepted: true,
      disclaimerAcceptedAt: now,
      disclaimerVersion: input.disclaimerVersion,
    };
  });
}

export interface LockedGuestInfo {
  guestUserId: string;
  codeHash: string | null;
  alreadyLocked: boolean;
}

/**
 * Permanently locks a guest account without deleting any notebooks or workspace data (FR-GA-02).
 * Revokes all active sessions and invalidates/revokes its invitation atomically.
 */
export async function lockGuestAccount(
  pool: Pool,
  guestUserId: string,
  options: { reason?: "expired" | "revoked"; now?: Date | undefined } = {},
): Promise<LockedGuestInfo | null> {
  const now = options.now ?? new Date();
  const reason = options.reason ?? "revoked";
  return withTransaction(pool, async (tx) => {
    const userRes = await tx.query<{ guest_status: GuestStatus }>(
      `SELECT guest_status FROM users WHERE id = $1 AND account_type = 'guest' FOR UPDATE`,
      [guestUserId],
    );
    const user = userRes.rows[0];
    if (!user) return null;
    const alreadyLocked = user.guest_status === "locked";
    if (!alreadyLocked) {
      await tx.query(
        `UPDATE users SET guest_status = 'locked', guest_locked_at = COALESCE(guest_locked_at, $2), updated_at = $2
         WHERE id = $1`,
        [guestUserId, now],
      );
    }
    await tx.query(
      `UPDATE guest_sessions SET revoked_at = COALESCE(revoked_at, $2) WHERE guest_user_id = $1 AND revoked_at IS NULL`,
      [guestUserId, now],
    );
    const invRes = await tx.query<{ id: string; code_hash: string; status: string }>(
      `SELECT id, code_hash, status FROM guest_invitations WHERE guest_user_id = $1 FOR UPDATE`,
      [guestUserId],
    );
    const inv = invRes.rows[0];
    if (inv && (inv.status === "pending" || inv.status === "redeemed")) {
      const nextStatus =
        inv.status === "pending" && reason === "revoked" ? "revoked" : "invalidated";
      await tx.query(
        `UPDATE guest_invitations SET status = $2, invalidated_at = COALESCE(invalidated_at, $3) WHERE id = $1`,
        [inv.id, nextStatus, now],
      );
    }
    return { guestUserId, codeHash: inv?.code_hash ?? null, alreadyLocked };
  });
}

/** Locks every active guest whose `guest_expires_at <= now` and returns their IDs (used on idle pause / sweep). */
export async function lockExpiredGuests(
  pool: Pool,
  now: Date = new Date(),
): Promise<Array<{ guestUserId: string; codeHash: string | null }>> {
  const expired = await pool.query<{ id: string }>(
    `SELECT id FROM users
     WHERE account_type = 'guest' AND guest_status = 'active' AND guest_expires_at <= $1`,
    [now],
  );
  const locked: Array<{ guestUserId: string; codeHash: string | null }> = [];
  for (const row of expired.rows) {
    const res = await lockGuestAccount(pool, row.id, { reason: "expired", now });
    if (res) locked.push({ guestUserId: res.guestUserId, codeHash: res.codeHash });
  }
  return locked;
}
