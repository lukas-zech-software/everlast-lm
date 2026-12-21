import {
  Inject,
  Injectable,
  Optional,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AppError, GUEST_SESSION_TOKEN_PREFIX } from "@everlast-lm/contracts";
import {
  ensureUser,
  getGuestSessionState,
  lockGuestAccount,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import { attachUser } from "../common/current-user.decorator.ts";
import { ALLOW_BEFORE_DISCLAIMER, OWNER_ONLY } from "../common/guest-decorators.ts";
import { IS_PUBLIC } from "../common/public.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GuestTokenService } from "../guest/guest-token.ts";
import { TOKEN_VERIFIER, type IdentityVerifier } from "./identity.ts";

/** Optional hook invoked when AuthGuard locks an expired guest (writes GCS revocation tombstone). */
export const GUEST_LOCK_LISTENER = Symbol("GUEST_LOCK_LISTENER");
export type GuestLockListener = (info: {
  guestUserId: string;
  codeHash: string | null;
}) => Promise<void> | void;

/** Optional hook invoked on every authenticated request to record activity for 30-min idle auto-pause. */
export const ACTIVITY_MARKER = Symbol("ACTIVITY_MARKER");
export type ActivityMarker = () => void;

/** Optional clock override for deterministic guest expiry & idle-pause tests. */
export const GUEST_NOW = Symbol("GUEST_NOW");
export type GuestClock = () => Date;

/** Grouped guest lifecycle hooks injected into AuthGuard. */
export const GUEST_AUTH_HOOKS = Symbol("GUEST_AUTH_HOOKS");
export interface GuestAuthHooks {
  readonly onGuestLocked?: GuestLockListener | undefined;
  readonly markActivity?: ActivityMarker | undefined;
  readonly guestNow?: GuestClock | undefined;
}

/**
 * Global authentication (FR-003, FR-009, FR-WM-04, FR-GA-01..03, FR-GA-06, D22, D31):
 * - Owner tokens (`TOKEN_VERIFIER`) provision/attach an `owner` user as before.
 * - Guest tokens (`everlast_gst_v1.*`) verify HMAC signature + DB session/lockout + disclaimer + `@OwnerOnly()`.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly guestTokens: GuestTokenService;
  private readonly database: Database;
  private readonly pool: Pool;
  private readonly dbLifecycle: DatabaseConnection["lifecycle"];

  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER) private readonly verifier: IdentityVerifier,
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Optional() @Inject(GUEST_AUTH_HOOKS) private readonly guestHooks?: GuestAuthHooks,
  ) {
    this.database = connection.database;
    this.pool = connection.pool;
    this.dbLifecycle = connection.lifecycle;
    this.guestTokens = new GuestTokenService(config.guestSessionSecret);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;
    if (!this.dbLifecycle.isReady()) {
      throw new AppError("ServiceUnavailable", 503, "Demo environment is paused or starting", {
        details: { environment_state: this.dbLifecycle.state },
      });
    }
    const req = context.switchToHttp().getRequest<Request>();
    const rawHeader = req.headers.authorization?.trim();
    const bearerToken = rawHeader?.toLowerCase().startsWith("bearer ")
      ? rawHeader.slice(7).trim()
      : undefined;

    if (bearerToken?.startsWith(GUEST_SESSION_TOKEN_PREFIX)) {
      return this.activateGuest(context, req, bearerToken);
    }

    const identity = await this.verifier.verifyAuthorizationHeader(req.headers.authorization);
    const user = await ensureUser(this.database, {
      issuer: identity.issuer,
      subject: identity.subject,
      email: identity.email,
    });
    attachUser(req, {
      userId: user.id,
      issuer: user.issuer,
      subject: user.subject,
      accountType: "owner",
    });
    this.guestHooks?.markActivity?.();
    return true;
  }

  private async activateGuest(
    context: ExecutionContext,
    req: Request,
    token: string,
  ): Promise<boolean> {
    const contactDetails = this.config.guestContactEmail
      ? { contact_email: this.config.guestContactEmail }
      : undefined;
    if (!this.config.guestAccessEnabled) {
      throw new AppError("Unauthenticated", 401, "Guest access is disabled");
    }
    const nowDate = this.guestHooks?.guestNow ? this.guestHooks.guestNow() : new Date();
    const verified = this.guestTokens.verify(token, nowDate);
    if (!verified.ok) {
      throw new AppError("GuestSessionExpired", 401, "Demo session has expired or is invalid", {
        details: contactDetails,
      });
    }
    const state = await getGuestSessionState(this.pool, verified.sessionId);
    if (state?.guestUserId !== verified.guestUserId) {
      throw new AppError("GuestSessionExpired", 401, "Demo session is invalid", {
        details: contactDetails,
      });
    }
    const now = nowDate.getTime();
    if (state.status !== "active" || state.revokedAt !== null || state.expiresAt.getTime() <= now) {
      if (state.status === "active" && state.expiresAt.getTime() <= now) {
        const locked = await lockGuestAccount(this.pool, state.guestUserId, {
          reason: "expired",
          now: nowDate,
        });
        if (locked) {
          await Promise.resolve(this.guestHooks?.onGuestLocked?.(locked)).catch(() => undefined);
        }
      }
      throw new AppError("GuestSessionExpired", 401, "Your demo session has expired", {
        details: contactDetails,
      });
    }

    this.assertGuestRouteAccess(context, state.disclaimerAccepted);

    attachUser(req, {
      userId: state.guestUserId,
      issuer: state.issuer,
      subject: state.subject,
      accountType: "guest",
      guestSessionId: state.sessionId,
      guestExpiresAt: state.expiresAt,
      disclaimerAccepted: state.disclaimerAccepted,
    });
    this.guestHooks?.markActivity?.();
    return true;
  }

  private assertGuestRouteAccess(context: ExecutionContext, disclaimerAccepted: boolean): void {
    const allowBeforeDisclaimer =
      this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_BEFORE_DISCLAIMER, [
        context.getHandler(),
        context.getClass(),
      ]) === true;
    if (!disclaimerAccepted && !allowBeforeDisclaimer) {
      throw new AppError(
        "DisclaimerRequired",
        403,
        "You must accept the demo disclaimer before using the workspace",
      );
    }

    const ownerOnly =
      this.reflector.getAllAndOverride<boolean | undefined>(OWNER_ONLY, [
        context.getHandler(),
        context.getClass(),
      ]) === true;
    if (ownerOnly) {
      throw new AppError(
        "GuestAccountRestricted",
        403,
        "Account settings are not available for guest demo sessions",
      );
    }
  }
}
