import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  GUEST_DEFAULT_LIMITS,
  GUEST_ISSUER,
  type GuestInvitationStatus,
  type GuestQuotaSummary,
  type GuestStatus,
} from "@everlast-lm/contracts";
import { withTransaction } from "../transaction.ts";
import { reachedLimit, tokensLow } from "./allowance.ts";

/**
 * Guest invitation & account provisioning/redemption/lockout persistence (FR-GA-01..03, D31).
 */

export interface ProvisionGuestInvitationInput {
  codeHash: string;
  label?: string | undefined;
  sessionDurationHours?: number | undefined;
  inviteTtlDays?: number | undefined;
  inviteExpiresAt?: Date | undefined;
  maxAiRequests?: number | undefined;
  maxTotalTokens?: number | undefined;
  maxOutputTokensPerCall?: number | undefined;
  maxPromptChars?: number | undefined;
  maxNotebooks?: number | undefined;
  maxSourcesPerNotebook?: number | undefined;
  maxSourceBytes?: number | undefined;
  maxSourceWords?: number | undefined;
  now?: Date | undefined;
}

export interface ProvisionedGuestInvitation {
  guestUserId: string;
  invitationId: string;
  codeHash: string;
  sessionDurationHours: number;
  inviteExpiresAt: Date;
}

export async function provisionGuestInvitation(
  pool: Pool,
  input: ProvisionGuestInvitationInput,
): Promise<ProvisionedGuestInvitation> {
  const now = input.now ?? new Date();
  const guestUserId = randomUUID();
  const invitationId = randomUUID();
  const sessionDurationHours =
    input.sessionDurationHours ?? GUEST_DEFAULT_LIMITS.sessionDurationHours;
  const inviteTtlDays = input.inviteTtlDays ?? GUEST_DEFAULT_LIMITS.inviteTtlDays;
  const inviteExpiresAt =
    input.inviteExpiresAt ?? new Date(now.getTime() + inviteTtlDays * 24 * 60 * 60 * 1000);

  await withTransaction(pool, async (tx) => {
    await tx.query(
      `INSERT INTO users (id, issuer, subject, email, account_type, guest_status, guest_label, disclaimer_accepted)
       VALUES ($1, $2, $3, NULL, 'guest', 'provisioned', $4, false)`,
      [guestUserId, GUEST_ISSUER, `guest:${guestUserId}`, input.label ?? null],
    );
    await tx.query(
      `INSERT INTO guest_quota_ledgers (
         guest_user_id, max_ai_requests, max_total_tokens, max_output_tokens_per_call,
         max_prompt_chars, max_notebooks, max_sources_per_notebook, max_source_bytes, max_source_words
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        guestUserId,
        input.maxAiRequests ?? GUEST_DEFAULT_LIMITS.maxAiRequests,
        input.maxTotalTokens ?? GUEST_DEFAULT_LIMITS.maxTotalTokens,
        input.maxOutputTokensPerCall ?? GUEST_DEFAULT_LIMITS.maxOutputTokensPerCall,
        input.maxPromptChars ?? GUEST_DEFAULT_LIMITS.maxPromptChars,
        input.maxNotebooks ?? GUEST_DEFAULT_LIMITS.maxNotebooks,
        input.maxSourcesPerNotebook ?? GUEST_DEFAULT_LIMITS.maxSourcesPerNotebook,
        input.maxSourceBytes ?? GUEST_DEFAULT_LIMITS.maxSourceBytes,
        input.maxSourceWords ?? GUEST_DEFAULT_LIMITS.maxSourceWords,
      ],
    );
    await tx.query(
      `INSERT INTO guest_invitations (
         id, guest_user_id, code_hash, session_duration_hours, invite_expires_at, status
       ) VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [invitationId, guestUserId, input.codeHash, sessionDurationHours, inviteExpiresAt],
    );
  });

  return {
    guestUserId,
    invitationId,
    codeHash: input.codeHash,
    sessionDurationHours,
    inviteExpiresAt,
  };
}

interface QuotaLedgerRow {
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
}

