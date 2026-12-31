import { Inject, Injectable, Optional, type OnApplicationBootstrap } from "@nestjs/common";
import type { GuestQuotaGate } from "@everlast-lm/contracts";
import { createGuestQuotaGate, endOrphanedGuestAttempts, type Pool } from "@everlast-lm/db";
import { GUEST_NOW, type GuestClock } from "../auth/auth.guard.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE_LIFECYCLE, type DatabaseLifecycle } from "../database/database-lifecycle.ts";
import { PG_POOL } from "../database/database.module.ts";

/**
 * API side of the guest allowance (FR-GA-05, FR-GA-07, FR-WM-07, D16, CC-09). Business services depend on the
 * `GuestQuotaGate` port via `GUEST_QUOTA_GATE`; the rules live in `@everlast-lm/db`.
 */
@Injectable()
export class GuestQuotaService implements GuestQuotaGate, OnApplicationBootstrap {
  private readonly gate: GuestQuotaGate;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Optional() @Inject(DATABASE_LIFECYCLE) private readonly dbLifecycle?: DatabaseLifecycle,
    @Optional() @Inject(GUEST_NOW) private readonly guestNow?: GuestClock,
  ) {
    this.gate = createGuestQuotaGate(pool, {
      process: "api",
      contactEmail: config.guestContactEmail,
      now: guestNow,
    });
  }

  /** D16: the one API instance ends the attempts that its predecessor left open. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.guestAccessEnabled) return;
    if (this.dbLifecycle?.isLazy && !this.dbLifecycle.isReady()) {
      this.dbLifecycle.onReady(async (_db, pool) => {
        await this.sweep(pool);
      });
      return;
    }
    await this.sweep(this.pool);
  }

  private sweep(pool: Pool): Promise<number> {
    return endOrphanedGuestAttempts(pool, { process: "api", now: this.guestNow?.() });
  }

  async getLimitsForUser(userId: string): ReturnType<GuestQuotaGate["getLimitsForUser"]> {
    return this.config.guestAccessEnabled ? this.gate.getLimitsForUser(userId) : null;
  }

  async assertAvailable(input: { userId: string; holdsRequest: boolean }): Promise<void> {
    if (this.config.guestAccessEnabled) await this.gate.assertAvailable(input);
  }

  async beginAttempt(
    input: Parameters<GuestQuotaGate["beginAttempt"]>[0],
  ): ReturnType<GuestQuotaGate["beginAttempt"]> {
    return this.config.guestAccessEnabled ? this.gate.beginAttempt(input) : null;
  }

  reserveTokens(input: Parameters<GuestQuotaGate["reserveTokens"]>[0]): Promise<boolean> {
    return this.gate.reserveTokens(input);
  }

  finishTokens(input: Parameters<GuestQuotaGate["finishTokens"]>[0]): Promise<void> {
    return this.gate.finishTokens(input);
  }

  endAttempt(input: Parameters<GuestQuotaGate["endAttempt"]>[0]): Promise<void> {
    return this.gate.endAttempt(input);
  }
}
