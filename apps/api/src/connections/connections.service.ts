import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  AppError,
  type EndpointResponse,
  type ParsedAuthorizeDriveBody,
} from "@everlast-lm/contracts";
import {
  consumeOAuthStartTicket,
  consumeOAuthState,
  createDelegatedConnection,
  createOAuthStartTicket,
  createOAuthState,
  getActiveDelegatedConnection,
  listDelegatedConnectionsForUser,
  requestSourceSync,
  resolveSyncChannel,
  revokeDelegatedConnection,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import {
  DRIVE_OAUTH_CLIENT,
  JOB_NOTIFIER,
  type DriveOAuthClient,
  type JobNotifier,
} from "../cloud/tokens.ts";
import type { AuthenticatedUser } from "../common/current-user.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import { createSignedState, verifySignedState } from "./oauth-state.ts";

/**
 * Delegated Google Drive OAuth & push-webhook sync workflow (D11, FR-SI-01 Subset B, FR-SI-05, NFR-SEC-02).
 * Uses a single-use first-party start ticket (`POST .../authorize` -> `GET .../start?ticket=...`) so browser
 * navigation sets the `HttpOnly` nonce cookie without placing a bearer JWT in the query string.
 */

const START_TICKET_TTL_SECONDS = 5 * 60;
const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const PICKER_TOKEN_TTL_MS = 60 * 60 * 1000;

function sha256Base64Url(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/** Deterministic UUID-shaped idempotency key from Drive webhook channel + message number. */
export function webhookAttemptId(channelId: string, messageNumber: string): string {
  const hex = createHash("sha256").update(`${channelId}:${messageNumber}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    @Inject(DRIVE_OAUTH_CLIENT) private readonly driveOAuth: DriveOAuthClient | null,
    @Inject(JOB_NOTIFIER) private readonly notifyJobs: JobNotifier,
  ) {}

  async list(user: AuthenticatedUser): Promise<EndpointResponse<"listDriveConnections">> {
    const connections = await listDelegatedConnectionsForUser(this.database, user.userId);
    return { connections };
  }

  async authorize(
    user: AuthenticatedUser,
    body: ParsedAuthorizeDriveBody,
    requestOrigin: string,
  ): Promise<EndpointResponse<"authorizeGoogleDrive">> {
    if (!this.driveOAuth) {
      throw new AppError("RetryableFailure", 503, "Google Drive access is not configured");
    }
    const rawTicket = randomBytes(32).toString("base64url");
    const ticketHash = sha256Base64Url(rawTicket);
    const expiresAt = new Date(Date.now() + START_TICKET_TTL_SECONDS * 1000);
    await createOAuthStartTicket(this.database, {
      ticketHash,
      userId: user.userId,
      returnTo: body.return_to ?? "/",
      ttlSeconds: START_TICKET_TTL_SECONDS,
    });
    const startUrl = new URL("/api/connections/google-drive/start", requestOrigin);
    startUrl.searchParams.set("ticket", rawTicket);
    return {
      start_url: startUrl.toString(),
      expires_at: expiresAt.toISOString(),
    };
  }

  async startOAuth(ticket: string | undefined): Promise<{
    redirectUrl: string;
    nonce: string;
    maxAgeSeconds: number;
  }> {
    if (!this.driveOAuth) {
      throw new AppError("RetryableFailure", 503, "Google Drive access is not configured");
    }
    if (!ticket) {
      throw new AppError("InvalidOAuthTicket", 401, "Invalid or expired OAuth start ticket");
    }
    const consumed = await consumeOAuthStartTicket(this.database, sha256Base64Url(ticket));
    if (!consumed) {
      throw new AppError("InvalidOAuthTicket", 401, "Invalid or expired OAuth start ticket");
    }

    const nonce = randomBytes(32).toString("base64url");
    const nonceHash = sha256Base64Url(nonce);
    const codeVerifier = randomBytes(48).toString("base64url");
    const codeChallenge = sha256Base64Url(codeVerifier);

    await createOAuthState(this.pool, {
      nonceHash,
      userId: consumed.userId,
      codeVerifier,
      returnTo: consumed.returnTo,
      ttlSeconds: OAUTH_STATE_TTL_SECONDS,
    });

    const state = createSignedState(this.config.driveOAuthStateSecret, {
      userId: consumed.userId,
      returnTo: consumed.returnTo,
      nonceHash,
      ttlMs: OAUTH_STATE_TTL_SECONDS * 1000,
    });
    return {
      redirectUrl: this.driveOAuth.authorizationUrl(state, codeChallenge),
      nonce,
      maxAgeSeconds: OAUTH_STATE_TTL_SECONDS,
    };
  }

  async completeCallback(input: {
    state: string | undefined;
    code: string | undefined;
    cookieNonce: string | undefined;
  }): Promise<string> {
    if (!this.driveOAuth) {
      throw new AppError("NotFound", 404, "Not found");
    }
    const invalidState = () =>
      new AppError("ValidationFailed", 400, "Invalid or expired authorization state");

    const claims = input.state
      ? verifySignedState(this.config.driveOAuthStateSecret, input.state)
      : null;
    if (!claims || !input.code || !input.cookieNonce) {
      throw invalidState();
    }
    if (!constantTimeEquals(sha256Base64Url(input.cookieNonce), claims.nonceHash)) {
      throw invalidState();
    }
    const pending = await consumeOAuthState(this.pool, claims.nonceHash, claims.userId);
    if (!pending) {
      throw invalidState();
    }

    let stored: { secretRef: string; scopes: string[]; accountLabel: string | null };
    try {
      stored = await this.driveOAuth.exchangeAndStore(
        claims.userId,
        input.code,
        pending.codeVerifier,
      );
    } catch {
      throw new AppError("ValidationFailed", 400, "Google Drive access could not be granted");
    }

    await createDelegatedConnection(this.pool, {
      userId: claims.userId,
      secretRef: stored.secretRef,
      scopes: stored.scopes,
      accountLabel: stored.accountLabel,
    });

    const destinationOrigin = this.config.corsOrigin ?? "";
    return destinationOrigin
      ? new URL(pending.returnTo, destinationOrigin).toString()
      : pending.returnTo;
  }

  async revoke(
    user: AuthenticatedUser,
    connectionId: string,
  ): Promise<EndpointResponse<"revokeGoogleDrive">> {
    const revoked = await revokeDelegatedConnection(this.pool, user.userId, connectionId);
    if (!revoked) {
      throw new AppError("ConnectionNotFound", 404, "Connection not found");
    }
    return undefined;
  }

  async getPickerToken(
    user: AuthenticatedUser,
    connectionId: string,
  ): Promise<EndpointResponse<"getDrivePickerToken">> {
    if (!this.driveOAuth?.pickerConfig || !this.driveOAuth.mintPickerAccessToken) {
      throw new AppError("RetryableFailure", 503, "Google Picker is not configured");
    }
    const connection = await getActiveDelegatedConnection(this.pool, user.userId, connectionId);
    if (!connection) {
      throw new AppError("ConnectionNotFound", 404, "Connection not found");
    }
    const accessToken = await this.driveOAuth.mintPickerAccessToken(
      user.userId,
      connection.secret_ref,
    );
    return {
      access_token: accessToken,
      expires_at: new Date(Date.now() + PICKER_TOKEN_TTL_MS).toISOString(),
      api_key: this.driveOAuth.pickerConfig.developerKey,
      app_id: this.driveOAuth.pickerConfig.appId,
    };
  }

  async handleWebhook(
    headers: Record<string, string | string[] | undefined>,
  ): Promise<202 | 204 | 404> {
    const channelId = String(headers["x-goog-channel-id"] ?? "");
    const token = String(headers["x-goog-channel-token"] ?? "");
    const resourceState = String(headers["x-goog-resource-state"] ?? "");
    const messageNumber = String(headers["x-goog-message-number"] ?? "");
    if (!channelId || !token) return 404;

    const mapped = await resolveSyncChannel(this.pool, channelId, token);
    if (!mapped) return 404;
    if (resourceState === "sync") return 204;

    const attemptId = webhookAttemptId(channelId, messageNumber);
    await requestSourceSync(this.pool, mapped.ownerId, mapped.notebookId, mapped.sourceId, {
      attemptId,
      trigger: "webhook",
    });
    this.notifyJobs();
    return 202;
  }
}
