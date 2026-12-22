import {
  AppError,
  type GuestAiReservation,
  type GuestQuotaGate,
  type GuestWorkspaceLimits,
} from "@everlast-lm/contracts";
import {
  getGuestWorkspaceLimits,
  releaseGuestAiQuota,
  reserveGuestAiQuota,
  settleGuestAiQuota,
  type Pool,
} from "@everlast-lm/db";

/**
 * Worker-side DB-backed implementation of `GuestQuotaGate` (FR-GA-05, C-03, CC-09).
 */
export function createWorkerGuestQuotaGate(pool: Pool): GuestQuotaGate {
  return {
    getLimitsForUser(userId: string): Promise<GuestWorkspaceLimits | null> {
      return getGuestWorkspaceLimits(pool, userId);
    },

    async reserveAiCall(input: {
      userId: string;
      feature: string;
      mode: "interactive" | "background";
    }): Promise<GuestAiReservation | "exhausted" | null> {
      const res = await reserveGuestAiQuota(pool, {
        userId: input.userId,
        feature: input.feature,
      });
      if (res.status === "owner") return null;
      if (res.status === "locked") {
        throw new AppError("GuestSessionExpired", 401, "Your demo session has expired.");
      }
      if (res.status === "exhausted") {
        if (input.mode === "background") return "exhausted";
        throw new AppError("GuestQuotaExceeded", 429, "Demo AI usage limit reached.", {
          details: {
            requests_used: res.requestsUsed,
            max_requests: res.maxRequests,
            tokens_used: res.tokensUsed,
            max_tokens: res.maxTokens,
          },
        });
      }
      return {
        reservationId: res.reservationId,
        maxOutputTokens: res.maxOutputTokens,
      };
    },

    async settleAiCall(input: {
      reservationId: string;
      inputTokens: number;
      outputTokens: number;
    }): Promise<void> {
      await settleGuestAiQuota(pool, {
        reservationId: input.reservationId,
        inputTokens: input.inputTokens,
        outputTokens: input.outputTokens,
      });
    },

    async releaseAiCall(reservationId: string): Promise<void> {
      await releaseGuestAiQuota(pool, reservationId);
    },
  };
}
