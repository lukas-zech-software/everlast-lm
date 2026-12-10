import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { ensureUser, type Database } from "@everlast-lm/db";
import { attachUser } from "../common/current-user.decorator.ts";
import { IS_PUBLIC } from "../common/public.decorator.ts";
import { DATABASE } from "../database/database.module.ts";
import { TOKEN_VERIFIER, type IdentityVerifier } from "./identity.ts";

/**
 * Global authentication (FR-003, FR-009, FR-WM-04, D22): every route except `@Public()` ones needs a verified
 * bearer token; the verified `(issuer, subject)` is provisioned as a local user and attached to the request.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(TOKEN_VERIFIER) private readonly verifier: IdentityVerifier,
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic === true) return true;
    const req = context.switchToHttp().getRequest<Request>();
    const identity = await this.verifier.verifyAuthorizationHeader(req.headers.authorization);
    const user = await ensureUser(this.database, {
      issuer: identity.issuer,
      subject: identity.subject,
      email: identity.email,
    });
    attachUser(req, { userId: user.id, issuer: user.issuer, subject: user.subject });
    return true;
  }
}
