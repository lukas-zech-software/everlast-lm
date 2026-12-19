import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  AppError,
  AuthorizeDriveBodySchema,
  type EndpointResponse,
  type ParsedAuthorizeDriveBody,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { Public } from "../common/public.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { ConnectionsService } from "./connections.service.ts";

/**
 * Delegated Google Drive HTTP transport (FR-SI-01 Subset B, D11, FR-PL-01/03).
 * The trusted web origin posts a single-use ticket in the body of a top-level navigation. The API binds the
 * provider callback to that browser with an HttpOnly nonce and PKCE.
 */

const NONCE_COOKIE_NAME = "everlast_oauth_nonce";
const OAUTH_COOKIE_PATH = "/api/connections/google-drive";

function firstHeader(value: string | string[] | undefined): string | undefined {
  const first = (typeof value === "string" ? value.split(",")[0] : value?.[0])?.trim();
  return first === "" ? undefined : first;
}

function isSecureRequest(req: Request): boolean {
  return (
    firstHeader(req.headers["x-forwarded-proto"]) === "https" ||
    req.secure ||
    Boolean(process.env.K_SERVICE)
  );
}

function formatNonceCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const secure = isSecureRequest(req) ? "; Secure" : "";
  return `${NONCE_COOKIE_NAME}=${value}; HttpOnly; SameSite=Lax; Path=${OAUTH_COOKIE_PATH}; Max-Age=${maxAgeSeconds}${secure}`;
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

function requestOriginOf(req: Request): string {
  const proto = firstHeader(req.headers["x-forwarded-proto"]) ?? (req.protocol || "http");
  const host = firstHeader(req.headers["x-forwarded-host"]) ?? req.get("host") ?? "127.0.0.1";
  return `${proto}://${host}`;
}

@Controller("api/connections/google-drive")
export class ConnectionsController {
  constructor(
    private readonly connections: ConnectionsService,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<EndpointResponse<"listDriveConnections">> {
    return this.connections.list(user);
  }

  @Post("authorize")
  @HttpCode(201)
  authorize(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: AuthorizeDriveBodySchema }) body: ParsedAuthorizeDriveBody,
    @Req() req: Request,
  ): Promise<EndpointResponse<"authorizeGoogleDrive">> {
    return this.connections.authorize(user, body, requestOriginOf(req));
  }

  @Public()
  @Post("start")
  async start(
    @Body("ticket") ticket: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const origin = req.get("origin");
    const allowedOrigins =
      this.config.corsOrigins ??
      (this.config.corsOrigin !== undefined ? [this.config.corsOrigin] : undefined);
    const isAllowedOrigin =
      allowedOrigins !== undefined
        ? origin !== undefined && allowedOrigins.includes(origin)
        : origin === requestOriginOf(req);
    if (!isAllowedOrigin) {
      throw new AppError("InvalidOAuthTicket", 401, "Invalid or expired OAuth start ticket");
    }
    const returnOrigin = allowedOrigins !== undefined ? origin : undefined;
    const { redirectUrl, nonce, maxAgeSeconds } = await this.connections.startOAuth(
      ticket,
      returnOrigin,
    );
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Set-Cookie", formatNonceCookie(req, nonce, maxAgeSeconds));
    res.redirect(303, redirectUrl);
  }

  @Public()
  @Get("callback")
  async callback(
    @Query("state") state: unknown,
    @Query("code") code: unknown,
    @Query("error") error: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const location = await this.connections.completeCallback({
      state,
      code,
      error,
      cookieNonce: readCookie(req, NONCE_COOKIE_NAME),
    });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Set-Cookie", formatNonceCookie(req, "", 0));
    res.redirect(302, location);
  }

  @Delete(":connectionId")
  @HttpCode(204)
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param("connectionId") connectionId: string,
  ): Promise<EndpointResponse<"revokeGoogleDrive">> {
    return this.connections.revoke(user, connectionId);
  }
}