export function toQuotaSummary(row: QuotaLedgerRow): GuestQuotaSummary {
  const numbers = {
    requestsUsed: row.requests_used,
    maxRequests: row.max_ai_requests,
    tokensUsed: Number(row.tokens_used),
    maxTokens: row.max_total_tokens,
    maxOutputTokensPerCall: row.max_output_tokens_per_call,
  };
  const limit = reachedLimit(numbers);
  return {
    requests_used: row.requests_used,
    max_requests: row.max_ai_requests,
    tokens_used: numbers.tokensUsed,
    max_tokens: row.max_total_tokens,
    max_output_tokens_per_call: row.max_output_tokens_per_call,
    max_prompt_chars: row.max_prompt_chars,
    max_notebooks: row.max_notebooks,
    max_sources_per_notebook: row.max_sources_per_notebook,
    max_source_bytes: Number(row.max_source_bytes),
    max_source_words: row.max_source_words,
    exhausted: limit !== null,
    requests_left: Math.max(0, row.max_ai_requests - row.requests_used),
    tokens_low: tokensLow(numbers),
    exhausted_limit: limit,
  };
}

export type RedeemGuestInvitationResult =
  | {
      ok: true;
      sessionId: string;
      invitationId: string;
      guestUserId: string;
      activatedAt: Date;
      expiresAt: Date;
      sessionDurationHours: number;
      disclaimerAccepted: boolean;
      disclaimerAcceptedAt: Date | null;
      disclaimerVersion: string;
      quota: GuestQuotaSummary;
    }
  | {
      ok: false;
      reason: "invalid" | "expired" | "already_used" | "locked";
    };

export async function redeemGuestInvitation(
  pool: Pool,
  input: { codeHash: string; now?: Date | undefined },
): Promise<RedeemGuestInvitationResult> {
  const now = input.now ?? new Date();
  return withTransaction(pool, async (tx) => {
    const invRes = await tx.query<{
      id: string;
      guest_user_id: string;
      session_duration_hours: number;
      invite_expires_at: Date;
      status: GuestInvitationStatus;
      guest_status: GuestStatus;
      disclaimer_accepted: boolean;
      disclaimer_accepted_at: Date | null;
      disclaimer_version: string | null;
    }>(
      `SELECT i.id, i.guest_user_id, i.session_duration_hours, i.invite_expires_at, i.status,
              u.guest_status, u.disclaimer_accepted, u.disclaimer_accepted_at, u.disclaimer_version
       FROM guest_invitations i
       JOIN users u ON u.id = i.guest_user_id
       WHERE i.code_hash = $1
       FOR UPDATE OF i, u`,
      [input.codeHash],
    );
    const row = invRes.rows[0];
    if (!row) return { ok: false, reason: "invalid" };
    if (row.guest_status === "locked") return { ok: false, reason: "locked" };
    if (row.status !== "pending") return { ok: false, reason: "already_used" };
    if (row.invite_expires_at.getTime() <= now.getTime()) {
      await tx.query(
        `UPDATE guest_invitations SET status = 'expired', invalidated_at = $2 WHERE id = $1`,
        [row.id, now],
      );
      return { ok: false, reason: "expired" };
    }
    if (row.guest_status !== "provisioned") return { ok: false, reason: "already_used" };

    const expiresAt = new Date(now.getTime() + row.session_duration_hours * 60 * 60 * 1000);
    const sessionId = randomUUID();

    await tx.query(
      `UPDATE users
       SET guest_status = 'active', guest_activated_at = $2, guest_expires_at = $3, updated_at = $2
       WHERE id = $1`,
      [row.guest_user_id, now, expiresAt],
    );
    await tx.query(
      `UPDATE guest_invitations SET status = 'redeemed', redeemed_at = $2 WHERE id = $1`,
      [row.id, now],
    );
    await tx.query(
      `INSERT INTO guest_sessions (id, guest_user_id, invitation_id, issued_at, expires_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $4)`,
      [sessionId, row.guest_user_id, row.id, now, expiresAt],
    );
    const quotaRes = await tx.query<QuotaLedgerRow>(
      `SELECT requests_used, max_ai_requests, tokens_used, max_total_tokens,
              max_output_tokens_per_call, max_prompt_chars, max_notebooks,
              max_sources_per_notebook, max_source_bytes, max_source_words
       FROM guest_quota_ledgers WHERE guest_user_id = $1`,
      [row.guest_user_id],
    );
    const ledger = quotaRes.rows[0];
    if (!ledger) throw new Error(`Missing guest_quota_ledgers row for ${row.guest_user_id}`);

    return {
      ok: true,
      sessionId,
      invitationId: row.id,
      guestUserId: row.guest_user_id,
      activatedAt: now,
      expiresAt,
      sessionDurationHours: row.session_duration_hours,
      disclaimerAccepted: row.disclaimer_accepted,
      disclaimerAcceptedAt: row.disclaimer_accepted_at,
      disclaimerVersion: row.disclaimer_version ?? GUEST_DEFAULT_LIMITS.disclaimerVersion,
      quota: toQuotaSummary(ledger),
    };
  });
}

