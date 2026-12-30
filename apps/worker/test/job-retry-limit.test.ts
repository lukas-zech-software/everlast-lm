import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  acceptReceivedSource,
  admitLinkedImport,
  claimDueJobs,
  claimSourceOperation,
  completeJob,
  createDatabase,
  deferJob,
  deleteNotebook,
  enqueueJob,
  getCleanupStatus,
  getOperationById,
  getSourceById,
  MAX_JOB_ATTEMPTS,
  notebookObjectPrefix,
  PostgresStudioArtifactRepository,
  requestSourceSync,
  reserveSources,
  type JobKind,
} from "@everlast-lm/db";
import { seedReadySource } from "@everlast-lm/db/testing";
import { LocalObjectStorage } from "@everlast-lm/cloud";
import { roadmapHtml } from "@everlast-lm/testkit/multimodal-fixtures";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";
import { processIngestJob, sourceObjectPrefix } from "../src/ingestion/pipeline.ts";
import { createWebAdapter, type Transport } from "../src/ingestion/web.ts";
import { drainJobs, type JobHandler } from "../src/jobs.ts";
import { createWorkerHandler, type WorkerDeps } from "../src/server.ts";
import { createWorkerHarness, FixtureOcr, type WorkerHarness } from "./support.ts";

/**
 * [024-job-retry-limit] FR-001..FR-006 (FR-WM-01, FR-WM-04, FR-SI-01, FR-SI-05, FR-ST-10, C-03, NFR-SEC-01): a job
 * whose worker dies never reports a failure, so the limit has to hold when the job is claimed again. Real PostgreSQL;
 * a crash is a claim without any later report.
 */

const HOUR = 3600;
let h: WorkerHarness;
let logs: CapturedLogLines;

beforeAll(async () => {
  h = await createWorkerHarness();
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await h.db.pool.query("DELETE FROM jobs");
  logs = captureLogLines();
});
afterEach(() => {
  logs.restore();
});

interface JobRow {
  id: string;
  status: string;
  attempts: number;
  last_error_code: string | null;
  wait_seconds: number;
}

async function jobRow(id: string): Promise<JobRow> {
  const result = await h.db.pool.query<JobRow>(
    `SELECT id, status, attempts, last_error_code, extract(epoch FROM next_attempt_at - now())::float8 AS wait_seconds
     FROM jobs WHERE id = $1`,
    [id],
  );
  return result.rows[0]!;
}

async function onlyJob(kind: JobKind): Promise<string> {
  const result = await h.db.pool.query<{ id: string }>("SELECT id FROM jobs WHERE kind = $1", [
    kind,
  ]);
  expect(result.rows).toHaveLength(1);
  return result.rows[0]!.id;
}

const makeDue = (id: string) =>
  h.db.pool.query("UPDATE jobs SET next_attempt_at = now() - interval '1 second' WHERE id = $1", [
    id,
  ]);

/** The worker claims the job and dies, `times` times in a row. */
async function crash(id: string, kind: JobKind, times: number): Promise<void> {
  for (let i = 0; i < times; i++) {
    await makeDue(id);
    const claimed = await claimDueJobs(h.db.pool, [kind]);
    expect(claimed.map((job) => job.id)).toEqual([id]);
  }
  await makeDue(id);
}

const transport: Transport = {
  request: () =>
    Promise.resolve({
      status: 200,
      headers: { "content-type": "text/html" },
      body: (async function* () {
        await Promise.resolve();
        yield Buffer.from(roadmapHtml("May"));
      })(),
    }),
};

function workerDeps(extra: Partial<WorkerDeps> = {}): WorkerDeps {
  return {
    pool: h.db.pool,
    storage: h.storage,
    embedder: h.embedder,
    ocr: new FixtureOcr(),
    adapters: {
      web: createWebAdapter({
        resolver: { lookup: () => Promise.resolve([{ address: "93.184.216.34", family: 4 }]) },
        transport,
        policy: { privateNetworks: [], allowedPrivateHosts: [] },
      }),
    },
    screener: { name: "clean", screen: () => Promise.resolve({ verdict: "clean" as const }) },
    ...extra,
  };
}

const drain = (extra: Partial<WorkerDeps> = {}) =>
  createWorkerHandler(workerDeps(extra), { NODE_ENV: "test" }).drain();

const errors = (jobId: string) =>
  logs
    .entries()
    .filter((entry) => entry.severity === "ERROR" && JSON.stringify(entry).includes(jobId));

