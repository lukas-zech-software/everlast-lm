import { describe, expect, it, vi } from "vitest";
import { createGoogleDriveOAuthFromEnv } from "../src/cloud/google-drive-oauth.ts";

/**
 * [019-multimodal-analytics] T013 (FR-SI-01, D11, NFR-SEC-01/02): the production Google consent, token and Secret
 * Manager adapter behind `DRIVE_OAUTH_CLIENT`; ported from v4.0-legacy `GoogleDelegationBroker`.
 */

const ENV = {
  GOOGLE_OAUTH_CLIENT_ID: "client.apps.example.test",
  DELEGATED_OAUTH_CLIENT_SECRET: "client-secret",
  PUBLIC_BASE_URL: "https://api.example.test",
  GCP_PROJECT_ID: "demo-project",
};
const PICKER_ENV = { GOOGLE_PICKER_API_KEY: "picker-key", GOOGLE_PICKER_APP_ID: "123" };

const idToken = `h.${Buffer.from(JSON.stringify({ email: "owner@example.test" })).toString("base64url")}.s`;

function deps(tokenResponse: unknown, status = 200) {
  const fetchFn = vi.fn((_url: string, _init: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(tokenResponse), { status })),
  );
  const request = vi.fn((_input: { url: string; method: string; data?: unknown }) =>
    Promise.resolve({
      data: { name: "projects/demo-project/secrets/delegated-google-x/versions/1" },
    }),
  );
  return { fetchFn, request };
}

const form = (init: RequestInit | undefined) => init?.body as URLSearchParams;

describe("Google Drive delegation adapter", () => {
  it("is unconfigured without client, secret, public URL and project", () => {
    for (const missing of Object.keys(ENV)) {
      expect(createGoogleDriveOAuthFromEnv({ ...ENV, [missing]: undefined })).toBeNull();
    }
  });

  it("asks for offline consent with PKCE and the API's callback as redirect URI", () => {
    const url = new URL(
      createGoogleDriveOAuthFromEnv(ENV)!.authorizationUrl("state-1", "challenge-1"),
    );
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: ENV.GOOGLE_OAUTH_CLIENT_ID,
      redirect_uri: "https://api.example.test/api/connections/google-drive/callback",
      access_type: "offline",
      state: "state-1",
      code_challenge: "challenge-1",
      code_challenge_method: "S256",
    });
    expect(url.searchParams.get("scope")).toContain("auth/drive.readonly");
    // D11: the server delegation is read-only; the Picker token is obtained by the browser itself.
    expect(url.searchParams.get("scope")).not.toContain("auth/drive.file");
  });

  it("stores the refresh token in an EU secret and returns only the reference", async () => {
    const d = deps({ refresh_token: "refresh-1", scope: "a b", id_token: idToken });
    const stored = await createGoogleDriveOAuthFromEnv(ENV, d)!.exchangeAndStore(
      "01890000-0000-7000-8000-000000000001",
      "code-1",
      "verifier-1",
    );
    expect(stored).toEqual({
      secretRef: "projects/demo-project/secrets/delegated-google-x/versions/1",
      scopes: ["a", "b"],
      accountLabel: "owner@example.test",
    });
    expect(form(d.fetchFn.mock.calls[0]?.[1]).get("code_verifier")).toBe("verifier-1");
    expect(d.request.mock.calls[0]?.[0].data).toMatchObject({
      replication: { userManaged: { replicas: [{ location: "europe-west4" }] } },
    });
    expect(JSON.stringify(stored)).not.toContain("refresh-1");
  });

  it("fails without a refresh token", async () => {
    const client = createGoogleDriveOAuthFromEnv(ENV, deps({ scope: "a" }))!;
    await expect(client.exchangeAndStore("user-1", "c", "v")).rejects.toThrow(/refresh token/);
  });

  it("offers the Picker only with its public identifiers and never mints browser tokens", () => {
    expect(createGoogleDriveOAuthFromEnv(ENV)!.pickerConfig).toBeNull();
    const client = createGoogleDriveOAuthFromEnv({ ...ENV, ...PICKER_ENV })!;
    expect(client.pickerConfig).toEqual({
      developerKey: "picker-key",
      appId: "123",
      clientId: ENV.GOOGLE_OAUTH_CLIENT_ID,
    });
    expect(client).not.toHaveProperty("mintPickerAccessToken");
  });
});
