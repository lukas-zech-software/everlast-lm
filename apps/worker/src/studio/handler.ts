import type { JobRecord } from "@everlast-lm/db";
import type { GiveUpHandler, JobHandler, JobResult } from "../jobs.ts";
import type { StudioJobRunner } from "@everlast-lm/studio";

/**
 * [011-studio-mindmaps-data-tables] T010 — Durable identifier-only Studio outbox handler and dispatcher
 * (FR-ST-08/18, C-02/C-03, NFR-SEC-01/02; FR-010, FR-012, FR-014, FR-017).
 *
 * Outbox payloads carry only `{ artifact_id, notebook_id }` (no secrets, no source content).
 * Terminal outcomes (`Completed`, `Failed`, `Cancelled`) mark the outbox job `done` so terminal citation
 * or evidence refusals are never silently retried on redelivery.
 */

export function createStudioOutboxHandler(runner: Pick<StudioJobRunner, "run">): JobHandler {
  return async (job: JobRecord): Promise<JobResult> => {
    const artifactId = job.payload.artifact_id;
    if (!artifactId) {
      return { kind: "dead", errorCode: "MissingArtifactId" };
    }
    // The runner holds its own explicit pool ([018-curation-text-studio] T084: no app-scoped store selection).
    const record = await runner.run(artifactId);
    if (
      record.status === "Completed" ||
      record.status === "Failed" ||
      record.status === "Cancelled"
    ) {
      return { kind: "done" };
    }
    // Still Running under another active worker lease: defer so lease expiration can recover if needed
    return { kind: "defer", seconds: 5 };
  };
}

/** Terminal step of Studio jobs without a result: Failed artifact, so Retry applies ([024-job-retry-limit] FR-003). */
export function createStudioGiveUpHandler(
  runner: Pick<StudioJobRunner, "failExhausted">,
): GiveUpHandler {
  return async (job) => {
    if (!job.payload.artifact_id) return "failed";
    const record = await runner.failExhausted(job.payload.artifact_id);
    if (record?.status === "Failed") return "failed";
    return record?.status === "Running" || record?.status === "Queued" ? "busy" : "finished";
  };
}

export interface DurableStudioDispatcherOptions {
  /** When true (default), triggers an immediate non-blocking drain/run in addition to the durable outbox row. */
  notifyImmediate?: boolean | undefined;
  onNotify?: (() => void) | undefined;
}

export class DurableStudioDispatcher {
  private readonly pending = new Set<Promise<void>>();
  private readonly runner: { run: (id: string) => Promise<unknown> };
  private readonly options: DurableStudioDispatcherOptions;

  constructor(
    runner: { run: (id: string) => Promise<unknown> },
    options: DurableStudioDispatcherOptions = {},
  ) {
    this.runner = runner;
    this.options = options;
  }

  enqueue(artifactId: string, _ownerId: string): Promise<void> {
    this.options.onNotify?.();
    if (this.options.notifyImmediate === false) {
      return Promise.resolve();
    }
    const task = Promise.resolve()
      .then(() => this.runner.run(artifactId))
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
    return Promise.resolve();
  }

  async idle(): Promise<void> {
    await Promise.all(this.pending);
  }
}
