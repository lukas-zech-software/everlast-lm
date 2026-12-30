import type { GuestLimitKind } from "@everlast-lm/contracts";

/** The one rule for "used up" and "nearly used up" (FR-GA-05, FR-GA-07). Shared by the ledger and the session. */

export interface AllowanceNumbers {
  requestsUsed: number;
  maxRequests: number;
  tokensUsed: number;
  maxTokens: number;
  maxOutputTokensPerCall: number;
}

const WARNING_SHARE = 0.2;

/**
 * Reservations keep the last tokens unusable for most calls, so the limit counts as reached a little earlier: four
 * times the output limit per call, but at most 5% of the token limit (8,192 with the defaults).
 */
function closingReserve(n: AllowanceNumbers): number {
  return Math.min(4 * n.maxOutputTokensPerCall, Math.floor(n.maxTokens / 20));
}

export function reachedLimit(n: AllowanceNumbers): GuestLimitKind | null {
  if (n.requestsUsed >= n.maxRequests) return "requests";
  return n.maxTokens - n.tokensUsed < closingReserve(n) ? "tokens" : null;
}

export function tokensLow(n: AllowanceNumbers): boolean {
  return n.maxTokens - n.tokensUsed < WARNING_SHARE * n.maxTokens;
}
