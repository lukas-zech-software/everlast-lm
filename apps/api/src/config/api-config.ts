import { createHash, randomBytes } from "node:crypto";
import {
  GUEST_DEFAULT_LIMITS,
  MAX_NOTEBOOKS_PER_USER,
  parseSourceLimitsConfig,
  type SignInMethod,
} from "@everlast-lm/contracts";

/**
 * Backend runtime configuration (FR-PL-01, FR-WM-07, FR-013, FR-005, NFR-SEC-01, D6, D22). Environment names and
 * defaults are the v4.0 ones (specs/016 research R5); invalid configuration stops startup. No secret is read here:
 * the Identity Platform web API key is public by design.
 */

export type AuthMode = "identity-platform" | "local";

export interface IdentityPlatformConfig {
  apiKey: string;
  authDomain: string;
  providerId: string;
  tenantId?: string | undefined;
}

export interface ApiConfig {
  port: number;
  authMode: AuthMode;
  /** Identity Platform project; audience and issuer of verified tokens. Empty in local mode. */
  projectId: string;
  identityPlatform?: IdentityPlatformConfig | undefined;
  checkRevocation: boolean;
  signInMethod: SignInMethod;
  sourceLimit: number;
  notebookLimit: number;
  corsOrigin?: string | undefined;
  corsOrigins?: readonly string[] | undefined;
  /** HMAC signing key for short-lived, revision-bound `/media/:capability` URLs (FR-SI-01/04/05, FR-PL-01). */
  mediaTokenKey: Buffer;
  /** HMAC signing key for first-party Drive OAuth state tokens (D11, FR-SI-01). */
  driveOAuthStateSecret: Buffer;
  /** Package 4.5.8 (FR-GA-01..06, D31): guest invitation & lazy wake-up configuration. */
  guestAccessEnabled: boolean;
  guestContactEmail: string;
  guestIdlePauseMinutes: number;
  guestSessionSecret: Buffer;
  cloudSqlInstanceName?: string | undefined;
  publicBaseUrl?: string | undefined;
  cloudTasksInvokerSaEmail?: string | undefined;
}

export const API_CONFIG = Symbol("API_CONFIG");

function isProductionLike(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV === "production" || Boolean(env.K_SERVICE);
}

function parsePort(raw: string | undefined): number {
  const port = Number(raw ?? 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`PORT must be an integer between 0 and 65535, got ${String(raw)}`);
  }
  return port;
}

function parseSourceLimit(env: NodeJS.ProcessEnv): number {
  const raw = env.MAX_SOURCES_PER_NOTEBOOK ?? env.QUOTA_MAX_SOURCES_PER_NOTEBOOK;
  const parsed = raw === undefined ? {} : { maxSourcesPerNotebook: Number(raw) };
  return parseSourceLimitsConfig(parsed).maxSourcesPerNotebook;
}

/** One or more comma-separated absolute http(s) origins without path, query or fragment (FR-005). */
function parseCorsOrigins(env: NodeJS.ProcessEnv): readonly string[] | undefined {
  const raw = env.CORS_ORIGIN;
  if (raw === undefined || raw === "") {
    if (isProductionLike(env)) throw new Error("CORS_ORIGIN is required in production (FR-005)");
    return undefined;
  }
  const origins: string[] = [];
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (entry === "") {
      throw new Error(
        `CORS_ORIGIN must be an absolute origin such as https://app.example, got ${raw}`,
      );
    }
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new Error(
        `CORS_ORIGIN must be an absolute origin such as https://app.example, got ${raw}`,
      );
    }
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== entry.replace(/\/$/, "")) {
      throw new Error(`CORS_ORIGIN must be an absolute origin without a path, got ${entry}`);
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return origins;
}

/** Provider ID → sign-in kind, as in v4.0: `password`, a `saml.` prefix, otherwise OIDC (D6). */
export function signInMethodFor(identity: IdentityPlatformConfig): SignInMethod {
  const firebase = {
    api_key: identity.apiKey,
    auth_domain: identity.authDomain,
    ...(identity.tenantId ? { tenant_id: identity.tenantId } : {}),
  };
  if (identity.providerId === "password") return { kind: "password", firebase };
  if (identity.providerId.startsWith("saml.")) {
    return { kind: "saml", provider_id: identity.providerId, firebase };
  }
  return { kind: "oidc", provider_id: identity.providerId, firebase };
}

function loadIdentityPlatform(
  env: NodeJS.ProcessEnv,
): IdentityPlatformConfig & { projectId: string } {
  const projectId =
    env.IDENTITY_PLATFORM_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT ?? env.GCP_PROJECT_ID ?? "";
  if (!projectId) {
    throw new Error("GOOGLE_CLOUD_PROJECT is required when AUTH_MODE=identity-platform");
  }
  const apiKey = env.IDENTITY_PLATFORM_API_KEY;
  if (!apiKey) {
    throw new Error("IDENTITY_PLATFORM_API_KEY is required when AUTH_MODE=identity-platform");
  }
  return {
    projectId,
    apiKey,
    authDomain: env.IDENTITY_PLATFORM_AUTH_DOMAIN ?? `${projectId}.firebaseapp.com`,
    providerId: env.IDENTITY_PLATFORM_PROVIDER_ID ?? "oidc.corporate",
    tenantId: env.IDENTITY_PLATFORM_TENANT_ID === "" ? undefined : env.IDENTITY_PLATFORM_TENANT_ID,
  };
}

