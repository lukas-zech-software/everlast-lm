import { Inject, Injectable } from "@nestjs/common";
import {
  AppError,
  GUEST_SESSION_TOKEN_PREFIX,
  GuestWakeBodySchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { TOKEN_VERIFIER, type IdentityVerifier } from "../auth/identity.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GuestService } from "./guest.service.ts";
import { GuestTokenService, hashActivationCode } from "./guest-token.ts";
import { GUEST_RUNTIME_DEPS, type GuestRuntimeDeps } from "./tokens.ts";

/**
 * Pre-wake authorization & idempotent Cloud SQL startup orchestration (FR-GA-04, D31).
 * Never opens a DB connection or starts Cloud SQL before verifying a valid pending code,
 * non-revoked unexpired guest token, or verified owner token.
 */

const WAKE_POLL_SECONDS = 4;

@Injectable()
export class WakeService {
  private readonly tokens: GuestTokenService;
  private startInFlight: Promise<"starting" | "ready"> | null = null;

  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(GUEST_RUNTIME_DEPS) private readonly deps: GuestRuntimeDeps,
    @Inject(TOKEN_VERIFIER) private readonly ownerVerifier: IdentityVerifier,
    @Inject(DATABASE_CONNECTION) private readonly connection: DatabaseConnection,
    private readonly guestService: GuestService,
  ) {
    this.tokens = new GuestTokenService(config.guestSessionSecret);
  }

  private contactDetails(): Record<string, unknown> | undefined {
    return this.config.guestContactEmail
      ? { contact_email: this.config.guestContactEmail }
      : undefined;
  }

  async wake(input: {
    rawBody: unknown;
    authorization: string | undefined;
    ip: string;
  }): Promise<{ status: 200 | 202; body: EndpointResponse<"guestWake"> }> {
    this.guestService.assertRateLimit(input.ip, "wake");

    await this.authorizePreWake(input.rawBody, input.authorization);

    const state = await this.deps.sqlController.getState();
    if (state === "ready") {
      await this.finishReady();
      return { status: 200, body: { state: "ready" } };
    }

    try {
      const nextState = await this.triggerSingleFlightStart();
      if (nextState === "ready") {
        await this.finishReady();
        return { status: 200, body: { state: "ready" } };
      }
    } catch (err) {
      throw new AppError(
        "ServiceUnavailable",
        503,
        "Unable to start the demo environment right now. Please try again shortly.",
        {
          cause: err,
          details: this.contactDetails(),
        },
      );
    }

    // Schedule idle-check safety net even while starting so an abandoned wake auto-pauses cleanly.
    await this.deps.idleScheduler
      .scheduleIdleCheck(this.config.guestIdlePauseMinutes * 60)
      .catch(() => undefined);

    return {
      status: 202,
      body: { state: "starting", poll_after_seconds: WAKE_POLL_SECONDS },
    };
  }

  private async authorizePreWake(
    rawBody: unknown,
    authorization: string | undefined,
  ): Promise<void> {
    const now = this.deps.now();
    if (rawBody !== null && typeof rawBody === "object" && Object.keys(rawBody).length > 0) {
      await this.authorizeInvitationCode(rawBody, now);
      return;
    }
    await this.authorizeBearerHeader(authorization, now);
  }

  private async authorizeInvitationCode(rawBody: object, now: Date): Promise<void> {
    const parsed = GuestWakeBodySchema.safeParse(rawBody);
    if (!parsed.success || !parsed.data.code || !this.config.guestAccessEnabled) {
      throw new AppError("GuestInvitationInvalid", 403, "Invalid invitation code", {
        details: this.contactDetails(),
      });
    }
    const codeHash = hashActivationCode(parsed.data.code);
    const manifest = await this.deps.gateStorage.readInvitationManifest(codeHash);
    if (manifest?.status !== "pending" || Date.parse(manifest.invite_expires_at) <= now.getTime()) {
      throw new AppError(
        "GuestInvitationInvalid",
        403,
        "This invitation link is invalid, expired, or has already been used.",
        { details: this.contactDetails() },
      );
    }
  }

  private async authorizeBearerHeader(authorization: string | undefined, now: Date): Promise<void> {
    const rawAuth = authorization?.trim();
    const bearer = rawAuth?.toLowerCase().startsWith("bearer ")
      ? rawAuth.slice(7).trim()
      : undefined;

    if (bearer?.startsWith(GUEST_SESSION_TOKEN_PREFIX)) {
      await this.authorizeGuestBearer(bearer, now);
      return;
    }
    if (bearer) {
      await this.ownerVerifier.verifyAuthorizationHeader(authorization);
      return;
    }
    throw new AppError("GuestInvitationInvalid", 403, "Valid invitation or session required", {
      details: this.contactDetails(),
    });
  }

  private async authorizeGuestBearer(bearer: string, now: Date): Promise<void> {
    if (!this.config.guestAccessEnabled) {
      throw new AppError("GuestSessionExpired", 401, "Guest access is disabled", {
        details: this.contactDetails(),
      });
    }
    const verified = this.tokens.verify(bearer, now);
    if (!verified.ok || (await this.deps.gateStorage.isGuestRevoked(verified.guestUserId))) {
      throw new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: this.contactDetails(),
      });
    }
  }

  private triggerSingleFlightStart(): Promise<"starting" | "ready"> {
    if (this.startInFlight) return this.startInFlight;
    const p = this.deps.sqlController.ensureStarted().finally(() => {
      this.startInFlight = null;
    });
    this.startInFlight = p;
    return p;
  }

  private async finishReady(): Promise<void> {
    if (!this.connection.lifecycle.isReady()) {
      await this.connection.lifecycle.ensureReady();
    }
    await this.deps.gateStorage.touchActivity().catch(() => undefined);
    await this.deps.idleScheduler
      .scheduleIdleCheck(this.config.guestIdlePauseMinutes * 60)
      .catch(() => undefined);
  }
}
