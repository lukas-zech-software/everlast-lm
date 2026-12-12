import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed, expiring, revision-bound capability token & HTTP byte-range helpers for authorized source media
 * playback (`GET /media/:capability`, FR-SI-01/04/05, NFR-SEC-02, FR-PL-01).
 */

const MEDIA_TOKEN_TTL_MS = 30 * 60 * 1000;

export interface MediaClaims {
  u: string;
  n: string;
  s: string;
  r: number;
  e: number;
}

export function issueMediaToken(
  key: Buffer,
  claims: Omit<MediaClaims, "e">,
  now = Date.now(),
): string {
  const payload = Buffer.from(
    JSON.stringify({ ...claims, e: now + MEDIA_TOKEN_TTL_MS }),
  ).toString("base64url");
  return `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
}

export function verifyMediaToken(key: Buffer, token: string): MediaClaims | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(createHmac("sha256", key).update(payload).digest("base64url"));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as MediaClaims;
    return typeof claims.u === "string" &&
      typeof claims.n === "string" &&
      typeof claims.s === "string" &&
      typeof claims.r === "number" &&
      typeof claims.e === "number" &&
      Date.now() <= claims.e
      ? claims
      : null;
  } catch {
    return null;
  }
}

export type ParsedByteRange =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "slice"; start: number; end: number };

export function parseByteRange(header: string | undefined, size: number): ParsedByteRange {
  const range = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!range || (!range[1] && !range[2])) {
    return { kind: "none" };
  }
  const rawStart = range[1];
  const rawEnd = range[2];
  let start = rawStart ? Number(rawStart) : Math.max(0, size - Number(rawEnd));
  let end = rawStart && rawEnd ? Math.min(Number(rawEnd), size - 1) : size - 1;
  if (!rawStart) end = size - 1;
  if (start > end || start >= size) {
    return { kind: "invalid" };
  }
  start = Math.max(0, start);
  return { kind: "slice", start, end };
}
