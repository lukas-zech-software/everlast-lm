import type { Pool } from "pg";
import { AppError, GUEST_LIMIT_MESSAGE, type GuestQuotaGate } from "@everlast-lm/contracts";
import {
  beginGuestAttempt,
  checkGuestAllowance,
  endGuestAttempt,
  finishGuestTokens,
  getGuestWorkspaceLimits,
  reserveGuestTokens,
  type GuestAllowanceExhausted,
  type GuestProcess,
} from "./quota-repository.ts";

export interface GuestQuotaGateOptions {
  process: GuestProcess;
  /** Shown to the guest together with the reached limit. */
  contactEmail?: string | undefined;
  now?: (() => Date) | undefined;
}

/** `GuestQuotaGate` over the ledger, shared by the API and the worker (FR-GA-05, FR-GA-07, CC-09). */
export function createGuestQuotaGate(pool: Pool, options: GuestQuotaGateOptions): GuestQuotaGate {
  const now = () => options.now?.() ?? new Date();
  const contact = options.contactEmail ? { contact_email: options.contactEmail } : {};

  function rejection(result: { status: "locked" } | GuestAllowanceExhausted): AppError {
    if (result.status === "locked") {
      return new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: options.contactEmail ? contact : undefined,
      });
    }
    return new AppError("GuestQuotaExceeded", 429, GUEST_LIMIT_MESSAGE, {
      details: {
        limit: result.limit,
        requests_used: result.requestsUsed,
        max_requests: result.maxRequests,
        tokens_used: result.tokensUsed,
        max_tokens: result.maxTokens,
        ...contact,
      },
    });
  }

  return {
    getLimitsForUser: (userId) => getGuestWorkspaceLimits(pool, userId),
    async assertAvailable(input) {
      const result = await checkGuestAllowance(pool, { ...input, now: now() });
      if (result.status === "locked" || result.status === "exhausted") throw rejection(result);
    },
    async beginAttempt(input) {
      const result = await beginGuestAttempt(pool, {
        ...input,
        process: options.process,
        now: now(),
      });
      if (result.status === "owner") return null;
      if (result.status !== "admitted") throw rejection(result);
      return { attemptId: result.attemptId, maxOutputTokens: result.maxOutputTokens };
    },
    reserveTokens: (input) => reserveGuestTokens(pool, input),
    finishTokens: (input) => finishGuestTokens(pool, input),
    async endAttempt(input) {
      await endGuestAttempt(pool, { ...input, now: now() });
    },
  };
}