export interface GuestAccountListItem {
  guestUserId: string;
  label: string | null;
  guestStatus: GuestStatus;
  invitationStatus: GuestInvitationStatus;
  codeHash: string;
  sessionDurationHours: number;
  inviteExpiresAt: Date;
  activatedAt: Date | null;
  expiresAt: Date | null;
  lockedAt: Date | null;
  disclaimerAccepted: boolean;
  disclaimerAcceptedAt: Date | null;
  requestsUsed: number;
  maxAiRequests: number;
  tokensUsed: number;
  maxTotalTokens: number;
  notebookCount: number;
}

export async function listGuestAccounts(
  pool: Pool,
  statusFilter?: GuestStatus,
): Promise<GuestAccountListItem[]> {
  const res = await pool.query<{
    guest_user_id: string;
    guest_label: string | null;
    guest_status: GuestStatus;
    invitation_status: GuestInvitationStatus;
    code_hash: string;
    session_duration_hours: number;
    invite_expires_at: Date;
    guest_activated_at: Date | null;
    guest_expires_at: Date | null;
    guest_locked_at: Date | null;
    disclaimer_accepted: boolean;
    disclaimer_accepted_at: Date | null;
    requests_used: number;
    max_ai_requests: number;
    tokens_used: string | number;
    max_total_tokens: number;
    notebook_count: string | number;
  }>(
    `SELECT u.id AS guest_user_id, u.guest_label, u.guest_status,
            i.status AS invitation_status, i.code_hash, i.session_duration_hours, i.invite_expires_at,
            u.guest_activated_at, u.guest_expires_at, u.guest_locked_at,
            u.disclaimer_accepted, u.disclaimer_accepted_at,
            q.requests_used, q.max_ai_requests, q.tokens_used, q.max_total_tokens,
            (SELECT count(*) FROM notebooks n WHERE n.owner_id = u.id) AS notebook_count
     FROM users u
     JOIN guest_invitations i ON i.guest_user_id = u.id
     JOIN guest_quota_ledgers q ON q.guest_user_id = u.id
     WHERE u.account_type = 'guest'
       AND ($1::text IS NULL OR u.guest_status = $1)
     ORDER BY u.created_at DESC`,
    [statusFilter ?? null],
  );
  return res.rows.map((r) => ({
    guestUserId: r.guest_user_id,
    label: r.guest_label,
    guestStatus: r.guest_status,
    invitationStatus: r.invitation_status,
    codeHash: r.code_hash,
    sessionDurationHours: r.session_duration_hours,
    inviteExpiresAt: r.invite_expires_at,
    activatedAt: r.guest_activated_at,
    expiresAt: r.guest_expires_at,
    lockedAt: r.guest_locked_at,
    disclaimerAccepted: r.disclaimer_accepted,
    disclaimerAcceptedAt: r.disclaimer_accepted_at,
    requestsUsed: r.requests_used,
    maxAiRequests: r.max_ai_requests,
    tokensUsed: Number(r.tokens_used),
    maxTotalTokens: r.max_total_tokens,
    notebookCount: Number(r.notebook_count),
  }));
}
