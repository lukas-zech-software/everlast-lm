import { describe, expect, it } from "vitest";
import {
  capText,
  describeError,
  FULL_CONTENT_LIMIT,
  maskCredentials,
  maskCredentialText,
  parseContentMode,
  TELEMETRY_CONTENT_MODE,
} from "../src/content-mode.ts";

/**
 * [021-observability-telemetry] T086 — the development content mode (DEV-10, D29; FR-037, FR-038, FR-039). Runs in the
 * `unit` project, so the module constant must be `redacted` here; `*.full.test.ts` files cover mode `full`.
 */

describe("parseContentMode (FR-037)", () => {
  it.each([undefined, "", "  ", "redacted", "true", "yes", "on", "fulll"])(
    "%j means redacted",
    (value) => {
      expect(parseContentMode(value)).toBe("redacted");
    },
  );

  it.each(["full", "FULL", " Full "])("%j means full", (value) => {
    expect(parseContentMode(value)).toBe("full");
  });

  it("is redacted in the default test projects", () => {
    expect(TELEMETRY_CONTENT_MODE).toBe("redacted");
  });
});

// Exercise the bare Google API key pattern with synthetic data only (FR-038).
const syntheticGoogleKey = `AIza${"X".repeat(35)}`;

describe("credential masking (FR-038)", () => {
  it("masks bearer tokens, OAuth parameters, secrets, keys and signed-URL signatures in text", () => {
    const text = [
      "Authorization: Bearer ya29.a0AfH6SMB-secret_value",
      "retrying with Bearer bare-bearer-secret",
      "https://api.example/oauth/callback?code=4/0AX4XfWh-secretcode&state=s-1",
      "?access_token=ya29.tok&refresh_token=1//0gREFRESH&id_token=eyJhbGci.idtok&client_secret=GOCSPX-abc&key=AIzaSyKEY",
      "https://storage.googleapis.com/b/o?X-Goog-Algorithm=GOOG4&X-Goog-Credential=sa%40p&X-Goog-Signature=deadbeef",
      '{"client_secret":"GOCSPX-json","refresh_token":"1//json","password":"hunter2"}',
    ].join("\n");
    const masked = maskCredentialText(text);
    for (const secret of [
      "ya29.a0AfH6SMB-secret_value",
      "bare-bearer-secret",
      "4/0AX4XfWh-secretcode",
      "ya29.tok",
      "1//0gREFRESH",
      "eyJhbGci.idtok",
      "GOCSPX-abc",
      "AIzaSyKEY",
      "sa%40p",
      "deadbeef",
      "GOCSPX-json",
      "1//json",
      "hunter2",
    ]) {
      expect(masked).not.toContain(secret);
    }
    expect(masked).toContain("Bearer [masked]");
    expect(masked).toContain("state=s-1");
    expect(masked).toContain("X-Goog-Algorithm=GOOG4");
  });

  it("masks the same keys in JSON text as in objects, form bodies, credential headers and bare tokens", () => {
    // Security review of 565651a: the text masker must not be narrower than the key masker.
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl";
    const text = [
      '{"cookie":"sid=cookie-json","x-goog-api-key":"api-key-json","accessToken":"camel-json","Authorization":"Basic b2s6b2s="}',
      "grant_type=authorization_code&code=form-code-start&redirect_uri=https%3A%2F%2Fx",
      "code=start-of-text-code&state=keep-state",
      "grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=assertion-value",
      "client_assertion=client-assertion-value&client_id=keep-client",
      "Cookie: sid=cookie-header; theme=dark",
      "set-cookie: session=set-cookie-header; Path=/",
      "x-goog-api-key: header-api-key",
      `upstream said: token ${jwt} expired`,
      "refresh failed for ya29.a0bare-access-token and 1//0gbare-refresh-token",
      `key ${syntheticGoogleKey} leaked`,
    ].join("\n");
    const masked = maskCredentialText(text);
    for (const secret of [
      "cookie-json",
      "api-key-json",
      "camel-json",
      "b2s6b2s=",
      "form-code-start",
      "start-of-text-code",
      "assertion-value",
      "client-assertion-value",
      "cookie-header",
      "set-cookie-header",
      "header-api-key",
      jwt,
      "c2lnbmF0dXJl",
      "a0bare-access-token",
      "0gbare-refresh-token",
      syntheticGoogleKey,
    ]) {
      expect(masked).not.toContain(secret);
    }
    for (const kept of [
      "state=keep-state",
      "client_id=keep-client",
      "grant_type=authorization_code",
    ]) {
      expect(masked).toContain(kept);
    }
  });

  it("masks whole credential header values, any credential-named header and quoted credential members", () => {
    // Security review of db10a9a: non-Bearer schemes and custom credential headers.
    const text = [
      'Authorization: Digest username="u", response="digest-secret"',
      "Proxy-Authorization: Negotiate negotiate-secret more-negotiate",
      "X-Auth-Token: header-token-secret",
      "x-refresh-token: refresh-line-secret",
      "{ headers: { 'x-auth-token': 'inline-token-secret', authorization: 'Token tok-inline-secret' } }",
      "{ clientSecret: `template-secret`, note: 'kept note' }",
      "Error: visible failure detail",
      "content-type: application/json",
    ].join("\n");
    const masked = maskCredentialText(text);
    for (const secret of [
      "digest-secret",
      "negotiate-secret",
      "more-negotiate",
      "header-token-secret",
      "refresh-line-secret",
      "inline-token-secret",
      "tok-inline-secret",
      "template-secret",
    ]) {
      expect(masked).not.toContain(secret);
    }
    for (const kept of [
      "Error: visible failure detail",
      "content-type: application/json",
      "kept note",
    ]) {
      expect(masked).toContain(kept);
    }
  });

  it("bounds its work and output: masks before the cap, scans at most a margin past it (ReDoS review)", () => {
    // Security review of 4c816c2: header-line indentation crossed lines (quadratic on blank lines), and the
    // regex scan ran over the whole input before the 16 KiB cap.
    const started = performance.now();
    const blankLines = maskCredentialText(`a${"\n".repeat(200_000)}`);
    const unterminated = maskCredentialText(`${"k: '".repeat(3)}${"x".repeat(1_000_000)}`);
    maskCredentialText("token: '".repeat(200_000));
    maskCredentialText("a-".repeat(500_000));
    maskCredentialText("x-auth-token:\n ".repeat(100_000));
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(blankLines.length).toBeLessThanOrEqual(FULL_CONTENT_LIMIT + 64);
    expect(unterminated.length).toBeLessThanOrEqual(FULL_CONTENT_LIMIT + 64);
    expect(unterminated).toContain("[truncated ");
    const straddling = maskCredentialText(
      `${"a".repeat(FULL_CONTENT_LIMIT - 10)} Bearer ${"s".repeat(100)}`,
    );
    expect(straddling).not.toContain("s".repeat(10));
    expect(maskCredentialText("short text")).toBe("short text");
  });

  it("masks unterminated, mixed-quote, unquoted, next-line and PEM credentials (review of 76ca4bb)", () => {
    const straddlingJson = maskCredentialText(
      `${"a".repeat(FULL_CONTENT_LIMIT - 200)} {"password":"${"p".repeat(FULL_CONTENT_LIMIT + 10_000)}`,
    );
    expect(straddlingJson).not.toContain("p".repeat(10));
    const straddlingMember = maskCredentialText(
      `${"a".repeat(FULL_CONTENT_LIMIT - 200)} { token: '${"q".repeat(FULL_CONTENT_LIMIT + 10_000)}`,
    );
    expect(straddlingMember).not.toContain("q".repeat(10));
    const text = [
      `{ password: "it's-a-secret", note: 'kept-note' }`,
      `{ secret: 'say "hi" secret-two' }`,
      "{ password: hunter3-unquoted, user: kept-user }",
      "X-Auth-Token:\n  next-line-token",
      "authorization:\n\tDigest next-line-digest",
      "cookie:\n  sid=next-line-cookie",
      "Error:\nX-Auth-Token: after-error-token",
      "content-type:\n  application/json",
      "-----BEGIN PRIVATE KEY-----\nMIIEsecretpem\n-----END PRIVATE KEY-----",
    ].join("\n");
    const masked = maskCredentialText(text);
    for (const secret of [
      "it's-a-secret",
      "secret-two",
      "hunter3-unquoted",
      "next-line-token",
      "next-line-digest",
      "next-line-cookie",
      "after-error-token",
      "MIIEsecretpem",
    ]) {
      expect(masked).not.toContain(secret);
    }
    for (const kept of ["kept-note", "kept-user", "application/json", "Error:"]) {
      expect(masked).toContain(kept);
    }
  });

  it("masks the credential after an auth scheme in unquoted named values (review of e15d16e)", () => {
    const masked = maskCredentialText(
      [
        "request x-auth-token: Bearer mid-line-bearer now",
        "Authorization=Bearer eq-bearer-secret",
        "config apiKey: Token token-scheme-secret, next",
        "proxy x-refresh-token=Digest username=u, response=digest-eq-secret",
      ].join("\n"),
    );
    for (const secret of [
      "mid-line-bearer",
      "eq-bearer-secret",
      "token-scheme-secret",
      "digest-eq-secret",
    ]) {
      expect(masked).not.toContain(secret);
    }
  });

  it("masks the rest of a named value whose first token was already masked (review of d107be0)", () => {
    const masked = maskCredentialText(
      [
        "X-Auth-Token: ya29.first-token extra-secret-part",
        '{"password":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig trailing-secret"}',
        `authorization: ${syntheticGoogleKey} more-key-secret`,
        '{"token":"[masked]","note":"kept-after-mask"}',
      ].join("\n"),
    );
    for (const secret of ["extra-secret-part", "trailing-secret", "more-key-secret"]) {
      expect(masked).not.toContain(secret);
    }
    expect(masked).toContain('"token":"[masked]"');
    expect(masked).toContain("kept-after-mask");
  });

  it("masks credential-named keys at any depth and keeps everything else", () => {
    const masked = maskCredentials({
      headers: { Authorization: "Bearer abc", Cookie: "sid=1", "x-goog-api-key": "AIza" },
      password: "p",
      refreshToken: "r",
      client_secret: "s",
      nested: [{ accessToken: "a", note: "plain text stays" }],
      "gen_ai.usage.input_tokens": 12,
      max_output_tokens: 8192,
      "everlast.token.kind": "input",
    }) as Record<string, unknown>;
    expect(masked).toEqual({
      headers: { Authorization: "[masked]", Cookie: "[masked]", "x-goog-api-key": "[masked]" },
      password: "[masked]",
      refreshToken: "[masked]",
      client_secret: "[masked]",
      nested: [{ accessToken: "[masked]", note: "plain text stays" }],
      "gen_ai.usage.input_tokens": 12,
      max_output_tokens: 8192,
      "everlast.token.kind": "input",
    });
  });

  it("survives cycles", () => {
    const value: Record<string, unknown> = { name: "loop" };
    value.self = value;
    expect(() => JSON.stringify(maskCredentials(value))).not.toThrow();
  });

  it("masks guest session tokens, /invite/<code> URLs, and activation_code/invite_code keys (FR-GA-01, SC-002)", () => {
    const guestToken = `everlast_gst_v1.${"p".repeat(20)}.${"s".repeat(43)}`;
    const inviteCode = `c${"z".repeat(28)}`;
    const text = `Visited /invite/${inviteCode} with ${guestToken} and activation_code=${inviteCode}`;
    const masked = maskCredentialText(text);
    expect(masked).not.toContain(guestToken);
    expect(masked).not.toContain(inviteCode);
    const obj = maskCredentials({
      activation_code: inviteCode,
      invite_code: inviteCode,
      guest_token: guestToken,
      ok: "kept",
    }) as Record<string, unknown>;
    expect(obj.activation_code).toBe("[masked]");
    expect(obj.invite_code).toBe("[masked]");
    expect(obj.guest_token).toBe("[masked]");
    expect(obj.ok).toBe("kept");
  });
});

