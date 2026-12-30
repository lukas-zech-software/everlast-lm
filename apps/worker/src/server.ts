import http from "node:http";
import { fileURLToPath } from "node:url";
import type { Pool } from "@everlast-lm/db";
import { createPool } from "@everlast-lm/db";
import {
  createEnterpriseStructuredGenerator,
  createObjectStorage,
  createOcrEngine,
  createVertexClient,
  GcsGuestGateStorage,
  HashingTestEmbedder,
  vertexConfigFromEnv,
  VertexEmbedder,
  type Embedder,
  type GuestGateStorage,
  type ObjectStorage,
  type OcrEngine,
} from "@everlast-lm/cloud";
import type { GuestQuotaGate } from "@everlast-lm/contracts";
import { createWorkerGuestQuotaGate } from "./guest-quota.ts";
import {
  failExhaustedIngest,
  processIngestJob,
  type AdapterKey,
  type SourceAdapter,
} from "./ingestion/pipeline.ts";
import type { ContentScreener } from "./ingestion/screening.ts";
import { failExhaustedSync, processSyncJob } from "./ingestion/sync.ts";
import { createV3IngestionFromEnv } from "./ingestion/v3-adapters.ts";
import { drainJobs, type GiveUpHandler, type GiveUpOutcome, type JobHandler } from "./jobs.ts";
import { processNotebookCleanup } from "./notebook-cleanup.ts";
import { createDurableStudioRunner, type StudioJobRunner } from "@everlast-lm/studio";
import { createStudioGiveUpHandler, createStudioOutboxHandler } from "./studio/handler.ts";
import type { JobKind } from "@everlast-lm/db";
import { logFailure } from "@everlast-lm/cloud/log";
import { writeLogEntry } from "@everlast-lm/telemetry";
import {
  forceFlushTelemetry,
  setHttpRoute,
  SHUTDOWN_TIMEOUT_MS,
  shutdownTelemetry,
} from "@everlast-lm/telemetry/sdk";

/**
 * Worker service (FR-WM-01, FR-SI-01). Internal ingress only; on Cloud Run the `roles/run.invoker` IAM
 * binding authenticates callers. Locally a dev header is required so the endpoint is never open by accident.
 */

export interface WorkerDeps {
  pool: Pool;
  storage: ObjectStorage;
  embedder?: Embedder;
  ocr?: OcrEngine;
  handlers?: Partial<Record<JobKind, JobHandler>>;
  /** v3 format adapters and external-content screening (specs/009). */
  adapters?: Partial<Record<AdapterKey, SourceAdapter>> | undefined;
  screener?: ContentScreener | undefined;
  /** v3 durable Studio runner for mindmap/data_table outbox jobs (specs/011 T010). */
  studioRunner?: Pick<StudioJobRunner, "run" | "failExhausted"> | undefined;
  /** Optional per-guest AI/source quota gate (FR-GA-05, CC-09). */
  guestQuota?: GuestQuotaGate | undefined;
  /** Optional GCS guest-gate metadata store for idle activity watermark updates (FR-GA-04). */
  gateStorage?: GuestGateStorage | undefined;
}

export function ingestHandler(deps: WorkerDeps): JobHandler {
  return async (job) => {
    if (!deps.embedder || !deps.ocr) return { kind: "retry", errorCode: "IngestionNotConfigured" };
    const { source_id, attempt_id, operation_id } = job.payload;
    if (!source_id || !attempt_id) return { kind: "dead", errorCode: "InvalidPayload" };
    const outcome = await processIngestJob(
      {
        pool: deps.pool,
        storage: deps.storage,
        embedder: deps.embedder,
        ocr: deps.ocr,
        adapters: deps.adapters,
        screener: deps.screener,
        guestQuota: deps.guestQuota,
      },
      {
        source_id,
        attempt_id,
        operation_id,
      },
      job.attempts,
    );
    if (outcome.status === "busy") return { kind: "defer", seconds: 30 };
    return outcome.status === "retry"
      ? { kind: "retry", errorCode: outcome.errorCode }
      : { kind: "done" };
  };
}

