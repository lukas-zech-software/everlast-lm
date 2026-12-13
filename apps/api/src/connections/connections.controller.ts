import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  AuthorizeDriveBodySchema,
  type EndpointResponse,
  type ParsedAuthorizeDriveBody,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { Public } from "../common/public.decorator.ts";
import { ConnectionsService } from "./connections.service.ts";

/**
 * Delegated Google Drive HTTP transport (FR-SI-01 Subset B, D11, FR-PL-01/03).
 * Browser redirects (`start`, `callback`) are `@Public()` because they happen outside bearer-authenticated `fetch`;
 * they are bound to the originating user via single-use start tickets, an `HttpOnly` nonce cookie, and PKCE.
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
  constructor(private readonly connections: ConnectionsService) {}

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
  @Get("start")
  async start(
    @Query("ticket") ticket: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const { redirectUrl, nonce, maxAgeSeconds } = await this.connections.startOAuth(ticket);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Set-Cookie", formatNonceCookie(req, nonce, maxAgeSeconds));
    res.redirect(302, redirectUrl);
  }

  @Public()
  @Get("callback")
  async callback(
    @Query("state") state: string | undefined,
    @Query("code") code: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const location = await this.connections.completeCallback({
      state,
      code,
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

  @Get(":connectionId/picker-token")
  pickerToken(
    @CurrentUser() user: AuthenticatedUser,
    @Param("connectionId") connectionId: string,
  ): Promise<EndpointResponse<"getDrivePickerToken">> {
    return this.connections.getPickerToken(user, connectionId);
  }
}
