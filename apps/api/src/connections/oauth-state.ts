import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed OAuth state parameter helpers (D11, FR-SI-01 Subset B).
 */

export interface SignedStateClaims {
  userId: string;
  returnTo: string;
  nonceHash: string;
  returnOrigin?: string | undefined;
}

interface RawStatePayload {
  u: string;
  r: string;
  n: string;
  e: number;
  o?: string;
}

function signPayload(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createSignedState(
  key: Buffer,
  input: SignedStateClaims & { ttlMs: number; now?: number },
): string {
  const now = input.now ?? Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      u: input.userId,
      r: input.returnTo,
      n: input.nonceHash,
      e: now + input.ttlMs,
      ...(input.returnOrigin === undefined ? {} : { o: input.returnOrigin }),
    } satisfies RawStatePayload),
  ).toString("base64url");
  return `${payload}.${signPayload(key, payload)}`;
}

export function verifySignedState(
  key: Buffer,
  state: string,
  now = Date.now(),
): SignedStateClaims | null {
  const [payload, signature] = state.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(signPayload(key, payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as RawStatePayload;
    if (
      typeof parsed.u !== "string" ||
      typeof parsed.r !== "string" ||
      typeof parsed.n !== "string" ||
      typeof parsed.e !== "number" ||
      (parsed.o !== undefined && typeof parsed.o !== "string") ||
      now > parsed.e
    ) {
      return null;
    }
    return {
      userId: parsed.u,
      returnTo: parsed.r,
      nonceHash: parsed.n,
      ...(parsed.o === undefined ? {} : { returnOrigin: parsed.o }),
    };
  } catch {
    return null;
  }
}
