import { generateKeyPairSync, createSign, randomUUID, type KeyObject } from "node:crypto";
import { StaticKeys, TokenVerifier } from "./identity.ts";

/**
 * Development/test identity (FR-013, NFR-SEC-01, D22; ported unchanged in behaviour from v4.0, DEV-08). Local tokens
 * are RS256-signed by a per-process key and verified through the same `TokenVerifier` path as Identity Platform.
 */

/** Injection token of the local issuer; bound only when `AUTH_MODE=local`. */
export const LOCAL_IDENTITY_ISSUER = Symbol("LOCAL_IDENTITY_ISSUER");

export const LOCAL_ISSUER = "https://local.everlast.invalid";
export const LOCAL_AUDIENCE = "everlast-local";

export function assertLocalAuthAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === "production" || env.K_SERVICE) {
    throw new Error(
      "Local authentication is forbidden in production and on Cloud Run (NFR-SEC-01)",
    );
  }
}

/**
 * Development/test identity issuer. Uses a per-process RSA key so local tokens still pass the same
 * signature verification path; refuses to start in production or on Cloud Run.
 */
export class LocalIdentityIssuer {
  private readonly privateKey: KeyObject;
  private readonly kid = `local-${randomUUID()}`;
  readonly verifier: TokenVerifier;
  private readonly revokedBefore = new Map<string, number>();

  constructor(env: NodeJS.ProcessEnv = process.env) {
    assertLocalAuthAllowed(env);
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    this.privateKey = privateKey;
    this.verifier = new TokenVerifier({
      audience: LOCAL_AUDIENCE,
      issuer: LOCAL_ISSUER,
      keys: new StaticKeys({ [this.kid]: publicKey }),
      revocation: {
        isRevoked: (subject, authTime) =>
          Promise.resolve(authTime < (this.revokedBefore.get(subject) ?? 0)),
      },
    });
  }

  issue(
    subject: string,
    options: { email?: string; ttlSeconds?: number; authTime?: number } = {},
  ): string {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: "RS256", kid: this.kid, typ: "JWT" };
    const payload = {
      iss: LOCAL_ISSUER,
      aud: LOCAL_AUDIENCE,
      sub: subject,
      iat: now,
      auth_time: options.authTime ?? now,
      exp: now + (options.ttlSeconds ?? 3600),
      ...(options.email ? { email: options.email } : {}),
    };
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const signingInput = `${b64(header)}.${b64(payload)}`;
    const signer = createSign("RSA-SHA256");
    signer.update(signingInput);
    return `${signingInput}.${signer.sign(this.privateKey).toString("base64url")}`;
  }

  /** Revokes every token for `subject` issued at or before now. */
  revoke(subject: string): void {
    this.revokedBefore.set(subject, Math.floor(Date.now() / 1000) + 1);
  }
}
