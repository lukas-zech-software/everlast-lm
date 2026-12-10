import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request Content-Security-Policy (FR-022, NFR-SEC-01): a fresh nonce for scripts and styles, the backend origin
 * and the Identity Platform hosts for connections, no inline code. The nonce reaches the app as `x-nonce`.
 */

const IDENTITY_HOSTS = "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";

function originOf(url: string | undefined): string {
  if (url === undefined) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

export function contentSecurityPolicy(nonce: string, env: NodeJS.ProcessEnv): string {
  const authFrames = ["https://*.firebaseapp.com", originOf(env.AUTH_DOMAIN_URL)].filter(Boolean);
  const devEval = env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${originOf(env.API_BASE_URL)} ${IDENTITY_HOSTS}`.replace(/\s+/g, " "),
    `frame-src 'self' ${authFrames.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, process.env);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|favicon.ico|healthz).*)" }],
};
