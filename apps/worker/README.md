# Worker (`@everlast-lm/worker`)

The internal Node.js background job service for Everlast LM (`FR-WM-01`, `FR-SI-01`). It drains durable PostgreSQL outbox jobs (pushed via Cloud Tasks or recovered by periodic polling) for document/media ingestion, linked-source re-sync, notebook cleanup, and durable Studio generation.

It has internal ingress only: on Cloud Run, IAM (`roles/run.invoker`) authenticates callers; locally, `POST /tasks/drain` requires the `x-everlast-dev-worker: 1` header.

## Purpose and responsibilities

- **Durable outbox execution:** Claims and runs queued jobs from PostgreSQL with retry, defer and dead-letter handling (`src/jobs.ts`). Recovers orphaned jobs on startup and polls at `WORKER_POLL_MS` (default `5000` ms).
- **Source ingestion pipeline (`ingest`):** Reads uploaded or fetched source content, routes formats through the adapter registry (PDF, plain text/Markdown, DOCX/PPTX via `everlast-render`, MP3/WAV/M4A via `everlast-render`, web, video, Google Drive), enforces byte and word limits, screens untrusted external content (fail-closed), chunks into `C-01` records, embeds with `RETRIEVAL_DOCUMENT`, and publishes atomically (`src/ingestion/pipeline.ts`).
- **Source re-sync (`sync`):** Runs durable re-sync operations with leases and fencing tokens (`src/ingestion/sync.ts`) so a failed re-sync preserves the prior `Ready` revision.
- **Notebook cleanup (`cleanup`):** Executes asynchronous deletion sweeps across database records and object storage (`src/notebook-cleanup.ts`).
- **Durable Studio jobs (`studio`):** Runs long-lived Studio outbox jobs (such as mind maps and data tables) via `@everlast-lm/studio`'s `createDurableStudioRunner` (`src/studio/handler.ts`).
- **Guest quotas and idle tracking:** Enforces guest AI/source quota gates during background work (`src/guest-quota.ts`) and updates the GCS guest-gate activity watermark when jobs execute (`FR-GA-04`, `FR-GA-05`).
- **Telemetry flush and graceful shutdown:** Flushes OpenTelemetry spans before completing `/tasks/drain` (since Cloud Run throttles CPU after a response) and performs a bounded `SIGTERM` shutdown.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Declared in `package.json`: `.`, `./ingestion/drive`, `./ingestion/media`, `./ingestion/office`, `./ingestion/pipeline`, `./ingestion/screening`, `./ingestion/sync`, `./ingestion/web`. Used by harnesses, evaluations and tests (`D25`); deployment apps (`apps/api`, `apps/web`) must not depend on `@everlast-lm/worker` in production. |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@everlast-lm/notes`, `@everlast-lm/studio`, `@everlast-lm/telemetry`, `@google/genai`, `@mozilla/readability`, `google-auth-library`, `jsdom`, `pdfjs-dist`, `zod`. |
| Forbidden dependencies | Never imports `@everlast-lm/api`, `@everlast-lm/web`, `@everlast-lm/evals`, or `@everlast-lm/testkit` in production. Calls `everlast-render` as an isolated Cloud Run Job via [`src/ingestion/render-client.ts`](src/ingestion/render-client.ts), never by importing its code. |
| Lock hygiene | Never holds a PostgreSQL transaction/lock during network fetching, parsing, transcription, screening, or embedding. |
| Ingress security | Exposes only `GET /healthz` and `POST /tasks/drain` (guarded by Cloud Run IAM or the local dev header). |

## Architecture

[`src/server.ts`](src/server.ts) provides `createWorkerHandler()` (HTTP routing, job dispatch and coalesced `drain()`) and `startWorker()` (wiring pool, object storage, embedder, OCR, v3 adapters, screener, durable Studio runner, guest quota gate, startup recovery drain, poll interval and `SIGTERM` handler).

| Path | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Root public export barrel (`jobs`, `notebook-cleanup`, `server`) |
| [`src/server.ts`](src/server.ts) | Composition root, HTTP endpoints (`/healthz`, `/tasks/drain`), `ingest`/`sync`/`cleanup`/`studio` handlers |
| [`src/jobs.ts`](src/jobs.ts) | Outbox drain loop and retry/defer/dead-letter result handling |
| [`src/notebook-cleanup.ts`](src/notebook-cleanup.ts) | Deferred/idempotent deletion of notebook storage and records |
| [`src/guest-quota.ts`](src/guest-quota.ts) | Worker-side `GuestQuotaGate` adapter over PostgreSQL |
| [`src/studio/handler.ts`](src/studio/handler.ts) | Adapter connecting `studio` outbox jobs to `StudioJobRunner` |
| [`src/ingestion/pipeline.ts`](src/ingestion/pipeline.ts) | Deterministic ingestion workflow (`C-01`) |
| [`src/ingestion/sync.ts`](src/ingestion/sync.ts) | Durable re-sync workflow with lease and fencing tokens |
| [`src/ingestion/chunker.ts`](src/ingestion/chunker.ts) | Anchored document and transcript chunking |
| [`src/ingestion/extract.ts`](src/ingestion/extract.ts) | PDF and plain-text/Markdown extraction and word counting |
| [`src/ingestion/office.ts`](src/ingestion/office.ts), [`media.ts`](src/ingestion/media.ts), [`web.ts`](src/ingestion/web.ts), [`drive.ts`](src/ingestion/drive.ts) | Format adapters (DOCX/PPTX, audio/video, web with SSRF checks, Google Drive) |
| [`src/ingestion/render-client.ts`](src/ingestion/render-client.ts) | Triggers the isolated `everlast-render` Cloud Run Job |
| [`src/ingestion/screening.ts`](src/ingestion/screening.ts) | Fail-closed external content / prompt-injection screening |
| [`src/ingestion/v3-adapters.ts`](src/ingestion/v3-adapters.ts) | Env-based factory wiring v3 format adapters and screening |
| [`src/ingestion/dom.ts`](src/ingestion/dom.ts), [`xml.ts`](src/ingestion/xml.ts), [`zip.ts`](src/ingestion/zip.ts), [`topic-emoji.ts`](src/ingestion/topic-emoji.ts) | Parsing and helper utilities |

## Configuration highlights

Key environment variables include `PORT` (default `8081`), `WORKER_POLL_MS` (positive integer, default `5000`), `DATABASE_URL` / `PG*`, `GCS_WORKSPACE_BUCKET` / `LOCAL_STORAGE_DIR`, `VERTEX_PROJECT` / `GCP_PROJECT_ID` / `GOOGLE_CLOUD_PROJECT`, `EMBEDDING_MODEL`, `EVERLAST_DEV_TEST_EMBEDDER=1` (offline test embedder), `GUEST_ACCESS_ENABLED`, and `OTEL_EXPORTER_OTLP_ENDPOINT`.

## Build, run and test

From the repository root:

```sh
pnpm --filter @everlast-lm/worker typecheck
pnpm --filter @everlast-lm/worker test
```

Integration tests require the local PostgreSQL + pgvector container (`pnpm db:test:up` and `TEST_DATABASE_URL`).

## Related documents

- [Render job](../render/README.md)
- [Studio engine (`@everlast-lm/studio`)](../../packages/studio/README.md)
- [Database layer (`@everlast-lm/db`)](../../packages/db/README.md)
- [Cloud adapters (`@everlast-lm/cloud`)](../../packages/cloud/README.md)
- [Infrastructure guide](../../infra/README.md)
