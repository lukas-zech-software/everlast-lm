import pg from "pg";
import { GoogleAuth } from "google-auth-library";
import type { Pool, PoolClient, PoolConfig, QueryResultRow } from "pg";
import { AppError } from "@everlast-lm/contracts";

/**
 * Cloud SQL PostgreSQL access, transactions and lock hierarchy (FR-WM-01, FR-WM-04, FR-WM-07, D4).
 * Universal lock order: users (owner) -> notebooks -> sources, always via row locks inside one transaction.
 */

export const LOCK_ORDER_HIERARCHY = ["users", "notebooks", "sources"] as const;

export type LockableEntity = (typeof LOCK_ORDER_HIERARCHY)[number];

/** Anything that can run a parameterized query: a Pool or a transaction-bound PoolClient. */
export interface Queryable {
  query: <R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<pg.QueryResult<R>>;
}

// BIGINT columns (byte sizes) fit in a JS number for the 200,000,000-byte ceiling.
pg.types.setTypeParser(pg.types.builtins.INT8, (value: string) => Number(value));

/**
 * Pool configuration. On Cloud Run (CLOUD_SQL_CONNECTION_NAME) the service connects through the Cloud SQL
 * unix socket with IAM database authentication: the password is a short-lived OAuth access token of the
 * service account (keyless, Constitution VI). Locally DATABASE_URL or PG* variables are used.
 */
export function databaseConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  if (env.CLOUD_SQL_CONNECTION_NAME) {
    const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/sqlservice.login"] });
    return {
      host: `/cloudsql/${env.CLOUD_SQL_CONNECTION_NAME}`,
      user: env.POSTGRES_USER,
      database: env.POSTGRES_DB ?? "everlast",
      password: async () => (await auth.getAccessToken()) ?? "",
      max: Number(env.PGPOOL_MAX ?? 10),
      idleTimeoutMillis: 10_000,
      // Cold start: socket setup + IAM token login can exceed 10 s (dev deployment 2026-10-20).
      connectionTimeoutMillis: 30_000,
    };
  }
  const url = env.DATABASE_URL;
  const base: PoolConfig = url
    ? { connectionString: url }
    : {
        host: env.PGHOST ?? "127.0.0.1",
        port: Number(env.PGPORT ?? 5432),
        database: env.PGDATABASE ?? "everlast",
        user: env.PGUSER ?? "everlast",
        ...(env.PGPASSWORD === undefined ? {} : { password: env.PGPASSWORD }),
      };
  return {
    ...base,
    max: Number(env.PGPOOL_MAX ?? 10),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  };
}

export function createPool(config: PoolConfig = databaseConfigFromEnv()): Pool {
  return new pg.Pool(config);
}

/** Checks that a connection can execute a query (FR-014). */
export async function probeDatabase(pool: Pool): Promise<boolean> {
  try {
    const query = { text: "SELECT 1", query_timeout: 2000 };
    await pool.query(query);
    return true;
  } catch {
    return false;
  }
}

/** Socket errors and SQLSTATEs of a server that is stopped, starting or shutting down. */
const UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOENT",
  "EPIPE",
  "ETIMEDOUT",
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
]);
/** `pg` reports a closed or timed-out connection without a code. */
const UNAVAILABLE_MESSAGE = /^(Connection terminated|timeout expired|timeout exceeded when trying)/;

/** True if the server cannot be reached right now, as opposed to a wrong configuration or query (FR-GA-04). */
export function isDatabaseUnavailable(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code = (err as { code?: unknown }).code;
  return (
    (typeof code === "string" && (UNAVAILABLE_CODES.has(code) || code.startsWith("08"))) ||
    UNAVAILABLE_MESSAGE.test(err.message)
  );
}

/**
 * True if a new connection works and the server has been up for `minUptimeSeconds` (FR-GA-04). Never uses a pooled
 * connection, because that says nothing about the next one.
 */
export async function isDatabaseSettled(
  config: PoolConfig,
  minUptimeSeconds: number,
): Promise<boolean> {
  const client = new pg.Client({ ...config, connectionTimeoutMillis: 5_000, query_timeout: 5_000 });
  // Without a listener, a connection that breaks between two calls would end the process.
  client.on("error", () => undefined);
  try {
    await client.connect();
    const { rows } = await client.query<{ settled: boolean }>(
      "SELECT now() - pg_postmaster_start_time() >= make_interval(secs => $1) AS settled",
      [minUptimeSeconds],
    );
    return rows[0]?.settled === true;
  } catch (err) {
    if (isDatabaseUnavailable(err)) return false;
    throw err;
  } finally {
    await client.end().catch(() => undefined);
  }
}

const RETRYABLE_SQLSTATES = new Set(["40001", "40P01"]); // serialization_failure, deadlock_detected

export class RetryableFailureError extends AppError {
  constructor(message = "Transient database conflict; retry the request") {
    super("RetryableFailure", 503, message);
    this.name = "RetryableFailureError";
  }
}

export interface TransactionOptions {
  retries?: number;
}

/**
 * Runs `fn` in one transaction. Transient conflicts are retried a bounded number of times and then surface
 * as a stable retryable error, never as a partial mutation.
 */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const retries = options.retries ?? 3;
  for (let attempt = 0; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      const sqlState = (err as { code?: string }).code;
      if (sqlState && RETRYABLE_SQLSTATES.has(sqlState)) {
        if (attempt < retries) continue;
        throw new RetryableFailureError();
      }
      throw err;
    } finally {
      client.release();
    }
  }
}

export function toIso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}
