import { randomUUID } from "node:crypto";
import { currentTraceparent } from "@everlast-lm/telemetry";
import type { Queryable } from "./transaction.ts";

/**
 * Durable job outbox (FR-WM-01, FR-SI-01). Jobs commit atomically with the state change that needs them,
 * so a crash between commit and dispatch is recovered by the next drain. Payloads carry identifiers only.
 */

/** `sync` (specs/009) and `studio` (specs/011): ride the same outbox; payloads carry identifiers only. */
export type JobKind = "ingest" | "cleanup" | "sync" | "studio";

export interface JobRecord {
  id: string;
  kind: JobKind;
  payload: Record<string, string>;
  attempts: number;
  /** The previous attempt never reported a result: its worker crashed, or it ran longer than the stale timeout. */
  reclaimed: boolean;
}

export const MAX_JOB_ATTEMPTS = 8;
/** Attempts a job may share a batch with others; from then on it runs alone. */
const SHARED_JOB_ATTEMPTS = 2;
const CLEANUP_RETRY_SECONDS = 3600;
const MAX_INT = 2_147_483_647;

/**
 * Inside an active span the payload also carries that span's W3C `traceparent` (an identifier, never content), so the
 * worker continues the originating trace (FR-003, research R10; [021-observability-telemetry] T035).
 */
export async function enqueueJob(
  db: Queryable,
  kind: JobKind,
  payload: Record<string, string>,
  options: { delaySeconds?: number } = {},
): Promise<string> {
  const id = randomUUID();
  const traceparent = payload.traceparent ?? currentTraceparent();
  const stored = traceparent === undefined ? payload : { ...payload, traceparent };
  await db.query(
    `INSERT INTO jobs (id, kind, payload, status, next_attempt_at)
     VALUES ($1, $2, $3, 'Pending', now() + make_interval(secs => $4))`,
    [id, kind, JSON.stringify(stored), options.delaySeconds ?? 0],
  );
  return id;
}

/** Due time after a claim: a crashed cleanup past the limit waits like a failed one (FR-WM-04). */
const CLAIM_JOBS = `
  WITH due AS (
    SELECT id, status FROM jobs
    WHERE kind = ANY($1::text[])
      AND status IN ('Pending', 'Running')
      AND next_attempt_at <= now()
      AND attempts BETWEEN $4 AND $5
    ORDER BY next_attempt_at
    LIMIT $2
    FOR UPDATE SKIP LOCKED)
  UPDATE jobs SET status = 'Running', attempts = attempts + 1, updated_at = now(),
         next_attempt_at = now() + make_interval(
           secs => CASE WHEN kind = 'cleanup' AND attempts >= $6 THEN $7::int ELSE $3::int END)
  FROM due WHERE jobs.id = due.id
  RETURNING jobs.id, jobs.kind, jobs.payload, jobs.attempts, due.status = 'Running' AS reclaimed`;

/**
 * Claims due jobs with SKIP LOCKED so concurrent drains never double-process. Jobs left `Running` by a
 * crashed worker become due again after `staleAfterSeconds`.
 *
 * A job that has already used `SHARED_JOB_ATTEMPTS` attempts is claimed alone, after all others: if it crashes the
 * worker again, no other job loses an attempt with it. The caller has to check `attempts` against `MAX_JOB_ATTEMPTS`,
 * because a crash is only visible here, as a job that comes back.
 */
export async function claimDueJobs(
  db: Queryable,
  kinds: JobKind[],
  limit = 10,
  staleAfterSeconds = 300,
): Promise<JobRecord[]> {
  const claim = async (count: number, minAttempts: number, maxAttempts: number) => {
    const result = await db.query<JobRecord>(CLAIM_JOBS, [
      kinds,
      count,
      staleAfterSeconds,
      minAttempts,
      maxAttempts,
      MAX_JOB_ATTEMPTS,
      CLEANUP_RETRY_SECONDS,
    ]);
    return result.rows;
  };
  const shared = await claim(limit, 0, SHARED_JOB_ATTEMPTS - 1);
  return shared.length > 0 ? shared : claim(1, SHARED_JOB_ATTEMPTS, MAX_INT);
}

export async function completeJob(db: Queryable, jobId: string): Promise<void> {
  await db.query("UPDATE jobs SET status = 'Done', updated_at = now() WHERE id = $1", [jobId]);
}

/**
 * Records a failure and returns the new status. A retryable one is tried again with exponential backoff until the
 * cap, then the job is `Dead`. Cleanup is never given up, because it removes the data of a deleted notebook: past
 * the cap it stays due every `CLEANUP_RETRY_SECONDS` (FR-WM-04).
 */
export async function failJob(
  db: Queryable,
  jobId: string,
  errorCode: string,
  retryable = true,
): Promise<"Pending" | "Dead"> {
  const result = await db.query<{ status: "Pending" | "Dead" }>(
    `UPDATE jobs SET
       status = CASE WHEN $3::boolean AND (attempts < $4 OR kind = 'cleanup') THEN 'Pending' ELSE 'Dead' END,
       last_error_code = $2,
       next_attempt_at = now() + make_interval(secs => CASE
         WHEN kind = 'cleanup' AND attempts >= $4 THEN $5::int
         ELSE least(600, power(2, least(attempts, 10)))::int END),
       updated_at = now()
     WHERE id = $1
     RETURNING status`,
    [jobId, errorCode, retryable, MAX_JOB_ATTEMPTS, CLEANUP_RETRY_SECONDS],
  );
  return result.rows[0]?.status ?? "Dead";
}

/** Delays a job without counting it as a failure (e.g. waiting for upload quiescence). */
export async function deferJob(db: Queryable, jobId: string, delaySeconds: number): Promise<void> {
  await db.query(
    `UPDATE jobs SET status = 'Pending', attempts = greatest(attempts - 1, 0),
            next_attempt_at = now() + make_interval(secs => $2), updated_at = now()
     WHERE id = $1`,
    [jobId, delaySeconds],
  );
}

export async function countPendingJobs(db: Queryable, kind?: JobKind): Promise<number> {
  const result = await db.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM jobs WHERE status IN ('Pending', 'Running')
     AND ($1::text IS NULL OR kind = $1)`,
    [kind ?? null],
  );
  return result.rows[0]?.count ?? 0;
}
