import { randomUUID } from "node:crypto";
import type { Database } from "../kysely.ts";

/**
 * Local user mapping for verified identities (FR-WM-04, NFR-SEC-01, D22). Ownership keys on (issuer, subject),
 * never on email; the email is stored for display only and rewritten only when it changed.
 */

export interface VerifiedPrincipal {
  issuer: string;
  subject: string;
  email?: string | undefined;
}

export interface UserRecord {
  id: string;
  issuer: string;
  subject: string;
}

export async function ensureUser(db: Database, principal: VerifiedPrincipal): Promise<UserRecord> {
  const email = principal.email ?? null;
  const upserted = await db
    .insertInto("users")
    .values({ id: randomUUID(), issuer: principal.issuer, subject: principal.subject, email })
    .onConflict((oc) =>
      oc
        .columns(["issuer", "subject"])
        .doUpdateSet((eb) => ({ email: eb.ref("excluded.email"), updated_at: eb.fn("now") }))
        .where("users.email", "is distinct from", (eb) => eb.ref("excluded.email")),
    )
    .returning(["id", "issuer", "subject"])
    .executeTakeFirst();
  if (upserted) return upserted;
  return db
    .selectFrom("users")
    .select(["id", "issuer", "subject"])
    .where("issuer", "=", principal.issuer)
    .where("subject", "=", principal.subject)
    .executeTakeFirstOrThrow(() => new Error("Failed to resolve ensured user"));
}
