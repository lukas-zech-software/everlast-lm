import { Inject, Injectable, Optional, type OnApplicationBootstrap } from "@nestjs/common";
import {
  AppError,
  type GuestAiReservation,
  type GuestQuotaGate,
  type GuestWorkspaceLimits,
} from "@everlast-lm/contracts";
import {
  getGuestWorkspaceLimits,
  releaseGuestAiQuota,
  releaseOrphanedGuestReservations,
  reserveGuestAiQuota,
  settleGuestAiQuota,
  type Pool,
} from "@everlast-lm/db";
import { GUEST_NOW, type GuestClock } from "../auth/auth.guard.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { PG_POOL } from "../database/database.module.ts";
import { DATABASE_LIFECYCLE, type DatabaseLifecycle } from "../database/database-lifecycle.ts";

/**
 * DB-backed per-guest LLM & workspace quota gate (FR-GA-05, FR-WM-07, D16, CC-09).
 * Business services depend on the `GuestQuotaGate` port via `GUEST_QUOTA_GATE`.
 */
@Injectable()
export class GuestQuotaService implements GuestQuotaGate, OnApplicationBootstrap {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Optional() @Inject(DATABASE_LIFECYCLE) private readonly dbLifecycle?: DatabaseLifecycle,
    @Optional() @Inject(GUEST_NOW) private readonly guestNow?: GuestClock,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.guestAccessEnabled) return;
    if (this.dbLifecycle?.isLazy && !this.dbLifecycle.isReady()) {
      this.dbLifecycle.onReady(async (_db, pool) => {
        await releaseOrphanedGuestReservations(pool, this.now());
      });
      return;
    }
    await this.sweepOrphanedReservations();
  }

  private now(): Date {
    return this.guestNow ? this.guestNow() : new Date();
  }

  getLimitsForUser(userId: string): Promise<GuestWorkspaceLimits | null> {
    if (!this.config.guestAccessEnabled) return Promise.resolve(null);
    return getGuestWorkspaceLimits(this.pool, userId);
  }

  async reserveAiCall(input: {
    userId: string;
    feature: string;
    mode: "interactive" | "background";
  }): Promise<GuestAiReservation | "exhausted" | null> {
    if (!this.config.guestAccessEnabled) return null;
    const result = await reserveGuestAiQuota(this.pool, {
      userId: input.userId,
      feature: input.feature,
      now: this.now(),
    });
    if (result.status === "owner") return null;
    if (result.status === "locked") {
      throw new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: this.config.guestContactEmail
          ? { contact_email: this.config.guestContactEmail }
          : undefined,
      });
    }
    if (result.status === "exhausted") {
      if (input.mode === "background") return "exhausted";
      throw new AppError(
        "GuestQuotaExceeded",
        429,
        "Demo AI usage limit reached. You can continue reading your notebooks and history.",
        {
          details: {
            requests_used: result.requestsUsed,
            max_requests: result.maxRequests,
            tokens_used: result.tokensUsed,
            max_tokens: result.maxTokens,
            ...(this.config.guestContactEmail
              ? { contact_email: this.config.guestContactEmail }
              : {}),
          },
        },
      );
    }
    return {
      reservationId: result.reservationId,
      maxOutputTokens: result.maxOutputTokens,
    };
  }

  async settleAiCall(input: {
    reservationId: string;
    inputTokens: number;
    outputTokens: number;
  }): Promise<void> {
    await settleGuestAiQuota(this.pool, {
      reservationId: input.reservationId,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      now: this.now(),
    });
  }

  async releaseAiCall(reservationId: string): Promise<void> {
    await releaseGuestAiQuota(this.pool, reservationId, this.now());
  }

  async sweepOrphanedReservations(): Promise<number> {
    return releaseOrphanedGuestReservations(this.pool, this.now());
  }
}
