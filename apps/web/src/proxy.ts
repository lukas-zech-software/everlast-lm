import { NextResponse, type NextRequest } from "next/server";

/**
 * Per-request Content-Security-Policy (FR-022, NFR-SEC-01): a fresh nonce for scripts and styles, the backend origin
 * and the Identity Platform hosts for connections, no inline code. The nonce reaches the app as `x-nonce`.
 */

const IDENTITY_HOSTS =
  "https://storage.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";

/** Google Identity Services, which gives the Picker its browser token (FR-SI-01, D11). */
const GOOGLE_TOKEN_CLIENT = "https://accounts.google.com/gsi/";

function originOf(url: string | undefined): string {
  if (url === undefined) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/** The only environment the frontend reads (FR-021): the runtime backend URL and the Node environment. */
export interface CspEnv {
  readonly API_BASE_URL?: string | undefined;
  readonly NODE_ENV?: string | undefined;
}

export function contentSecurityPolicy(nonce: string, env: CspEnv): string {
  const devEval = env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' blob: data:",
    // FR-SI-01: audio/video players stream from the backend's capability URLs.
    `media-src 'self' ${originOf(env.API_BASE_URL)}`.trim(),
    "font-src 'self'",
    `connect-src 'self' ${originOf(env.API_BASE_URL)} ${IDENTITY_HOSTS} ${GOOGLE_TOKEN_CLIENT}`.replace(
      /\s+/g,
      " ",
    ),
    // FR-SI-01: the Google Picker dialog is an iframe of docs.google.com.
    `frame-src 'self' https://*.firebaseapp.com https://docs.google.com ${GOOGLE_TOKEN_CLIENT}`,
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${originOf(env.API_BASE_URL)} https://accounts.google.com`.replace(
      /\s+/g,
      " ",
    ),
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce, {
    API_BASE_URL: process.env.API_BASE_URL,
    NODE_ENV: process.env.NODE_ENV,
  });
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
