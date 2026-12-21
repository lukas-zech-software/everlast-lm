import { Inject, Injectable } from "@nestjs/common";
import { hasActiveOutboxJobs, lockExpiredGuests } from "@everlast-lm/db";
import { ActiveGenerations } from "../common/active-generations.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GuestService } from "./guest.service.ts";
import { GUEST_RUNTIME_DEPS, type GuestRuntimeDeps } from "./tokens.ts";

/**
 * Automatic 30-minute idle auto-pause orchestrator (FR-GA-04, Q3 -> A, D4, D31).
 * Invoked by delayed Cloud Tasks `POST /internal/idle-check`:
 * - If already paused: returns `already_paused` (0 DB calls, 0 new tasks).
 * - If active generations, active worker jobs, or activity within idle threshold: reschedules.
 * - Otherwise: locks expired guests + writes GCS tombstones, suspends DB pool, pauses Cloud SQL.
 */

export interface IdleCheckResponse {
  action: "already_paused" | "rescheduled" | "paused";
  next_check_at?: string | undefined;
}

@Injectable()
export class IdleCheckService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly connection: DatabaseConnection,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(GUEST_RUNTIME_DEPS) private readonly deps: GuestRuntimeDeps,
    private readonly activeGenerations: ActiveGenerations,
    private readonly guestService: GuestService,
  ) {}

  async runIdleCheck(): Promise<IdleCheckResponse> {
    const sqlState = await this.deps.sqlController.getState();
    if (sqlState === "paused") {
      return { action: "already_paused" };
    }

    const now = this.deps.now();
    const thresholdMs = this.config.guestIdlePauseMinutes * 60_000;

    if (this.activeGenerations.hasActive()) {
      return this.reschedule(now, this.config.guestIdlePauseMinutes * 60);
    }

    if (this.connection.lifecycle.isReady() && (await hasActiveOutboxJobs(this.connection.pool))) {
      return this.reschedule(now, this.config.guestIdlePauseMinutes * 60);
    }

    const lastActivity = await this.deps.gateStorage.readLastActivity();
    if (lastActivity) {
      const elapsedMs = now.getTime() - lastActivity.getTime();
      if (elapsedMs < thresholdMs) {
        const remainingSeconds = Math.max(60, Math.ceil((thresholdMs - elapsedMs) / 1000));
        return this.reschedule(now, remainingSeconds);
      }
    }

    if (this.connection.lifecycle.isReady()) {
      const locked = await lockExpiredGuests(this.connection.pool, now).catch(() => []);
      for (const guest of locked) {
        await this.guestService.recordRevocationTombstone(guest.guestUserId, guest.codeHash);
      }
      await this.connection.lifecycle.suspend();
    }

    await this.deps.sqlController.pause();
    return { action: "paused" };
  }

  private async reschedule(now: Date, delaySeconds: number): Promise<IdleCheckResponse> {
    await this.deps.idleScheduler.scheduleIdleCheck(delaySeconds);
    return {
      action: "rescheduled",
      next_check_at: new Date(now.getTime() + delaySeconds * 1000).toISOString(),
    };
  }
}
