import { logFailure } from "@everlast-lm/cloud/log";
import type { Pool } from "@everlast-lm/db";
import { withJobSpan } from "@everlast-lm/telemetry";
import {
  claimDueJobs,
  completeJob,
  deferJob,
  failJob,
  type JobKind,
  type JobRecord,
} from "@everlast-lm/db";

/**
 * Outbox drain (FR-WM-01, FR-SI-01): claims due jobs with SKIP LOCKED and runs their handler. A crash
 * mid-job leaves it Running; it becomes due again after the stale timeout, so dispatch always recovers.
 */

export type JobResult =
  | { kind: "done" }
  | { kind: "defer"; seconds: number }
  | { kind: "retry"; errorCode: string }
  | { kind: "dead"; errorCode: string };

export type JobHandler = (job: JobRecord) => Promise<JobResult>;

export async function drainJobs(
  pool: Pool,
  handlers: Partial<Record<JobKind, JobHandler>>,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<{ processed: number }> {
  const kinds = Object.keys(handlers) as JobKind[];
  let processed = 0;
  for (let batch = 0; batch < (options.maxBatches ?? 50); batch++) {
    const jobs = await claimDueJobs(pool, kinds, options.batchSize ?? 5);
    if (jobs.length === 0) break;
    await Promise.all(
      jobs.map(async (job) => {
        await runJob(pool, handlers, job);
        processed++;
      }),
    );
  }
  return { processed };
}

/**
 * One job inside a `job {kind}` span that continues the enqueuing request's trace (FR-003, research R10;
 * [021-observability-telemetry] T035). A handler error is logged with names and frames only (NFR-SEC-01): job errors
 * can quote document or model text.
 */
async function runJob(
  pool: Pool,
  handlers: Partial<Record<JobKind, JobHandler>>,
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
        const handler = handlers[job.kind];
        if (!handler) {
          await failJob(pool, job.id, "UnhandledError");
          return;
        }
        const result = await handler(job);
        if (result.kind === "done") await completeJob(pool, job.id);
        else if (result.kind === "defer") await deferJob(pool, job.id, result.seconds);
        else await failJob(pool, job.id, result.errorCode, result.kind === "retry");
      } catch (err) {
        logFailure("job.run", { job_id: job.id, kind: job.kind }, err, "ERROR", {
          messages: "none",
        });
        await failJob(pool, job.id, "UnhandledError");
      }
    },
  );
}
