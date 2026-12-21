import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { GUEST_SESSION_TOKEN_PREFIX } from "@everlast-lm/contracts";

/**
 * Signed cross-origin guest session tokens & activation code hashing (FR-GA-01, FR-GA-02, D31).
 * Format: `everlast_gst_v1.<base64url(payload)>.<base64url(HMAC-SHA256)>`
 */

export function hashActivationCode(code: string): string {
  return createHash("sha256").update(code.trim(), "utf8").digest("hex");
}

interface GuestTokenPayload {
  v: 1;
  sid: string;
  uid: string;
  iat: number;
  exp: number;
}

export type VerifyGuestTokenResult =
  | {
      ok: true;
      sessionId: string;
      guestUserId: string;
      expiresAt: Date;
    }
  | {
      ok: false;
      reason: "invalid" | "expired";
    };

export class GuestTokenService {
  constructor(
    private readonly secretKey: Buffer,
    private readonly nowMs: () => number = () => Date.now(),
  ) {}

  isGuestToken(token: string): boolean {
    return token.startsWith(GUEST_SESSION_TOKEN_PREFIX);
  }

  sign(input: {
    sessionId: string;
    guestUserId: string;
    expiresAt: Date;
    issuedAt?: Date | undefined;
  }): string {
    const payload: GuestTokenPayload = {
      v: 1,
      sid: input.sessionId,
      uid: input.guestUserId,
      iat: Math.floor((input.issuedAt ? input.issuedAt.getTime() : this.nowMs()) / 1000),
      exp: Math.floor(input.expiresAt.getTime() / 1000),
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const signingInput = `${GUEST_SESSION_TOKEN_PREFIX}${encoded}`;
    const sig = createHmac("sha256", this.secretKey).update(signingInput).digest("base64url");
    return `${signingInput}.${sig}`;
  }

  verify(token: string, now?: Date): VerifyGuestTokenResult {
    if (!this.isGuestToken(token)) return { ok: false, reason: "invalid" };
    const rest = token.slice(GUEST_SESSION_TOKEN_PREFIX.length);
    const dotIdx = rest.indexOf(".");
    if (dotIdx <= 0 || dotIdx !== rest.lastIndexOf(".")) {
      return { ok: false, reason: "invalid" };
    }
    const encoded = rest.slice(0, dotIdx);
    const providedSig = rest.slice(dotIdx + 1);
    if (!providedSig) return { ok: false, reason: "invalid" };

    const signingInput = `${GUEST_SESSION_TOKEN_PREFIX}${encoded}`;
    const expectedSig = createHmac("sha256", this.secretKey)
      .update(signingInput)
      .digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, reason: "invalid" };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    } catch {
      return { ok: false, reason: "invalid" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, reason: "invalid" };
    }
    const p = parsed as Partial<GuestTokenPayload>;
    if (
      p.v !== 1 ||
      typeof p.sid !== "string" ||
      typeof p.uid !== "string" ||
      typeof p.exp !== "number" ||
      !Number.isFinite(p.exp)
    ) {
      return { ok: false, reason: "invalid" };
    }
    const expiresAtMs = p.exp * 1000;
    const nowMs = now ? now.getTime() : this.nowMs();
    if (expiresAtMs <= nowMs) {
      return { ok: false, reason: "expired" };
    }
    return {
      ok: true,
      sessionId: p.sid,
      guestUserId: p.uid,
      expiresAt: new Date(expiresAtMs),
    };
  }
}
