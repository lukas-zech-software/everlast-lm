import { Inject, Injectable, Optional } from "@nestjs/common";
import type { GuestGateStorage } from "@everlast-lm/cloud";
import {
  AcceptGuestDisclaimerBodySchema,
  AppError,
  GUEST_DEFAULT_LIMITS,
  GuestRedeemBodySchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import {
  acceptGuestDisclaimer,
  getGuestSessionState,
  lockGuestAccount,
  redeemGuestInvitation,
  type Pool,
} from "@everlast-lm/db";
import { GUEST_NOW, type GuestClock } from "../auth/auth.guard.ts";
import type { AuthenticatedUser } from "../common/current-user.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { PG_POOL } from "../database/database.module.ts";
import { DATABASE_LIFECYCLE, type DatabaseLifecycle } from "../database/database-lifecycle.ts";
import { GuestTokenService, hashActivationCode } from "./guest-token.ts";
import { GUEST_GATE_STORAGE } from "./tokens.ts";

/**
 * Guest invitation redemption, session status, disclaimer acknowledgement & IP rate limiting
 * (FR-GA-01..03, FR-GA-06, NFR-SEC-01, D31).
 */

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;

@Injectable()
export class GuestService {
  private readonly tokens: GuestTokenService;
  private readonly rateBuckets = new Map<string, number[]>();

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(GUEST_GATE_STORAGE) private readonly gateStorage: GuestGateStorage,
    @Optional() @Inject(DATABASE_LIFECYCLE) private readonly dbLifecycle?: DatabaseLifecycle,
    @Optional() @Inject(GUEST_NOW) private readonly guestNow?: GuestClock,
  ) {
    this.tokens = new GuestTokenService(config.guestSessionSecret);
  }

  private now(): Date {
    return this.guestNow ? this.guestNow() : new Date();
  }

  private contactDetails(): Record<string, unknown> | undefined {
    return this.config.guestContactEmail
      ? { contact_email: this.config.guestContactEmail }
      : undefined;
  }

  assertRateLimit(ip: string, bucket: "wake" | "redeem"): void {
    const key = `${bucket}:${ip || "unknown"}`;
    const nowMs = this.now().getTime();
    const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
    const recent = (this.rateBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - nowMs) / 1000),
      );
      throw new AppError("GuestRateLimited", 429, "Too many requests. Please wait and try again.", {
        details: { retry_after_seconds: retryAfterSeconds },
      });
    }
    recent.push(nowMs);
    this.rateBuckets.set(key, recent);
  }

  getConfig(): EndpointResponse<"guestConfig"> {
    return {
      enabled: this.config.guestAccessEnabled,
      contact_email: this.config.guestContactEmail,
    };
  }

  async redeem(rawBody: unknown, ip: string): Promise<EndpointResponse<"guestRedeem">> {
    this.assertRateLimit(ip, "redeem");
    if (!this.config.guestAccessEnabled) {
      throw new AppError("GuestInvitationInvalid", 403, "Guest invitations are disabled", {
        details: this.contactDetails(),
      });
    }
    if (this.dbLifecycle && !this.dbLifecycle.isReady()) {
      throw new AppError("ServiceUnavailable", 503, "Demo environment is paused or starting", {
        details: { environment_state: this.dbLifecycle.state },
      });
    }
    const parsed = GuestRedeemBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(
        "GuestInvitationInvalid",
        403,
        "This invitation link is invalid or has already been used.",
        {
          details: this.contactDetails(),
        },
      );
    }

    const now = this.now();
    const codeHash = hashActivationCode(parsed.data.code);
    const result = await redeemGuestInvitation(this.pool, { codeHash, now });
    if (!result.ok) {
      throw new AppError(
        "GuestInvitationInvalid",
        403,
        "This invitation link is invalid, expired, or has already been used.",
        {
          details: this.contactDetails(),
        },
      );
    }

    // Best-effort pre-wake manifest invalidation; DB transaction is already authoritative.
    await this.gateStorage
      .markInvitationManifestStatus(codeHash, "redeemed")
      .catch(() => undefined);
    await this.gateStorage.touchActivity().catch(() => undefined);

    const sessionToken = this.tokens.sign({
      sessionId: result.sessionId,
      guestUserId: result.guestUserId,
      issuedAt: result.activatedAt,
      expiresAt: result.expiresAt,
    });

    return {
      session_token: sessionToken,
      server_now: now.toISOString(),
      expires_at: result.expiresAt.toISOString(),
      session_duration_hours: result.sessionDurationHours,
      disclaimer_accepted: result.disclaimerAccepted,
      disclaimer_accepted_at: result.disclaimerAcceptedAt
        ? result.disclaimerAcceptedAt.toISOString()
        : null,
      disclaimer_version: result.disclaimerVersion,
      contact_email: this.config.guestContactEmail,
      quota: result.quota,
    };
  }

  async getSession(user: AuthenticatedUser): Promise<EndpointResponse<"guestSession">> {
    if (user.accountType !== "guest" || !user.guestSessionId) {
      throw new AppError("GuestSessionExpired", 401, "No active guest session", {
        details: this.contactDetails(),
      });
    }
    const state = await getGuestSessionState(this.pool, user.guestSessionId);
    const now = this.now();
    if (
      state?.guestUserId !== user.userId ||
      state.status !== "active" ||
      state.revokedAt !== null ||
      state.expiresAt.getTime() <= now.getTime()
    ) {
      if (state?.status === "active" && state.expiresAt.getTime() <= now.getTime()) {
        const locked = await lockGuestAccount(this.pool, state.guestUserId, {
          reason: "expired",
          now,
        });
        if (locked) {
          await this.recordRevocationTombstone(locked.guestUserId, locked.codeHash);
        }
      }
      throw new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: this.contactDetails(),
      });
    }

    return {
      server_now: now.toISOString(),
      expires_at: state.expiresAt.toISOString(),
      session_duration_hours: state.sessionDurationHours,
      disclaimer_accepted: state.disclaimerAccepted,
      disclaimer_accepted_at: state.disclaimerAcceptedAt
        ? state.disclaimerAcceptedAt.toISOString()
        : null,
      disclaimer_version: state.disclaimerVersion,
      contact_email: this.config.guestContactEmail,
      quota: state.quota,
    };
  }

  async acceptDisclaimer(
    user: AuthenticatedUser,
    rawBody: unknown,
  ): Promise<EndpointResponse<"acceptGuestDisclaimer">> {
    if (user.accountType !== "guest") {
      throw new AppError("GuestSessionExpired", 401, "No active guest session", {
        details: this.contactDetails(),
      });
    }
    const parsed = AcceptGuestDisclaimerBodySchema.safeParse(rawBody);
    if (
      !parsed.success ||
      parsed.data.disclaimer_version !== GUEST_DEFAULT_LIMITS.disclaimerVersion
    ) {
      throw new AppError(
        "ValidationFailed",
        422,
        "You must acknowledge the current demo disclaimer to continue.",
      );
    }
    const now = this.now();
    const res = await acceptGuestDisclaimer(this.pool, {
      guestUserId: user.userId,
      disclaimerVersion: parsed.data.disclaimer_version,
      now,
    });
    if (!res.ok) {
      if (res.reason === "expired_or_locked") {
        const locked = await lockGuestAccount(this.pool, user.userId, { reason: "expired", now });
        if (locked) {
          await this.recordRevocationTombstone(locked.guestUserId, locked.codeHash);
        }
      }
      throw new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: this.contactDetails(),
      });
    }
    return {
      disclaimer_accepted: true,
      disclaimer_accepted_at: res.disclaimerAcceptedAt.toISOString(),
      disclaimer_version: res.disclaimerVersion,
    };
  }

  async recordRevocationTombstone(guestUserId: string, codeHash: string | null): Promise<void> {
    await this.gateStorage.writeRevocationTombstone(guestUserId, "expired").catch(() => undefined);
    if (codeHash) {
      await this.gateStorage
        .markInvitationManifestStatus(codeHash, "expired")
        .catch(() => undefined);
    }
  }
}