describe("capText (FR-039)", () => {
  it("keeps short text and cuts long text at the limit with a truncation note", () => {
    expect(capText("short")).toBe("short");
    const long = "x".repeat(FULL_CONTENT_LIMIT * 2);
    const capped = capText(long);
    expect(capped.length).toBeLessThanOrEqual(FULL_CONTENT_LIMIT + 64);
    expect(capped).toContain(`[truncated ${FULL_CONTENT_LIMIT} characters]`);
  });
});

describe("describeError (FR-036, FR-038)", () => {
  it("returns name, message, code, status, the full stack and the cause chain with masked properties", () => {
    const root = new Error("root cause: quota for Project Bluebird");
    const middle = new Error("middle layer", { cause: root });
    const err = Object.assign(
      new TypeError("top message about Project Bluebird", { cause: middle }),
      {
        code: "E_TOP",
        status: 503,
        config: {
          headers: { Authorization: "Bearer secret-token-1" },
          url: "https://x?code=abc123",
        },
        response: { data: { error: { message: "Quota exceeded" } } },
      },
    );
    const detail = describeError(err);
    expect(detail).toMatchObject({
      error_name: "TypeError",
      error_message: "top message about Project Bluebird",
      error_code: "E_TOP",
      upstream_status: 503,
    });
    expect(detail.stack).toMatch(/^TypeError: top message about Project Bluebird\n {4}at /);
    expect(detail.causes).toEqual([
      expect.objectContaining({ name: "Error", message: "middle layer" }),
      expect.objectContaining({ name: "Error", message: "root cause: quota for Project Bluebird" }),
    ]);
    expect(detail.details).toMatchObject({
      config: { headers: { Authorization: "[masked]" } },
      response: { data: { error: { message: "Quota exceeded" } } },
    });
    const json = JSON.stringify(detail);
    expect(json).not.toContain("secret-token-1");
    expect(json).not.toContain("abc123");
  });

  it("stops the cause chain after 5 levels and survives a cyclic cause", () => {
    let err: Error = new Error("level 0");
    for (let level = 1; level < 9; level++) err = new Error(`level ${level}`, { cause: err });
    expect(describeError(err).causes).toHaveLength(5);
    const cyclic = new Error("cyclic") as Error & { cause?: unknown };
    cyclic.cause = cyclic;
    expect(() => describeError(cyclic)).not.toThrow();
  });

  it("describes non-Error values", () => {
    expect(describeError("plain failure text")).toMatchObject({
      error_name: "NonError",
      error_message: "plain failure text",
    });
    expect(describeError({ reason: "x" })).toMatchObject({ error_name: "NonError" });
  });
});