/** An uploaded text file that waits for its ingest job. */
async function uploadedSource(text = "Quarterly review of the vendor budget.") {
  const notebookId = await h.newNotebook();
  const attemptId = randomUUID();
  const [admitted] = await reserveSources(
    h.db.pool,
    h.ownerId,
    notebookId,
    [
      {
        attempt_id: attemptId,
        title: "Secret plan.txt",
        media_type: "text/plain",
        declared_bytes: Buffer.byteLength(text),
      },
    ],
    { sourceLimit: 300 },
  );
  const source = admitted!.source!;
  const objectName = `${sourceObjectPrefix(source)}raw`;
  const written = await h.storage.write(objectName, Buffer.from(text), "text/plain");
  await acceptReceivedSource(h.db.pool, {
    sourceId: source.id,
    attemptId,
    actualBytes: written.size,
    objectName,
    objectGeneration: written.generation,
  });
  return { source, jobId: await onlyJob("ingest") };
}

async function linkedImport() {
  const admitted = await admitLinkedImport(h.db.pool, h.ownerId, await h.newNotebook(), {
    attempt_id: randomUUID(),
    kind: "web",
    url: "https://intranet.example.test/roadmap",
  });
  return { ...admitted, jobId: await onlyJob("ingest") };
}

/** A Ready linked source with a requested re-sync. */
async function requestedSync() {
  const { source, operation } = await linkedImport();
  await processIngestJob(
    { ...workerDeps(), embedder: h.embedder, ocr: new FixtureOcr() },
    {
      source_id: source.id,
      attempt_id: source.attempt_id,
      operation_id: operation.operation_id,
    },
  );
  await h.db.pool.query("DELETE FROM jobs");
  const sync = await requestSourceSync(h.db.pool, h.ownerId, source.notebook_id, source.id, {
    attemptId: randomUUID(),
    trigger: "manual",
  });
  return { source, operationId: sync.operation.operation_id, jobId: await onlyJob("sync") };
}

async function queuedArtifact() {
  const notebookId = await h.newNotebook();
  const seeded = await seedReadySource(h.db.pool, h.ownerId, notebookId, {
    title: "Source.txt",
    mediaType: "text/plain",
    pages: ["Evidence about leases."],
    embed: (texts) => Promise.resolve(texts.map(() => new Array<number>(768).fill(0.01))),
  });
  await h.db.pool.query("DELETE FROM jobs");
  const repo = new PostgresStudioArtifactRepository(h.db.pool);
  const artifact = await repo.createQueued({
    notebook_id: notebookId,
    owner_id: h.ownerId,
    plugin_type: "mindmap",
    subtype: "default",
    title: "Map",
    params_json: {},
    snapshot: [{ source_id: seeded.sourceId, revision: 1 }],
    enqueueOutbox: true,
  });
  return { repo, artifact, jobId: await onlyJob("studio") };
}

async function deletedNotebook() {
  const notebookId = await h.newNotebook();
  const prefix = notebookObjectPrefix(notebookId);
  await h.storage.write(`${prefix}sources/a/raw`, Buffer.from("secret"), "text/plain");
  const { deletion_id } = await deleteNotebook(createDatabase(h.db.pool), h.ownerId, notebookId);
  return { prefix, deletionId: deletion_id, jobId: await onlyJob("cleanup") };
}

class UnavailableStorage extends LocalObjectStorage {
  override listVersions(): Promise<never> {
    return Promise.reject(Object.assign(new Error("unavailable"), { code: 503 }));
  }
}
const unavailable = () => new UnavailableStorage({ root: "/", publicBaseUrl: "http://localhost" });

describe("FR-001: a job that crashes the worker is not run a ninth time", () => {
  for (const kind of ["ingest", "sync", "studio"] as const) {
    it(`LIMIT-01 ${kind}: eight crashes, then Dead without calling the handler`, async () => {
      const id = await enqueueJob(h.db.pool, kind, {});
      await crash(id, kind, MAX_JOB_ATTEMPTS);
      let calls = 0;
      const handler: JobHandler = () => {
        calls += 1;
        return Promise.resolve({ kind: "done" });
      };
      await drainJobs(h.db.pool, { [kind]: handler });
      expect(calls).toBe(0);
      expect(await jobRow(id)).toMatchObject({
        status: "Dead",
        last_error_code: "AttemptsExhausted",
      });
      // FR-005: visible to the operator.
      expect(errors(id)).toEqual([
        expect.objectContaining({ kind, job_id: id, error_code: "AttemptsExhausted" }),
      ]);
    });
  }

  it("LIMIT-02: a job that succeeds on attempt 8 still completes", async () => {
    const { source, jobId } = await uploadedSource();
    await crash(jobId, "ingest", MAX_JOB_ATTEMPTS - 1);
    await drain();
    expect(await jobRow(jobId)).toMatchObject({ status: "Done", attempts: MAX_JOB_ATTEMPTS });
    expect((await getSourceById(h.db.pool, source.id))?.status).toBe("Ready");
  });

  it("LIMIT-03 (FR-002): waiting never uses up the limit", async () => {
    const id = await enqueueJob(h.db.pool, "ingest", {});
    for (let i = 0; i < MAX_JOB_ATTEMPTS * 3; i++) {
      await makeDue(id);
      const [job] = await claimDueJobs(h.db.pool, ["ingest"]);
      expect(job?.attempts).toBe(1);
      await deferJob(h.db.pool, id, 0);
    }
    let calls = 0;
    await drainJobs(h.db.pool, {
      ingest: () => {
        calls += 1;
        return Promise.resolve({ kind: "done" });
      },
    });
    expect(calls).toBe(1);
    expect((await jobRow(id)).status).toBe("Done");
  });
});