function deriveHmacKey(raw: string | undefined): Buffer {
  if (raw && raw.trim().length > 0) {
    return createHash("sha256").update(raw, "utf8").digest();
  }
  return randomBytes(32);
}

function nonEmptyEnv(value: string | undefined): string | undefined {
  return value !== undefined && value.length > 0 ? value : undefined;
}

function isValidEmailAddress(value: string): boolean {
  if (value.length === 0 || value.length > 320 || /\s/.test(value)) return false;
  const at = value.indexOf("@");
  if (at <= 0 || at !== value.lastIndexOf("@")) return false;
  const domain = value.slice(at + 1);
  const dot = domain.indexOf(".");
  return dot > 0 && dot < domain.length - 1 && !domain.endsWith(".") && !domain.includes("..");
}

function parseGuestConfig(env: NodeJS.ProcessEnv): {
  guestAccessEnabled: boolean;
  guestContactEmail: string;
  guestIdlePauseMinutes: number;
  guestSessionSecret: Buffer;
  cloudSqlInstanceName?: string | undefined;
  publicBaseUrl?: string | undefined;
  cloudTasksInvokerSaEmail?: string | undefined;
} {
  const guestAccessEnabled = env.GUEST_ACCESS_ENABLED === "true";
  const guestContactEmail = (env.GUEST_CONTACT_EMAIL ?? "").trim();
  if (guestAccessEnabled && !isValidEmailAddress(guestContactEmail)) {
    throw new Error(
      "GUEST_CONTACT_EMAIL must be a valid email address when GUEST_ACCESS_ENABLED=true (FR-GA-06)",
    );
  }
  const rawIdle = env.GUEST_IDLE_PAUSE_MINUTES;
  const guestIdlePauseMinutes =
    rawIdle === undefined || rawIdle === ""
      ? GUEST_DEFAULT_LIMITS.idlePauseMinutes
      : Number(rawIdle);
  if (
    !Number.isInteger(guestIdlePauseMinutes) ||
    guestIdlePauseMinutes < 5 ||
    guestIdlePauseMinutes > 240
  ) {
    throw new Error(
      `GUEST_IDLE_PAUSE_MINUTES must be an integer between 5 and 240, got ${String(rawIdle)}`,
    );
  }
  return {
    guestAccessEnabled,
    guestContactEmail,
    guestIdlePauseMinutes,
    guestSessionSecret: deriveHmacKey(env.GUEST_SESSION_SECRET),
    cloudSqlInstanceName: nonEmptyEnv(env.CLOUD_SQL_INSTANCE_NAME),
    publicBaseUrl: nonEmptyEnv(env.PUBLIC_BASE_URL),
    cloudTasksInvokerSaEmail: nonEmptyEnv(env.CLOUD_TASKS_INVOKER_SA_EMAIL),
  };
}

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const rawAuthMode = env.AUTH_MODE ?? "identity-platform";
  if (rawAuthMode !== "identity-platform" && rawAuthMode !== "local") {
    throw new Error(`AUTH_MODE must be identity-platform or local, got ${rawAuthMode}`);
  }
  if (rawAuthMode === "local" && isProductionLike(env)) {
    throw new Error(
      "AUTH_MODE=local is forbidden in production and on Cloud Run (FR-013, NFR-SEC-01)",
    );
  }
  const base = {
    port: parsePort(env.PORT),
    sourceLimit: parseSourceLimit(env),
    notebookLimit: MAX_NOTEBOOKS_PER_USER,
    checkRevocation: env.IDENTITY_CHECK_REVOCATION !== "false",
    mediaTokenKey: deriveHmacKey(env.MEDIA_TOKEN_SECRET),
    driveOAuthStateSecret: deriveHmacKey(env.DRIVE_OAUTH_STATE_SECRET),
    ...parseGuestConfig(env),
  };
  const corsOrigins = parseCorsOrigins(env);
  if (rawAuthMode === "local") {
    return {
      ...base,
      authMode: "local",
      projectId: "",
      signInMethod: { kind: "local" },
      corsOrigin: corsOrigins?.[0],
      corsOrigins,
    };
  }
  const { projectId, ...identityPlatform } = loadIdentityPlatform(env);
  return {
    ...base,
    authMode: "identity-platform",
    projectId,
    identityPlatform,
    signInMethod: signInMethodFor(identityPlatform),
    corsOrigin: corsOrigins?.[0],
    corsOrigins,
  };
}
