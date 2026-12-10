import { Body, Controller, Get, HttpCode, Inject, Optional, Post } from "@nestjs/common";
import {
  AppError,
  LocalLoginBodySchema,
  type AuthConfigResponse,
  type LocalLoginResponse,
} from "@everlast-lm/contracts";
import { Public } from "../common/public.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { LOCAL_IDENTITY_ISSUER, type LocalIdentityIssuer } from "./local-identity.ts";

const LOCAL_TOKEN_TTL_SECONDS = 3600;

/** Sign-in configuration and the development-only local sign-in (FR-WM-04, FR-013, D6, D22). */
@Public()
@Controller("auth")
export class AuthController {
  constructor(
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Optional() @Inject(LOCAL_IDENTITY_ISSUER) private readonly localIssuer?: LocalIdentityIssuer,
  ) {}

  @Get("config")
  authConfig(): AuthConfigResponse {
    return { method: this.config.signInMethod };
  }

  @Post("local/login")
  @HttpCode(200)
  localLogin(@Body({ schema: LocalLoginBodySchema }) body: { email: string }): LocalLoginResponse {
    if (this.localIssuer === undefined) throw new AppError("NotFound", 404, "Resource not found");
    const email = body.email.toLowerCase();
    return {
      id_token: this.localIssuer.issue(`local:${email}`, {
        email,
        ttlSeconds: LOCAL_TOKEN_TTL_SECONDS,
      }),
      expires_in: LOCAL_TOKEN_TTL_SECONDS,
    };
  }
}
