import { logFailure } from "@everlast-lm/cloud/log";
import type { Pool } from "@everlast-lm/db";
import { withJobSpan, writeLogEntry } from "@everlast-lm/telemetry";
import {
  claimDueJobs,
  completeJob,
  deferJob,
  failJob,
  MAX_JOB_ATTEMPTS,
  type JobKind,
  type JobRecord,
} from "@everlast-lm/db";

/**
 * Outbox drain (FR-WM-01, FR-SI-01): claims due jobs with SKIP LOCKED and runs their handler. A crash
 * mid-job leaves it Running; it becomes due again after the stale timeout, so dispatch always recovers.
 *
 * A job gets `MAX_JOB_ATTEMPTS` attempts, whether they fail or crash the worker ([024-job-retry-limit]). Then its
 * `GiveUpHandler` brings the source, operation or artifact into a terminal state, and the job becomes `Dead`.
 * Cleanup is the exception: it is tried until it succeeds (FR-WM-04).
 */

export const ATTEMPTS_EXHAUSTED = "AttemptsExhausted";

export type JobResult =
  | { kind: "done" }
  | { kind: "defer"; seconds: number }
  | { kind: "retry"; errorCode: string }
  | { kind: "dead"; errorCode: string };

export type JobHandler = (job: JobRecord) => Promise<JobResult>;

/**
 * Ends the work of a job without running it. `finished` needs nothing more, `busy` means that another attempt still
 * holds a live lease. It has to be safe to repeat: if it throws, the job stays due.
 */
export type GiveUpOutcome = "failed" | "finished" | "busy";
export type GiveUpHandler = (job: JobRecord) => Promise<GiveUpOutcome>;

const BUSY_RETRY_SECONDS = 30;

export async function drainJobs(
  pool: Pool,
  handlers: Partial<Record<JobKind, JobHandler>>,
  options: {
    batchSize?: number;
    maxBatches?: number;
    giveUp?: Partial<Record<JobKind, GiveUpHandler>>;
  } = {},
): Promise<{ processed: number }> {
  const kinds = Object.keys(handlers) as JobKind[];
  let processed = 0;
  for (let batch = 0; batch < (options.maxBatches ?? 50); batch++) {
    const jobs = await claimDueJobs(pool, kinds, options.batchSize ?? 5);
    if (jobs.length === 0) break;
    await Promise.all(
      jobs.map(async (job) => {
        await runJob(pool, handlers, options.giveUp ?? {}, job);
        processed++;
      }),
    );
  }
  return { processed };
}

function logJobError(message: string, job: JobRecord, errorCode: string): void {
  writeLogEntry("ERROR", message, {
    job_id: job.id,
    kind: job.kind,
    attempts: job.attempts,
    error_code: errorCode,
  });
}

/** Records a failed attempt. Nothing but the log tells the owner about a dead job or a cleanup that keeps failing. */
async function recordFailure(
  pool: Pool,
  job: JobRecord,
  errorCode: string,
  retryable: boolean,
): Promise<void> {
  const status = await failJob(pool, job.id, errorCode, retryable);
  if (status === "Dead") logJobError("Job given up", job, errorCode);
  else if (job.attempts >= MAX_JOB_ATTEMPTS)
    logJobError("Job keeps failing and is tried again", job, errorCode);
}

/** An error here leaves the job claimed, so it becomes due again and is given up later. */
async function giveUpJob(
  pool: Pool,
  giveUp: GiveUpHandler | undefined,
  job: JobRecord,
  errorCode: string,
): Promise<void> {
  const outcome = giveUp ? await giveUp(job) : "failed";
  if (outcome === "busy") await deferJob(pool, job.id, BUSY_RETRY_SECONDS);
  else if (outcome === "finished") await completeJob(pool, job.id);
  else await recordFailure(pool, job, errorCode, false);
}

async function runHandler(handler: JobHandler | undefined, job: JobRecord): Promise<JobResult> {
  if (!handler) return { kind: "retry", errorCode: "UnhandledError" };
  try {
    return await handler(job);
  } catch (err) {
    logFailure("job.run", { job_id: job.id, kind: job.kind }, err, "ERROR", { messages: "none" });
    return { kind: "retry", errorCode: "UnhandledError" };
  }
}

async function runAttempt(
  pool: Pool,
  handler: JobHandler | undefined,
  giveUp: GiveUpHandler | undefined,
  job: JobRecord,
): Promise<void> {
  const endless = job.kind === "cleanup";
  if (job.attempts > MAX_JOB_ATTEMPTS) {
    // Only a crash or a very long run gets a job here, because a reported failure ends it at the limit.
    if (!endless) return giveUpJob(pool, giveUp, job, ATTEMPTS_EXHAUSTED);
    if (job.reclaimed)
      logJobError("Job keeps crashing and is tried again", job, ATTEMPTS_EXHAUSTED);
  }
  const result = await runHandler(handler, job);
  if (result.kind === "done") await completeJob(pool, job.id);
  else if (result.kind === "defer") await deferJob(pool, job.id, result.seconds);
  else if (result.kind === "retry" && job.attempts >= MAX_JOB_ATTEMPTS && !endless)
    await giveUpJob(pool, giveUp, job, result.errorCode);
  else await recordFailure(pool, job, result.errorCode, result.kind === "retry");
}

/**
 * One job inside a `job {kind}` span that continues the enqueuing request's trace (FR-003, research R10;
 * [021-observability-telemetry] T035). A handler error is logged with names and frames only (NFR-SEC-01): job errors
 * can quote document or model text.
 */
async function runJob(
  pool: Pool,
  handlers: Partial<Record<JobKind, JobHandler>>,
  giveUp: Partial<Record<JobKind, GiveUpHandler>>,
  job: JobRecord,
): Promise<void> {
  await withJobSpan(
    {
      kind: job.kind,
      attempt: job.attempts,
      traceparent: job.payload.traceparent,
      notebookId: job.payload.notebook_id,
    },
    async () => {
      try {
        await runAttempt(pool, handlers[job.kind], giveUp[job.kind], job);
      } catch (err) {
        // The job row could not be updated or the job not given up. It stays claimed and becomes due again.
        logFailure("job.record", { job_id: job.id, kind: job.kind }, err, "ERROR", {
          messages: "none",
        });
      }
    },
  );
}
