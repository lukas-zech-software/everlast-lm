import { describe, expect, it } from "vitest";
import { loadApiConfig } from "../src/config/api-config.ts";

/**
 * specs/016 T028 — configuration part of API-13 (ported from v4.0-legacy apps/api/test/workspace.test.ts) plus the
 * 4.5.1 startup checks (FR-WM-07, FR-013, FR-005, FR-PL-01, D6, D22). Invalid configuration stops startup.
 */

const IDP = {
  AUTH_MODE: "identity-platform",
  GOOGLE_CLOUD_PROJECT: "everlast-dev",
  IDENTITY_PLATFORM_API_KEY: "public-web-key",
};

describe("API-13 (config): source limit per notebook", () => {
  it("accepts 50 and 300, defaults to 50 and reads the legacy alias", () => {
    expect(loadApiConfig({ AUTH_MODE: "local" }).sourceLimit).toBe(50);
    expect(loadApiConfig({ AUTH_MODE: "local", MAX_SOURCES_PER_NOTEBOOK: "300" }).sourceLimit).toBe(
      300,
    );
    expect(
      loadApiConfig({ AUTH_MODE: "local", QUOTA_MAX_SOURCES_PER_NOTEBOOK: "120" }).sourceLimit,
    ).toBe(120);
  });

  it("stops startup for 49, 301, 50.5 and abc", () => {
    for (const bad of ["49", "301", "50.5", "abc"]) {
      expect(() => loadApiConfig({ AUTH_MODE: "local", MAX_SOURCES_PER_NOTEBOOK: bad })).toThrow();
    }
  });

  it("reports the fixed notebook limit of 100 (FR-WM-07)", () => {
    expect(loadApiConfig({ AUTH_MODE: "local" }).notebookLimit).toBe(100);
  });
});

describe("FR-013: local authentication never runs in production", () => {
  it("defaults to identity-platform and rejects unknown modes", () => {
    expect(() => loadApiConfig({})).toThrow(/GOOGLE_CLOUD_PROJECT/);
    expect(() => loadApiConfig({ AUTH_MODE: "none" })).toThrow(/AUTH_MODE/);
  });

  it("refuses AUTH_MODE=local with NODE_ENV=production or on Cloud Run (K_SERVICE)", () => {
    expect(() =>
      loadApiConfig({
        AUTH_MODE: "local",
        NODE_ENV: "production",
        CORS_ORIGIN: "https://app.test",
      }),
    ).toThrow(/production/);
    expect(() =>
      loadApiConfig({ AUTH_MODE: "local", K_SERVICE: "api", CORS_ORIGIN: "https://app.test" }),
    ).toThrow(/production/);
  });

  it("identity-platform requires a project ID and the public web API key", () => {
    expect(() =>
      loadApiConfig({ AUTH_MODE: "identity-platform", IDENTITY_PLATFORM_API_KEY: "k" }),
    ).toThrow(/GOOGLE_CLOUD_PROJECT/);
    expect(() =>
      loadApiConfig({ AUTH_MODE: "identity-platform", GOOGLE_CLOUD_PROJECT: "p" }),
    ).toThrow(/IDENTITY_PLATFORM_API_KEY/);
    const config = loadApiConfig(IDP);
    expect(config.projectId).toBe("everlast-dev");
    expect(config.checkRevocation).toBe(true);
    expect(loadApiConfig({ ...IDP, IDENTITY_CHECK_REVOCATION: "false" }).checkRevocation).toBe(
      false,
    );
  });
});

describe("FR-005: CORS origin", () => {
  it("is optional in development and must be an absolute origin", () => {
    expect(loadApiConfig({ AUTH_MODE: "local" }).corsOrigin).toBeUndefined();
    expect(
      loadApiConfig({ AUTH_MODE: "local", CORS_ORIGIN: "http://localhost:3000" }).corsOrigin,
    ).toBe("http://localhost:3000");
    for (const bad of ["localhost:3000", "/app", "*", "https://app.test/path"]) {
      expect(() => loadApiConfig({ AUTH_MODE: "local", CORS_ORIGIN: bad })).toThrow(/CORS_ORIGIN/);
    }
  });

  it("is required in production", () => {
    expect(() => loadApiConfig({ ...IDP, NODE_ENV: "production" })).toThrow(/CORS_ORIGIN/);
    expect(() => loadApiConfig({ ...IDP, K_SERVICE: "api" })).toThrow(/CORS_ORIGIN/);
    expect(
      loadApiConfig({ ...IDP, K_SERVICE: "api", CORS_ORIGIN: "https://app.test" }).corsOrigin,
    ).toBe("https://app.test");
  });

  it("parses comma-separated origins with trimming, deduplication and strict validation", () => {
    const config = loadApiConfig({
      ...IDP,
      K_SERVICE: "api",
      CORS_ORIGIN: " https://app.test/ , https://custom.test , https://app.test ",
    });
    expect(config.corsOrigin).toBe("https://app.test");
    expect(config.corsOrigins).toEqual(["https://app.test", "https://custom.test"]);
    for (const bad of [
      "https://app.test,",
      ",https://app.test",
      "https://app.test,,https://custom.test",
      "https://app.test,*",
      "https://app.test,https://custom.test/path",
      "https://app.test,ftp://custom.test",
    ]) {
      expect(() => loadApiConfig({ AUTH_MODE: "local", CORS_ORIGIN: bad })).toThrow(/CORS_ORIGIN/);
    }
  });
});

describe("FR-WM-04 / D6: sign-in method from the provider ID", () => {
  it("local mode signs in locally", () => {
    expect(loadApiConfig({ AUTH_MODE: "local" }).signInMethod).toEqual({ kind: "local" });
  });

  it("defaults to the oidc.corporate provider with the default auth domain", () => {
    expect(loadApiConfig(IDP).signInMethod).toEqual({
      kind: "oidc",
      provider_id: "oidc.corporate",
      firebase: { api_key: "public-web-key", auth_domain: "everlast-dev.firebaseapp.com" },
    });
  });

  it("maps password, saml.* and any other provider ID; passes domain and tenant", () => {
    expect(
      loadApiConfig({ ...IDP, IDENTITY_PLATFORM_PROVIDER_ID: "password" }).signInMethod.kind,
    ).toBe("password");
    expect(
      loadApiConfig({
        ...IDP,
        IDENTITY_PLATFORM_PROVIDER_ID: "saml.okta",
        IDENTITY_PLATFORM_AUTH_DOMAIN: "login.example.test",
        IDENTITY_PLATFORM_TENANT_ID: "tenant-1",
      }).signInMethod,
    ).toEqual({
      kind: "saml",
      provider_id: "saml.okta",
      firebase: {
        api_key: "public-web-key",
        auth_domain: "login.example.test",
        tenant_id: "tenant-1",
      },
    });
    expect(
      loadApiConfig({ ...IDP, IDENTITY_PLATFORM_PROVIDER_ID: "microsoft.com" }).signInMethod,
    ).toMatchObject({ kind: "oidc", provider_id: "microsoft.com" });
  });
});

describe("FR-PL-01: port", () => {
  it("defaults to 8080 and rejects a non-integer port", () => {
    expect(loadApiConfig({ AUTH_MODE: "local" }).port).toBe(8080);
    expect(loadApiConfig({ AUTH_MODE: "local", PORT: "9000" }).port).toBe(9000);
    expect(() => loadApiConfig({ AUTH_MODE: "local", PORT: "x" })).toThrow(/PORT/);
  });
});
