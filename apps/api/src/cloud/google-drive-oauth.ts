import { randomBytes } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import type { DriveOAuthClient } from "./tokens.ts";

/**
 * Production `DriveOAuthClient` (FR-SI-01, D11, NFR-SEC-01/02; [019-multimodal-analytics] T013; ported from
 * v4.0-legacy `GoogleDelegationBroker`): user consent with PKCE, the refresh token kept only in Secret Manager
 * (`europe-west4`), and a `drive.file` access token for the browser Picker.
 */

const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";
const CONSENT_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  DRIVE_FILE,
  "openid",
  "email",
].join(" ");
const CALLBACK_PATH = "/api/connections/google-drive/callback";
const SECRET_MANAGER = "https://secretmanager.googleapis.com/v1";

export interface GoogleDriveOAuthDeps {
  fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  /** Authorized Google API call with the service identity. */
  request: (input: { url: string; method: string; data?: unknown }) => Promise<{ data: unknown }>;
}

interface OAuthSettings {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  projectId: string;
}

interface TokenResponse {
  refresh_token?: string;
  access_token?: string;
  scope?: string;
  id_token?: string;
}

function defaultDeps(): GoogleDriveOAuthDeps {
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  return {
    fetchFn: (url, init) => fetch(url, init),
    request: async ({ url, method, data }) => {
      const client = await auth.getClient();
      return client.request({
        url,
        method,
        ...(data === undefined ? {} : { data }),
      });
    },
  };
}

function emailOf(idToken: string | undefined): string | null {
  if (!idToken) return null;
  const payload = Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8");
  return (JSON.parse(payload) as { email?: string }).email ?? null;
}

async function tokenRequest(
  settings: OAuthSettings,
  deps: GoogleDriveOAuthDeps,
  grant: Record<string, string>,
): Promise<TokenResponse> {
  const res = await deps.fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...grant,
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error("Google token request failed");
  return (await res.json()) as TokenResponse;
}

async function storeRefreshToken(
  settings: OAuthSettings,
  deps: GoogleDriveOAuthDeps,
  userId: string,
  refreshToken: string,
): Promise<string> {
  const secrets = `${SECRET_MANAGER}/projects/${settings.projectId}/secrets`;
  const secretId = `delegated-google-${userId.slice(0, 8)}-${randomBytes(6).toString("hex")}`;
  await deps.request({
    url: `${secrets}?secretId=${secretId}`,
    method: "POST",
    data: {
      replication: { userManaged: { replicas: [{ location: "europe-west4" }] } },
      labels: { purpose: "delegated-drive" },
    },
  });
  const version = await deps.request({
    url: `${secrets}/${secretId}:addVersion`,
    method: "POST",
    data: { payload: { data: Buffer.from(refreshToken, "utf8").toString("base64") } },
  });
  return (version.data as { name: string }).name;
}

function settingsFromEnv(env: NodeJS.ProcessEnv): OAuthSettings | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = env.DELEGATED_OAUTH_CLIENT_SECRET;
  const publicBaseUrl = env.PUBLIC_BASE_URL;
  const projectId =
    env.DELEGATED_SECRET_PROJECT_ID ?? env.GCP_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT;
  if (!clientId || !clientSecret || !publicBaseUrl || !projectId) return null;
  return {
    clientId,
    clientSecret,
    projectId,
    redirectUri: new URL(CALLBACK_PATH, publicBaseUrl).toString(),
  };
}

/** `null` when delegated Drive access is not configured: the connection routes then answer `503`. */
export function createGoogleDriveOAuthFromEnv(
  env: NodeJS.ProcessEnv,
  deps: GoogleDriveOAuthDeps = defaultDeps(),
): DriveOAuthClient | null {
  const settings = settingsFromEnv(env);
  if (!settings) return null;
  const developerKey = env.GOOGLE_PICKER_API_KEY;
  const appId = env.GOOGLE_PICKER_APP_ID;
  return {
    pickerConfig:
      developerKey && appId ? { developerKey, appId, clientId: settings.clientId } : null,
    authorizationUrl(state, codeChallenge) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.search = new URLSearchParams({
        client_id: settings.clientId,
        redirect_uri: settings.redirectUri,
        response_type: "code",
        scope: CONSENT_SCOPES,
        access_type: "offline",
        prompt: "consent",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
      }).toString();
      return url.toString();
    },
    async exchangeAndStore(userId, code, codeVerifier) {
      const token = await tokenRequest(settings, deps, {
        grant_type: "authorization_code",
        code,
        redirect_uri: settings.redirectUri,
        code_verifier: codeVerifier,
      });
      if (!token.refresh_token) throw new Error("Google granted no refresh token");
      return {
        secretRef: await storeRefreshToken(settings, deps, userId, token.refresh_token),
        scopes: (token.scope ?? "").split(" ").filter(Boolean),
        accountLabel: emailOf(token.id_token),
      };
    },
    async mintPickerAccessToken(_userId, secretRef) {
      const secret = await deps.request({
        url: `${SECRET_MANAGER}/${secretRef}:access`,
        method: "GET",
      });
      const encoded = (secret.data as { payload: { data: string } }).payload.data;
      const token = await tokenRequest(settings, deps, {
        grant_type: "refresh_token",
        refresh_token: Buffer.from(encoded, "base64").toString("utf8"),
        // The browser only ever gets per-file access.
        scope: DRIVE_FILE,
      });
      if (!token.access_token) throw new Error("Google granted no access token");
      return token.access_token;
    },
  };
}