describe("FR-003: the user sees a result when a job is given up", () => {
  it("GIVEUP-01: the source of a crashing upload ends as Failed with a message, and its files are removed", async () => {
    const { source, jobId } = await uploadedSource();
    await crash(jobId, "ingest", MAX_JOB_ATTEMPTS);
    await drain();
    const failed = await getSourceById(h.db.pool, source.id);
    expect(failed).toMatchObject({ status: "Failed", failure_message: "Processing failed" });
    expect(await h.storage.listVersions(sourceObjectPrefix(source))).toEqual([]);
    expect((await jobRow(jobId)).status).toBe("Dead");
    expect(logs.lines().join("\n")).not.toMatch(/Secret plan|Quarterly review/);
  });

  it("GIVEUP-02: a crashing linked import fails its operation and its source", async () => {
    const { source, operation, jobId } = await linkedImport();
    await crash(jobId, "ingest", MAX_JOB_ATTEMPTS);
    await drain();
    expect((await getSourceById(h.db.pool, source.id))?.status).toBe("Failed");
    expect((await getOperationById(h.db.pool, operation.operation_id))?.state).toBe("Failed");
    expect((await jobRow(jobId)).status).toBe("Dead");
  });

  it("GIVEUP-03: a crashing re-sync keeps the previous Ready revision", async () => {
    const { source, operationId, jobId } = await requestedSync();
    await crash(jobId, "sync", MAX_JOB_ATTEMPTS);
    await drain();
    expect(await getOperationById(h.db.pool, operationId)).toMatchObject({
      state: "Failed",
      error_message: "Sync failed; the previous version is still available",
    });
    expect(await getSourceById(h.db.pool, source.id)).toMatchObject({
      status: "Ready",
      active_revision: 1,
    });
    expect((await jobRow(jobId)).status).toBe("Dead");
  });

  it("GIVEUP-04: a crashing Studio job fails its artifact", async () => {
    const { repo, artifact, jobId } = await queuedArtifact();
    await crash(jobId, "studio", MAX_JOB_ATTEMPTS);
    await drain();
    expect(await repo.getById(artifact.id)).toMatchObject({
      status: "Failed",
      failure: { code: "GenerationError" },
    });
    expect((await jobRow(jobId)).status).toBe("Dead");
  });

  it("GIVEUP-05: a live lease is not taken away; the job waits until it ends", async () => {
    const sync = await requestedSync();
    await claimSourceOperation(h.db.pool, sync.operationId, { leaseSeconds: 900 });
    await crash(sync.jobId, "sync", MAX_JOB_ATTEMPTS);
    await drain();
    expect((await getOperationById(h.db.pool, sync.operationId))?.state).toBe("Running");
    expect((await jobRow(sync.jobId)).status).toBe("Pending");

    await h.db.pool.query(
      "UPDATE source_operations SET lease_expires_at = now() - interval '1 second' WHERE id = $1",
      [sync.operationId],
    );
    await makeDue(sync.jobId);
    await drain();
    expect((await getOperationById(h.db.pool, sync.operationId))?.state).toBe("Failed");
    expect((await jobRow(sync.jobId)).status).toBe("Dead");
  });

  it("GIVEUP-06: a live Studio lease is not taken away either", async () => {
    const { repo, artifact, jobId } = await queuedArtifact();
    await repo.claimExecution(artifact.id, 900);
    await crash(jobId, "studio", MAX_JOB_ATTEMPTS);
    await drain();
    expect((await repo.getById(artifact.id))?.status).toBe("Running");
    expect((await jobRow(jobId)).status).toBe("Pending");
  });

  it("GIVEUP-07: if giving up fails, the job stays due and is given up later", async () => {
    const { source, jobId } = await uploadedSource();
    await crash(jobId, "ingest", MAX_JOB_ATTEMPTS);
    await drain({ storage: unavailable() });
    expect((await jobRow(jobId)).status).not.toBe("Dead");
    expect((await h.storage.listVersions(sourceObjectPrefix(source))).length).toBe(1);

    await makeDue(jobId);
    await drain();
    expect((await jobRow(jobId)).status).toBe("Dead");
    expect(await h.storage.listVersions(sourceObjectPrefix(source))).toEqual([]);
  });

  it("GIVEUP-08: an unexpected error on the last attempt also ends the source, not only the job", async () => {
    const { source, jobId } = await uploadedSource();
    await crash(jobId, "ingest", MAX_JOB_ATTEMPTS - 1);
    // Without an embedder the handler reports a retry before it reaches the source.
    await drain({ embedder: undefined as never });
    expect(await jobRow(jobId)).toMatchObject({ status: "Dead" });
    expect((await getSourceById(h.db.pool, source.id))?.status).toBe("Failed");
  });
});

