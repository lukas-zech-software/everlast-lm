import { z } from "zod";

/**
 * Guest invitation, disclaimer, wake-up, and per-guest quota contracts (FR-GA-01..06, FR-PL-03, D31).
 */

export const GUEST_DEFAULT_LIMITS = {
  sessionDurationHours: 24,
  inviteTtlDays: 7,
  idlePauseMinutes: 30,
  maxAiRequests: 30,
  maxTotalTokens: 200_000,
  maxOutputTokensPerCall: 2_048,
  maxPromptChars: 2_000,
  maxNotebooks: 3,
  maxSourcesPerNotebook: 5,
  maxSourceBytes: 10_000_000,
  maxSourceWords: 50_000,
  disclaimerVersion: "v1",
} as const;

export const GUEST_SESSION_TOKEN_PREFIX = "everlast_gst_v1.";
export const GUEST_ISSUER = "everlast:guest";

export const AccountTypeSchema = z.enum(["owner", "guest"]);
export type AccountType = z.infer<typeof AccountTypeSchema>;

export const GuestStatusSchema = z.enum(["provisioned", "active", "locked"]);
export type GuestStatus = z.infer<typeof GuestStatusSchema>;

export const GuestInvitationStatusSchema = z.enum([
  "pending",
  "redeemed",
  "expired",
  "revoked",
  "invalidated",
]);
export type GuestInvitationStatus = z.infer<typeof GuestInvitationStatusSchema>;

export const GuestLimitKindSchema = z.enum(["requests", "tokens"]);
export type GuestLimitKind = z.infer<typeof GuestLimitKindSchema>;

export const GuestQuotaSummarySchema = z
  .object({
    requests_used: z.number().int().nonnegative(),
    max_requests: z.number().int().positive(),
    tokens_used: z.number().int().nonnegative(),
    max_tokens: z.number().int().positive(),
    max_output_tokens_per_call: z.number().int().positive(),
    max_prompt_chars: z.number().int().positive(),
    max_notebooks: z.number().int().positive(),
    max_sources_per_notebook: z.number().int().positive(),
    max_source_bytes: z.number().int().positive(),
    max_source_words: z.number().int().positive(),
    exhausted: z.boolean(),
    /** FR-GA-07: requests that are not used yet; a running one still counts as left. */
    requests_left: z.number().int().nonnegative(),
    /** Less than 20% of the token limit is left. */
    tokens_low: z.boolean(),
    exhausted_limit: GuestLimitKindSchema.nullable(),
  })
  .strict();

export type GuestQuotaSummary = z.infer<typeof GuestQuotaSummarySchema>;

export const GuestConfigResponseSchema = z
  .object({
    enabled: z.boolean(),
    contact_email: z.string(),
  })
  .strict();

export type GuestConfigResponse = z.infer<typeof GuestConfigResponseSchema>;

export const GuestWakeBodySchema = z
  .object({
    code: z.string().trim().min(1).max(256).optional(),
  })
  .strict();

export type GuestWakeBody = z.input<typeof GuestWakeBodySchema>;

export const GuestWakeResponseSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("ready") }).strict(),
  z
    .object({
      state: z.literal("starting"),
      poll_after_seconds: z.number().int().positive(),
    })
    .strict(),
]);

export type GuestWakeResponse = z.infer<typeof GuestWakeResponseSchema>;

export const GuestRedeemBodySchema = z
  .object({
    code: z.string().trim().min(1).max(256),
  })
  .strict();

export type GuestRedeemBody = z.input<typeof GuestRedeemBodySchema>;

export const GuestSessionResponseSchema = z
  .object({
    server_now: z.iso.datetime(),
    expires_at: z.iso.datetime(),
    session_duration_hours: z.number().int().positive(),
    disclaimer_accepted: z.boolean(),
    disclaimer_accepted_at: z.iso.datetime().nullable(),
    disclaimer_version: z.string().min(1),
    contact_email: z.string().min(1),
    quota: GuestQuotaSummarySchema,
  })
  .strict();

export type GuestSessionResponse = z.infer<typeof GuestSessionResponseSchema>;

export const GuestRedeemResponseSchema = GuestSessionResponseSchema.extend({
  session_token: z.string().min(1),
}).strict();

export type GuestRedeemResponse = z.infer<typeof GuestRedeemResponseSchema>;

export const AcceptGuestDisclaimerBodySchema = z
  .object({
    acknowledged: z.literal(true),
    disclaimer_version: z.string().trim().min(1).max(32),
  })
  .strict();

export type AcceptGuestDisclaimerBody = z.input<typeof AcceptGuestDisclaimerBodySchema>;

export const AcceptGuestDisclaimerResponseSchema = z
  .object({
    disclaimer_accepted: z.literal(true),
    disclaimer_accepted_at: z.iso.datetime(),
    disclaimer_version: z.string().min(1),
  })
  .strict();

export type AcceptGuestDisclaimerResponse = z.infer<typeof AcceptGuestDisclaimerResponseSchema>;

/** Per-guest workspace & prompt bounds (FR-GA-05, Q1 -> A). */
export interface GuestWorkspaceLimits {
  readonly maxNotebooks: number;
  readonly maxSourcesPerNotebook: number;
  readonly maxSourceBytes: number;
  readonly maxSourceWords: number;
  readonly maxPromptChars: number;
  readonly maxOutputTokensPerCall: number;
}

/** FR-GA-05: scans and recordings are billed by page and minute, so demo accounts cannot import them. */
export const GUEST_FILE_TYPE_MESSAGE =
  "Demo accounts need documents with text. Scans and recordings are not supported.";

export const GUEST_LIMIT_MESSAGE =
  "Demo AI usage limit reached. You can continue reading your notebooks and history.";

/** One call needs more tokens than are left, although the limit is not reached (FR-GA-05). */
export const GUEST_CALL_TOO_LARGE_MESSAGE =
  "Your demo does not have enough AI capacity left for this. Smaller requests may still work.";

/** One question, Studio item, import or own call of the app. It can contain any number of AI calls. */
export interface GuestAttempt {
  readonly attemptId: string;
  readonly maxOutputTokens: number;
}

/**
 * Port to the guest allowance (FR-GA-05, FR-GA-07, CC-09); implemented over PostgreSQL in the API and the worker.
 * Services decide whether an attempt counts as a request. AI adapters reserve and count its tokens.
 */
export interface GuestQuotaGate {
  /** `null` for owner accounts. */
  getLimitsForUser: (userId: string) => Promise<GuestWorkspaceLimits | null>;
  /** Throws `GuestQuotaExceeded` or `GuestSessionExpired` like `beginAttempt`, but holds nothing. */
  assertAvailable: (input: { userId: string; holdsRequest: boolean }) => Promise<void>;
  /** `null` for owner accounts. `holdsRequest`: the attempt can become a counted request. */
  beginAttempt: (input: {
    userId: string;
    feature: string;
    holdsRequest: boolean;
  }) => Promise<GuestAttempt | null>;
  /** False when the tokens do not fit into the rest of the limit; the call must not start then. */
  reserveTokens: (input: { attemptId: string; tokens: number }) => Promise<boolean>;
  finishTokens: (input: {
    attemptId: string;
    reserved: number;
    inputTokens: number;
    outputTokens: number;
  }) => Promise<void>;
  /** Only the first end of an attempt has an effect. */
  endAttempt: (input: { attemptId: string; counted: boolean }) => Promise<void>;
}
