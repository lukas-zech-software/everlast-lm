import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { AppError } from "@everlast-lm/contracts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { IDLE_OIDC_VERIFIER, type IdleOidcVerifier } from "./tokens.ts";

/**
 * Guard for `POST /internal/idle-check` (FR-GA-04, D31, NFR-SEC-01).
 * - Cloud Run / production: requires Google OIDC JWT signed for `CLOUD_TASKS_INVOKER_SA_EMAIL`.
 * - Local dev / test (`!K_SERVICE && NODE_ENV !== "production"`): allows `x-everlast-dev-idle-check: 1`.
 */
@Injectable()
export class IdleOidcGuard implements CanActivate {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(IDLE_OIDC_VERIFIER) private readonly verifier: IdleOidcVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const isLocalDev = !process.env.K_SERVICE && process.env.NODE_ENV !== "production";

    if (isLocalDev && req.headers["x-everlast-dev-idle-check"] === "1") {
      return true;
    }

    const authHeader = req.headers.authorization?.trim();
    const token = authHeader?.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : undefined;
    if (!token || !this.config.cloudTasksInvokerSaEmail || !this.config.publicBaseUrl) {
      throw new AppError("Forbidden", 403, "Forbidden");
    }

    const expectedAudience = new URL("/internal/idle-check", this.config.publicBaseUrl).toString();
    const valid = await this.verifier
      .verifyToken({
        token,
        expectedAudience,
        expectedEmail: this.config.cloudTasksInvokerSaEmail,
      })
      .catch(() => false);

    if (!valid) {
      throw new AppError("Forbidden", 403, "Forbidden");
    }
    return true;
  }
}