describe("FR-004: cleanup is never given up", () => {
  it("CLEANUP-01: after eight crashes it is tried hourly, and still purges the notebook", async () => {
    const { prefix, deletionId, jobId } = await deletedNotebook();
    await crash(jobId, "cleanup", MAX_JOB_ATTEMPTS);

    // One more crash: due again in an hour, not in 300 seconds.
    expect(await claimDueJobs(h.db.pool, ["cleanup"])).toHaveLength(1);
    const waiting = await jobRow(jobId);
    expect(waiting.status).toBe("Running");
    expect(waiting.wait_seconds).toBeGreaterThan(HOUR - 60);

    await makeDue(jobId);
    await drain();
    expect(errors(jobId)).toHaveLength(1);
    expect((await jobRow(jobId)).status).toBe("Done");
    expect((await getCleanupStatus(h.db.pool, h.ownerId, deletionId)).status).toBe("Purged");
    expect(await h.storage.listVersions(prefix)).toEqual([]);
  });

  it("CLEANUP-02: after eight normal failures it stays due hourly, logs every failure and still purges", async () => {
    const { prefix, deletionId, jobId } = await deletedNotebook();
    const broken = unavailable();
    for (let attempt = 1; attempt <= MAX_JOB_ATTEMPTS + 2; attempt++) {
      await makeDue(jobId);
      await drain({ storage: broken });
      const row = await jobRow(jobId);
      expect(row).toMatchObject({
        status: "Pending",
        attempts: attempt,
        last_error_code: "Storage503",
      });
      expect(row.wait_seconds > HOUR - 60).toBe(attempt >= MAX_JOB_ATTEMPTS);
    }
    // Attempts 8, 9 and 10.
    expect(errors(jobId)).toHaveLength(3);
    expect(errors(jobId)[0]).toMatchObject({
      kind: "cleanup",
      job_id: jobId,
      error_code: "Storage503",
    });

    await makeDue(jobId);
    await drain();
    expect((await jobRow(jobId)).status).toBe("Done");
    expect((await getCleanupStatus(h.db.pool, h.ownerId, deletionId)).status).toBe("Purged");
    expect(await h.storage.listVersions(prefix)).toEqual([]);
  });
});

describe("FR-006: a crash does not use up the attempts of other jobs", () => {
  it("ALONE-01: jobs with two used attempts are claimed one at a time, after the others", async () => {
    const repeated = [
      await enqueueJob(h.db.pool, "ingest", {}),
      await enqueueJob(h.db.pool, "ingest", {}),
    ];
    await h.db.pool.query("UPDATE jobs SET status = 'Running', attempts = 2");
    const fresh = [
      await enqueueJob(h.db.pool, "ingest", {}),
      await enqueueJob(h.db.pool, "ingest", {}),
    ];
    for (const id of [...repeated, ...fresh]) await makeDue(id);

    const first = await claimDueJobs(h.db.pool, ["ingest"]);
    expect(first.map((job) => job.id).sort()).toEqual([...fresh].sort());
    for (const job of first) await completeJob(h.db.pool, job.id);

    const second = await claimDueJobs(h.db.pool, ["ingest"]);
    expect(second).toHaveLength(1);
    expect(repeated).toContain(second[0]!.id);
    // The other repeated job keeps its attempts while this one runs.
    const other = repeated.find((id) => id !== second[0]!.id)!;
    expect((await jobRow(other)).attempts).toBe(2);
  });
});
