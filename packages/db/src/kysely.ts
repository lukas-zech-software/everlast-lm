import { Kysely, PostgresDialect, type Transaction } from "kysely";
import type { Pool } from "pg";
import type { DB } from "./generated/db.ts";
import { RetryableFailureError } from "./transaction.ts";

/**
 * Typed query layer (FR-PL-03 FR-027, specs/016 research R6): Kysely over the existing `pg` pool, typed by the
 * generated table types. Repositories own their transactions; nothing outside `packages/db` writes SQL.
 */

export type Database = Kysely<DB>;
export type DatabaseTransaction = Transaction<DB>;

/** Wraps an existing pool; closing stays with the pool's owner (the API's `DatabaseModule`, test harnesses). */
export function createDatabase(pool: Pool): Database {
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}

const RETRYABLE_SQLSTATES = new Set(["40001", "40P01"]); // serialization_failure, deadlock_detected

/**
 * Runs `fn` in one transaction. Transient conflicts are retried a bounded number of times and then surface as
 * the stable retryable error, never as a partial mutation (same contract as the `pg` `withTransaction`).
 */
export async function inTransaction<T>(
  db: Database,
  fn: (trx: DatabaseTransaction) => Promise<T>,
  retries = 3,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction().execute(fn);
    } catch (err) {
      const sqlState = (err as { code?: unknown }).code;
      if (typeof sqlState === "string" && RETRYABLE_SQLSTATES.has(sqlState)) {
        if (attempt < retries) continue;
        throw new RetryableFailureError();
      }
      throw err;
    }
  }
}