/** Re-sync operations (FR-SI-05, specs/009): one durable operation per job; redelivery resumes it. */
export function syncHandler(deps: WorkerDeps): JobHandler {
  return async (job) => {
    if (!deps.embedder || !deps.ocr) return { kind: "retry", errorCode: "IngestionNotConfigured" };
    const operationId = job.payload.operation_id;
    if (!operationId) return { kind: "dead", errorCode: "InvalidPayload" };
    const outcome = await processSyncJob(
      {
        pool: deps.pool,
        storage: deps.storage,
        embedder: deps.embedder,
        ocr: deps.ocr,
        adapters: deps.adapters,
        screener: deps.screener,
        guestQuota: deps.guestQuota,
      },
      { operation_id: operationId },
      job.attempts,
    );
    if (outcome.status === "busy") return { kind: "defer", seconds: 30 };
    return outcome.status === "retry"
      ? { kind: "retry", errorCode: outcome.errorCode }
      : { kind: "done" };
  };
}

const toGiveUpOutcome = (status: string): GiveUpOutcome =>
  status === "busy" || status === "failed" ? status : "finished";

/** Terminal step of ingest jobs without a result: Failed source, no objects ([024-job-retry-limit] FR-003). */
export function ingestGiveUpHandler(deps: Pick<WorkerDeps, "pool" | "storage">): GiveUpHandler {
  return async (job) => {
    const { source_id, attempt_id, operation_id } = job.payload;
    if (!source_id || !attempt_id) return "failed";
    const outcome = await failExhaustedIngest(deps, { source_id, attempt_id, operation_id });
    return toGiveUpOutcome(outcome.status);
  };
}

/** Terminal step of re-sync jobs without a result: Failed operation, unchanged Ready revision. */
export function syncGiveUpHandler(deps: Pick<WorkerDeps, "pool">): GiveUpHandler {
  return async (job) => {
    const operationId = job.payload.operation_id;
    if (!operationId) return "failed";
    const outcome = await failExhaustedSync(deps, { operation_id: operationId });
    return toGiveUpOutcome(outcome.status);
  };
}

export function cleanupHandler(deps: WorkerDeps): JobHandler {
  return async (job) => {
    const deletionId = job.payload.deletion_id;
    if (!deletionId) return { kind: "dead", errorCode: "InvalidPayload" };
    const outcome = await processNotebookCleanup(deps, deletionId);
    switch (outcome.status) {
      case "purged":
      case "missing":
        return { kind: "done" };
      case "deferred":
        return { kind: "defer", seconds: outcome.retryAfterSeconds };
      case "retry":
        return { kind: "retry", errorCode: outcome.errorCode };
    }
  };
}

export interface WorkerHandler {
  drain: () => Promise<unknown>;
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void;
}

export function createWorkerHandler(
  deps: WorkerDeps,
  env: NodeJS.ProcessEnv = process.env,
): WorkerHandler {
  const guestEnabled = env.GUEST_ACCESS_ENABLED === "true";
  const effectiveDeps: WorkerDeps = {
    ...deps,
    guestQuota:
      deps.guestQuota ?? (guestEnabled ? createWorkerGuestQuotaGate(deps.pool) : undefined),
    gateStorage:
      deps.gateStorage ?? (guestEnabled ? new GcsGuestGateStorage(deps.storage) : undefined),
  };
  // Durable Studio jobs (specs/011 FR-017): without an injected runner the worker uses its own, so an
  // interrupted mindmap/data_table attempt is always recovered from the outbox (PR #161 review).
  const studioRunner =
    effectiveDeps.studioRunner ??
    createDurableStudioRunner(effectiveDeps.pool, { guestQuota: effectiveDeps.guestQuota });
  const handlers: Partial<Record<JobKind, JobHandler>> = {
    cleanup: cleanupHandler(effectiveDeps),
    ingest: ingestHandler(effectiveDeps),
    sync: syncHandler(effectiveDeps),
    studio: createStudioOutboxHandler(studioRunner),
    ...effectiveDeps.handlers,
  };
  // Cleanup has none: it is never given up (FR-WM-04).
  const giveUp: Partial<Record<JobKind, GiveUpHandler>> = {
    ingest: ingestGiveUpHandler(effectiveDeps),
    sync: syncGiveUpHandler(effectiveDeps),
    studio: createStudioGiveUpHandler(studioRunner),
  };
  let draining: Promise<unknown> | null = null;
  const drain = () => {
    draining ??= drainJobs(effectiveDeps.pool, handlers, { giveUp })
      .then(async (result) => {
        if (effectiveDeps.gateStorage && result.processed > 0) {
          await effectiveDeps.gateStorage.touchActivity().catch(() => undefined);
        }
        return result;
      })
      .finally(() => (draining = null));
    return draining;
  };
  return {
    drain,
    handler: (req: http.IncomingMessage, res: http.ServerResponse) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/healthz") {
        res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
        return;
      }
      if (url.pathname === "/tasks/drain" && req.method === "POST") {
        setHttpRoute("/tasks/drain");
        if (!env.K_SERVICE && req.headers["x-everlast-dev-worker"] !== "1") {
          res.writeHead(403).end();
          return;
        }
        // FR-019/FR-034: export the drain's spans before answering; Cloud Run throttles CPU after the response.
        drain()
          .then(async (result) => {
            await forceFlushTelemetry();
            res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
          })
          .catch(async (err: unknown) => {
            logFailure("worker.drain", {}, err, "ERROR", { messages: "none" });
            await forceFlushTelemetry();
            res.writeHead(500).end();
          });
        return;
      }
      res.writeHead(404).end();
    },
  };
}

