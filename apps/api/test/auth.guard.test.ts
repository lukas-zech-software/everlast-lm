import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuthConfigResponseSchema, ErrorEnvelopeSchema } from "@everlast-lm/contracts";
import { LocalIdentityIssuer } from "../src/auth/local-identity.ts";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/** specs/016 T045 — global authentication (FR-003, FR-009, FR-013, FR-026, D22, NFR-SEC-02). */

let api: TestApi;

beforeAll(async () => {
  api = await startTestApi({ testRoutes: true });
});

afterAll(async () => {
  await api.close();
});

const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

async function expect401(res: Response): Promise<void> {
  expect(res.status).toBe(401);
  expect(ErrorEnvelopeSchema.parse(await res.json()).error.code).toBe("Unauthenticated");
}

describe("FR-003: public routes need no token", () => {
  it("serves /healthz, /readyz and /auth/config without a token", async () => {
    expect((await api.fetch("/healthz")).status).toBe(200);
    expect((await api.fetch("/readyz")).status).toBe(200);
    const config = await api.fetch("/auth/config");
    expect(config.status).toBe(200);
    expect(AuthConfigResponseSchema.parse(await config.json())).toEqual({
      method: { kind: "local" },
    });
  });

  it("issues a local token that the protected API accepts (FR-013)", async () => {
    const login = await api.fetch("/auth/local/login", {
      method: "POST",
      json: { email: "  Dev@Example.Test " },
    });
    expect(login.status).toBe(200);
    const { id_token, expires_in } = await readJson<{ id_token: string; expires_in: number }>(
      login,
    );
    expect(expires_in).toBe(3600);
    expect((await api.fetch("/__test/whoami", bearer(id_token))).status).toBe(200);
    const bad = await api.fetch("/auth/local/login", { method: "POST", json: { email: "nope" } });
    expect(bad.status).toBe(422);
  });
});

describe("FR-009: protected routes reject unverifiable tokens with 401", () => {
  it("rejects missing, malformed, forged and foreign-issuer tokens", async () => {
    await expect401(await api.fetch("/__test/whoami"));
    await expect401(await api.fetch("/__test/whoami", bearer("not.a.jwt")));
    await expect401(await api.fetch("/__test/whoami", { headers: { authorization: "Basic x" } }));
    const forged = api.token("mallory").split(".");
    forged[1] = Buffer.from(JSON.stringify({ sub: "local:alice" })).toString("base64url");
    await expect401(await api.fetch("/__test/whoami", bearer(forged.join("."))));
    const foreignIssuer = new LocalIdentityIssuer({ NODE_ENV: "test" });
    await expect401(await api.fetch("/__test/whoami", bearer(foreignIssuer.issue("local:alice"))));
  });

  it("maps identity to (issuer, subject), never to email (D22)", async () => {
    const issue = (subject: string, email: string) => api.app.token(subject, { email });
    const whoami = async (token: string) =>
      (await readJson<{ user_id: string }>(await api.fetch("/__test/whoami", bearer(token))))
        .user_id;

    const a = await whoami(issue("local:subject-a", "shared@example.test"));
    const b = await whoami(issue("local:subject-b", "shared@example.test"));
    expect(a).not.toBe(b);
    expect(await whoami(issue("local:subject-a", "changed@example.test"))).toBe(a);
  });
});

describe("FR-013: local login exists only in local mode", () => {
  it("answers 404 in identity-platform mode", async () => {
    const idp = await startTestApi({
      env: {
        AUTH_MODE: "identity-platform",
        GOOGLE_CLOUD_PROJECT: "everlast-test",
        IDENTITY_PLATFORM_API_KEY: "public-key",
        IDENTITY_CHECK_REVOCATION: "false",
      },
    });
    try {
      const res = await idp.fetch("/auth/local/login", {
        method: "POST",
        json: { email: "a@b.test" },
      });
      expect(res.status).toBe(404);
      expect(ErrorEnvelopeSchema.parse(await res.json()).error.code).toBe("NotFound");
      const config = await readJson<{ method: { kind: string } }>(await idp.fetch("/auth/config"));
      expect(config.method.kind).toBe("oidc");
    } finally {
      await idp.close();
    }
  });
});
