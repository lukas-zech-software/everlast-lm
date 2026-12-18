import { sql } from "kysely";
import type { Database } from "../kysely.ts";

/**
 * Single-use Drive OAuth start-ticket store (FR-SI-01, D11, FR-PL-01, FR-PL-03).
 * Renaming `oauth_start_tickets.ticket_hash` in `generated/db.ts` fails type-checking here (proof P10).
 */

export interface CreateOAuthStartTicketInput {
  ticketHash: string;
  userId: string;
  returnTo: string;
  ttlSeconds: number;
}

export interface ConsumedOAuthStartTicket {
  userId: string;
  returnTo: string;
}

export async function createOAuthStartTicket(
  db: Database,
  input: CreateOAuthStartTicketInput,
): Promise<void> {
  await db
    .deleteFrom("oauth_start_tickets")
    .where("expires_at", "<", sql<Date>`now()`)
    .execute();
  await db
    .insertInto("oauth_start_tickets")
    .values({
      ticket_hash: input.ticketHash,
      user_id: input.userId,
      return_to: input.returnTo,
      expires_at: sql<Date>`now() + make_interval(secs => ${input.ttlSeconds})`,
    })
    .execute();
}

export async function consumeOAuthStartTicket(
  db: Database,
  ticketHash: string,
): Promise<ConsumedOAuthStartTicket | null> {
  const row = await db
    .updateTable("oauth_start_tickets")
    .set({ consumed_at: sql<Date>`now()` })
    .where("ticket_hash", "=", ticketHash)
    .where("consumed_at", "is", null)
    .where("expires_at", ">", sql<Date>`now()`)
    .returning(["user_id", "return_to"])
    .executeTakeFirst();
  return row ? { userId: row.user_id, returnTo: row.return_to } : null;
}