export interface StartedWorker {
  server: http.Server;
  deps: WorkerDeps;
  worker: WorkerHandler;
}

export async function startWorker(
  env: NodeJS.ProcessEnv = process.env,
  extra: Partial<WorkerDeps> = {},
): Promise<StartedWorker> {
  const pool = extra.pool ?? createPool();
  const storage = extra.storage ?? createObjectStorage(env);
  const vertexConfigured = Boolean(
    env.VERTEX_PROJECT ?? env.GCP_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT,
  );
  const useEnterpriseStudio =
    (vertexConfigured && env.EVERLAST_DEV_TEST_EMBEDDER !== "1") ||
    Boolean(env.K_SERVICE) ||
    env.NODE_ENV === "production";
  const guestEnabled = env.GUEST_ACCESS_ENABLED === "true";
  const guestQuota =
    extra.guestQuota ?? (guestEnabled ? createWorkerGuestQuotaGate(pool) : undefined);
  const studioRunner =
    !extra.studioRunner && !extra.handlers?.studio && useEnterpriseStudio
      ? createDurableStudioRunner(pool, {
          structureGenerator: createEnterpriseStructuredGenerator("flash", env, {
            timeoutMs: 120_000,
            useJsonSchema: true,
          }),
          guestQuota,
        })
      : undefined;
  // Package 3.1 (specs/009): format adapters and Model Armor screening from configuration (absent → fail clearly).
  const v3 = createV3IngestionFromEnv(env, storage);
  const deps: WorkerDeps = {
    pool,
    storage,
    studioRunner,
    adapters: v3.adapters,
    screener: v3.screener,
    embedder:
      extra.embedder ??
      (env.EVERLAST_DEV_TEST_EMBEDDER === "1"
        ? new HashingTestEmbedder(env)
        : new VertexEmbedder({
            client: createVertexClient(vertexConfigFromEnv(env)),
            model: env.EMBEDDING_MODEL,
          })),
    ocr: extra.ocr ?? createOcrEngine(env),
    ...extra,
  };
  const worker = createWorkerHandler(deps, env);
  const server = http.createServer(worker.handler);
  const port = Number(env.PORT ?? 8081);
  await new Promise<void>((resolve) => server.listen(port, resolve));
  // Recover anything left in the outbox (crash between commit and notify), then poll while alive.
  void worker.drain();
  const interval = setInterval(() => void worker.drain(), readPollIntervalMs(env));
  server.on("close", () => clearInterval(interval));
  process.once("SIGTERM", () => void stopWorker(server, interval));
  writeLogEntry("INFO", `Worker listening on :${port}`);
  return { server, deps, worker };
}

/**
 * SIGTERM (Cloud Run stops an instance): stop polling and accepting requests, export what is buffered — bounded to
 * 5 s so an unreachable collector never delays shutdown — and exit (FR-008, FR-034; [021-observability-telemetry]
 * T036).
 */
async function stopWorker(server: http.Server, interval: NodeJS.Timeout): Promise<void> {
  clearInterval(interval);
  server.close();
  await shutdownTelemetry(SHUTDOWN_TIMEOUT_MS);
  process.exit(0);
}

/** Outbox poll interval (FR-SI-01); a non-positive or non-integer value fails startup instead of a 1 ms loop (F22). */
export function readPollIntervalMs(env: NodeJS.ProcessEnv): number {
  if (env.WORKER_POLL_MS === undefined) return 5000;
  const value = Number(env.WORKER_POLL_MS);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("WORKER_POLL_MS must be a positive integer");
  return value;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  startWorker().catch(async (err: unknown) => {
    // Start-up errors are configuration or connection errors of our own; their messages are safe to log.
    logFailure("worker.start", {}, err);
    await shutdownTelemetry(SHUTDOWN_TIMEOUT_MS);
    process.exit(1);
  });
}
