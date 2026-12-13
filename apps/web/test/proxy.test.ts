// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "../src/proxy.ts";

/** specs/016 T037 — per-request nonce CSP (FR-022, NFR-SEC-01). */

afterEach(() => {
  vi.unstubAllEnvs();
});

function run(path = "/") {
  const res = proxy(new NextRequest(new URL(path, "http://localhost:3000")));
  const csp = res.headers.get("content-security-policy") ?? "";
  const nonce = /'nonce-([^']+)'/.exec(csp)?.[1] ?? "";
  return { res, csp, nonce };
}

describe("FR-022: Content-Security-Policy", () => {
  it("uses a fresh base64 nonce per response", () => {
    vi.stubEnv("API_BASE_URL", "http://127.0.0.1:8080");
    const a = run();
    const b = run();
    expect(a.nonce).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(a.nonce).not.toBe(b.nonce);
  });

  it("allows only nonce scripts and styles, the backend origin and no inline code", () => {
    vi.stubEnv("API_BASE_URL", "https://api.example.test/base");
    const { csp, nonce } = run();
    expect(csp).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(csp).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/api\.example\.test(?!\/base)/);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/storage\.googleapis\.com/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-inline'");
  });

  it("lets audio and video load from the backend origin (FR-SI-01)", () => {
    vi.stubEnv("API_BASE_URL", "https://api.example.test/base");
    expect(run().csp).toContain("media-src 'self' https://api.example.test;");
  });

  it("lets the Google Picker open its dialog frame (FR-SI-01)", () => {
    expect(run().csp).toMatch(/frame-src [^;]*https:\/\/docs\.google\.com/);
  });

  it("lets the Picker's Google Identity Services token client connect and frame (FR-SI-01, D11)", () => {
    const { csp } = run();
    expect(csp).toMatch(/frame-src [^;]*https:\/\/accounts\.google\.com\/gsi\//);
    expect(csp).toMatch(/connect-src [^;]*https:\/\/accounts\.google\.com\/gsi\//);
  });

  it("passes the nonce to the app on the request (x-nonce)", () => {
    vi.stubEnv("API_BASE_URL", "http://127.0.0.1:8080");
    const { res, nonce } = run();
    expect(res.headers.get("x-middleware-request-x-nonce")).toBe(nonce);
  });
});
