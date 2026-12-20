# Implementation Plan: Observability & Telemetry (Package 4.5.7)

**Branch**: `021-observability-telemetry` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)
**Package Source**: `spec/requirements/v4.5/package_4_5_7_observability_telemetry.md`
**SRS IDs in Scope**: `NFR-OBS-01`, `NFR-OBS-02`, `NFR-OBS-03`, `NFR-OBS-04`, `NFR-OBS-05`; cross-cutting `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01`, `FR-PL-01`, `FR-PL-03`, `FR-WM-04`, `FR-WM-07`, `C-02`, `C-03` (unchanged) | **Release Gate**: `Gate v4.5` (#5)
**Input**: Feature specification from `specs/021-observability-telemetry/spec.md`

## Summary

Add correlated traces, metrics and logs to `apps/api` and `apps/worker` (structured logs only for `apps/render`) as
decided in `D28` / ADR-001. A new shared package `@everlast-lm/telemetry` owns the OpenTelemetry bootstrap (preloaded
with `node --import`), the content-free export filter, the Google Cloud service classifier, the GenAI token recorder,
notebook usage recording and the structured JSON logger; Weaver generates its names, enums, helpers and attribute
allowlist from `telemetry/registry/` together with `docs/TELEMETRY_CATALOG.md`. A pinned `otelcol-google:0.166.0`
sidecar on each Cloud Run service forwards OTLP to the Telemetry API and derives request/error/duration histograms
with exemplars (`spanmetrics`). OpenTofu adds the sidecars, IAM, APIs, EU trace and log buckets and one dashboard for
`dev`. CI gains a `telemetry` job (registry check, drift, diff, live-check, collector config validation). Research:
[research.md](research.md) R1–R15.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node.js 26; `apps/api` compiled with `tsc` (source maps on); workspace
packages and `apps/worker` run as TypeScript through Node 26 type stripping (`D26`).
**Primary Dependencies**: existing NestJS 12, `@google/adk` 2.5.0, `@google/genai` 3.6, `pg`/Kysely. New (recorded in
`D28`): `@opentelemetry/api` 1.10, `sdk-trace-node`/`sdk-metrics`/`resources`/`core` 2.12, OTLP trace/metric
exporters 0.223 (HTTP for the sidecar, gRPC for the live-check job), `@opentelemetry/instrumentation` with
`undici`, `http`, `pg`, `express`, `nestjs-core` instrumentations, `semantic-conventions` 1.43 — aligned with the
versions ADK already installs (R5). Tooling only: OpenTelemetry Weaver v0.29.0 (Docker, pinned digest),
`otelcol-google:0.166.0` (pinned digest) for config validation.
**Storage**: No application schema change. Job payloads (`jobs.payload jsonb`, `Record<string, string>`) gain an optional `traceparent` key (R10).
Telemetry lives in Cloud Trace (`_Trace` observability bucket, `europe-west4`), a new EU log bucket with Log
Analytics, and Cloud Monitoring (global; approved exception) — R4.
**Authentication & Residency**: Keyless service accounts; the sidecar uses `googleclientauth`. EU per R4; region-map
exception for Cloud Monitoring time series (content-free) per `D28`.
**Testing**: Vitest unit and PostgreSQL integration tests with an in-memory span/metric exporter harness and an OTLP
JSON receiver for child-process tests (`@everlast-lm/testkit/telemetry`; production imports are blocked by
`no-production-testkit`); Node test runner for scripts; Weaver live-check in CI; `otelcol-google validate`
in Docker for both rendered collector configs; OpenTofu `tftest` for the compute, IAM, logging and project-services
modules. No cloud access in any automated test.
**Execution Model**: Unchanged. Grounded chat stays an ADK `LlmAgent` loop (its built-in spans are reused, R6);
ingestion and Studio stay deterministic pipelines. Telemetry is passive and never alters control flow (FR-031).
**Performance Goals**: No new latency targets. Bounds: shutdown flush ≤ 5 s inside the 10 s `SIGTERM` window; worker
end-of-task flush ≤ 5 s; metric export interval 60 s (`api`), on flush (`worker`). `pnpm check:kpi-sanity --
--include-specs`: 0 failures (R15).
**Constraints**: Content-free telemetry (`NFR-SEC-01`, FR-030); cardinality rules (FR-032; spanmetrics limit 500);
sampling 100 % parent-based (FR-011); Owner-only (`v4.5`); `dev` only.
**Within-Release Prerequisites**: Packages 4.5.1–4.5.5 merged into `release/v4.5` (this branch starts from `23a0d15`).
The 4.5.5 cut-over (deploy, Gate v4.5 live evaluation, merge into `main`) runs after this package merges (`D28`).

## Constitution Check (`CC-01`..`CC-09`)

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Every spec requirement cites `NFR-OBS-01..05` or `NFR-SEC-01`; scope addition recorded before planning as SRS §4.4/§5.3/§5.4 amendment, `D28`, package card and ADR-001 adoption record. Plan refinements (R2 backend switch, R3 worker flush, R7 token metrics, R8 allowlist, R10 outbox propagation, R12 env-var config) are flowed back to spec, card and `D28` in this plan stage (see "Flow-back" below). |
| `CC-02` | **II. Test-First** | PASS | PASS | Tasks will order failing tests first for every FR/SC: instrumentation spike test (R5), span-tree, redaction, collector-outage, host-coverage, token, route, usage and governance negative cases; collector `validate` and `tftest` before infra code. |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | No source reads added. Telemetry wraps existing `C-02` calls without changing scope or snapshot logic; usage events are emitted after the owning workflow succeeded. |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | No change to citation validation or publication. Telemetry must not become a leakage channel: R8 allowlist + redaction test (SC-002) cover prompts, chunks, answers, titles, file names, URLs. |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | `C-01..C-03` untouched. Job payloads (not C-contracts) gain one optional `traceparent` key. No new `LlmAgent`. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | Branch from current `release/v4.5` after 4.5.5 merged (PR #237); merges back into `release/v4.5`; the cut-over waits for it (`D28`, README prerequisites row). No deferred items touched. |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Authorization unchanged; rejected actions are not counted (FR-025). `NFR-SEC-01` extended to telemetry (FR-030, R6, R8). EU: traces `europe-west4`, logs `europe-west4` bucket; Cloud Monitoring global under the owner-approved content-free exception (`D28`, region map). Least privilege: `roles/telemetry.writer` only (R14). |
| `CC-08` | **Platform & Cost** | PASS | PASS | New runtime libraries, the collector sidecar and Weaver are recorded in `D28`; no new datastore or service; sidecar scales to zero with its service; `worker` stays on request-based billing (R3). New APIs (`telemetry`, `observability`) approved by the owner for `dev` (`D28`). KPI sanity: 0 failures (R15). |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS (initial) | PASS (design) | Boundary inventory below. New package exposes explicit entries; no shared→app edges; usage events owned by service workflows. Automated checks: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` available and run at tasks/implement/converge; results recorded then. |

## Architecture Boundary Evidence (mandatory; CC-09)

Follow `docs/agent-architecture-guardrails.md`. Owner of every row: project owner (single developer).

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `NFR-OBS-01..05` | `packages/telemetry/src/index.ts` (new `@everlast-lm/telemetry`) | Contract + adapter: vendor-neutral API surface (tracer/meter access, `withGenAiSpan`, `runWithTelemetryContext`, `recordUsage`, `writeLogEntry`, Google service classifier, generated names) | `.` entry only; depends on `@opentelemetry/api` and `./generated` | Consumers: `packages/cloud`, `packages/studio`, `packages/db`, `apps/api`, `apps/worker`, `apps/render`. Depends on no workspace package. Browser code (`apps/web`) must not import it | — | `packages/telemetry/test/*.test.ts` (classifier, logger fields, usage helpers, token processor) |
| `NFR-OBS-01` | `packages/telemetry/src/register.ts` | Adapter/bootstrap: starts SDK, instrumentations, exporters, filter, shutdown/flush hooks; forces GenAI content capture off | `./register` entry (side-effect preload) and `startTelemetry`, `forceFlushTelemetry`, `shutdownTelemetry` from `./sdk` | Loaded only by process entry points via `node --import` (`apps/api` Dockerfile/start script, `scripts/start.mjs` for `worker`); no library imports it | `apps/api/Dockerfile` `CMD`, `scripts/start.mjs` | `apps/api/test/telemetry/*.integration.test.ts`, `apps/worker/test/telemetry.integration.test.ts` (span trees, outage) |
| `NFR-OBS-05`, FR-029 | `scripts/telemetry.mjs` (root CI tooling) | Run commands without writing empty input and report failed input delivery | Existing `runProcess` | Root CLI and script tests only, Node child processes | CLI entry in `scripts/telemetry.mjs` | `scripts/test/telemetry-tooling.test.mjs` exercises fast exits, explicit input, interrupted writes and nonzero exit codes |
| `NFR-OBS-05`, FR-029 | `scripts/telemetry.mjs` (root CI tooling) | Compare a private temporary registry as its owner, preserving read-only diff mounts | Existing `runTelemetryCli` | Root CLI and script tests only, existing Node, Git, tar and pinned Weaver dependencies | CLI entry in `scripts/telemetry.mjs` | `scripts/test/telemetry-tooling.test.mjs` verifies UID/GID and mount access, plus real registry diff against the release base |
| `NFR-OBS-05` | `packages/telemetry/src/generated/**` (Weaver output), `telemetry/registry/**`, `telemetry/templates/**` | Contract: signal names, enums, typed record helpers, attribute allowlist | Re-exported through `.`; never hand-edited | Only `packages/telemetry` imports `./generated` directly | — | CI `telemetry` job (check, drift, diff, live-check); `scripts/test/telemetry-literals.test.mjs` |
| `NFR-OBS-01..05` (tests) | `packages/testkit/src/telemetry.ts` | Harness: in-memory span/metric exporters, log-line capture, OTLP JSON receiver for child-process tests | `./telemetry` entry of `@everlast-lm/testkit` | Test files only; production imports fail `no-production-testkit` | — | `pnpm check:architecture` |
| `NFR-OBS-01` | `apps/api/src/telemetry/` (`nest-logger.ts`, `route.interceptor.ts`, `telemetry.module.ts`) | Transport: NestJS `LoggerService` adapter, `http.route` on server span, `unmatched` route in error filter | Module-local; `TelemetryModule` registered in `app.module.ts` | Depends on `@everlast-lm/telemetry` | `apps/api/src/bootstrap.ts` (`logger:` option), `app.module.ts` | `apps/api/test/telemetry/http-route.integration.test.ts` |
| `NFR-OBS-04` | `apps/api/src/{notebooks,sources,chat,notes,studio}/*.service.ts` | Workflow: emit usage after the owning use case succeeded (create/open/delete notebook, add/remove source, chat turn outcome, note saved, Studio requested) | Existing services; call `recordUsage` | Services only — controllers, guards and repositories must not emit usage | Existing modules | `apps/api/test/telemetry/usage.integration.test.ts` (each action + rejected action) |
| `NFR-OBS-04`, `C-03` | `packages/studio/src/runner.ts` | Workflow: emit Studio finished (completed/failed/cancelled) at the terminal transition | Existing runner | Calls `recordUsage` | `apps/worker/src/server.ts` | `packages/studio/test/runner-usage.integration.test.ts` |
| `NFR-OBS-02` | `packages/cloud/src/{structured-generation,embeddings,topic-emoji,log}.ts`, `packages/studio/src/reports/vertex-model.ts` | Adapter: wrap direct `@google/genai` calls in `withGenAiSpan` (provider, model, operation, usage attributes); `logFailure` writes through `writeLogEntry` | Existing exports unchanged | Depend on `@everlast-lm/telemetry` | Existing factories | `packages/cloud/test/genai-telemetry.test.ts`; existing `log.test.ts` extended |
| `NFR-OBS-02` | `apps/api/src/chat/model.ts` | Adapter: ADK runner calls inside `runWithTelemetryContext` — `generate` with feature `chat`, `correctCode` with feature `code_execution`; no wrapper span (ADK spans reused, R6) | Existing | — | `chat.module.ts` | `apps/api/test/telemetry/chat-trace.integration.test.ts` |
| `NFR-OBS-01` (R10) | `packages/db/src/jobs.ts` (single `INSERT INTO jobs` site); `apps/worker/src/jobs.ts`; `apps/worker/src/ingestion/render-client.ts`; `apps/render/src/main.ts` | Adapter: write `traceparent` into the job payload; worker job span as child; pass `traceparent` to render; render logs carry it | Payload gains optional `traceparent` key | `packages/db` → `packages/telemetry` (new, allowed) | `apps/worker/src/server.ts` | `apps/worker/test/telemetry-propagation.integration.test.ts` |
| `NFR-OBS-01` (R3) | `apps/worker/src/server.ts` | Transport: server span for `/tasks/drain`; `forceFlushTelemetry()` before response; health probe untraced | Existing `createWorkerHandler` | Depends on `@everlast-lm/telemetry/sdk` flush export | `scripts/start.mjs` | `apps/worker/test/telemetry.integration.test.ts` |
| NFR-OBS-01, NFR-SEC-01, FR-033/035 | `infra/modules/observability/main.tf` | Require europe-west4 on planned and imported trace storage and on log storage before compute | Existing region and resource locations | No new module edges | `infra/stacks/v1_foundation/main.tf` | `tests/storage.tftest.hcl` positive and rejected plans, owner verifies location before import |
| `NFR-OBS-01/02`, `NFR-SEC-01` | `packages/telemetry/src/context.ts` and `sdk.ts` (telemetry) | Parse caller frames and trim endpoint separators with bounded scans | Existing `captureCodeLocation` and `createExporters` | Existing server callers through `.` and `./sdk`. No dependency change | Existing SDK preload and in-memory harness | `packages/telemetry/test/{context,sdk}.test.ts` and `apps/api/test/telemetry/gcp-client-spans.integration.test.ts` (frame parsing, OTLP paths and exact Google domain boundary) |
| `D28`, FR-033 | `infra/modules/compute`, `infra/modules/iam_identity`, `infra/modules/project_services`, new `infra/modules/observability` | IaC: sidecars, env-var config, probes, IAM, APIs, `_Trace` bucket, EU log bucket + sink + exclusion, dashboard | Module variables/outputs | `infra/stacks/v1_foundation` wires modules | `infra/environments/dev/main.tf` | `infra/modules/*/tests/*.tftest.hcl` |

- **Workflow ownership**: Authorization, transactions, quota reservation, dispatch, cancellation, publication and
  restart sweeps (`D16`) stay with their current owners; telemetry only observes. Usage counters are written by the
  service that owns the use case, after the transaction committed (so rollbacks and rejected requests never count).
  Token recording has exactly one owner (`GenAiTokenSpanProcessor`).
- **Simple CRUD rationale**: none added.
- **Dependency review**: new edges `packages/{cloud,studio,db}` → `packages/telemetry` and
  `apps/{api,worker,render}` → `packages/telemetry` (shared→shared and app→shared: allowed). No app→app, no
  shared→app, no cycle (`packages/telemetry` imports no workspace package). New package manifest declares `.`,
  `./register`, `./sdk` exports; the test harness is a new `./telemetry` entry of `@everlast-lm/testkit`, which adds the
  test-only edge `packages/testkit` → `packages/telemetry` (`./sdk`; production code never imports testkit). To be
  rechecked with `pnpm check:architecture` on the final diff (T002–T021: 0 findings, 2026-12-15). US1 (T022–T037)
  realises the planned edges `packages/{cloud,studio,db}` and `apps/render` → `packages/telemetry` (`.` only);
  `apps/{api,worker}` also import `./sdk` from their composition roots (`TelemetryModule`, worker `startWorker`) for
  flush and shutdown. Ad-hoc `console.*` JSON lines in `apps/{api,worker}` and `packages/{cloud,studio}` now go
  through `writeLogEntry` (FR-006); behaviour evidence: the migrated log tests keep every assertion, including the
  negative content checks, on the captured stdout/stderr lines. US2 (T038–T048) adds no new production edge:
  `packages/{cloud,studio}` and `apps/{api,worker}` import more `.` exports of `packages/telemetry`
  (`withGenAiSpan`, `geminiUsage`, `geminiEmbeddingUsage`, `runWithFeature`, `runWithTelemetryContext`), and the
  classifier lives inside `packages/telemetry` (`gcp-services.ts`, applied only in the SDK's instrumentation hooks).
  Test-only additions: `@everlast-lm/testkit` gains the `./google-double` export (an HTTP double for every Google host,
  with `undici` pinned to Node's bundled major) and `packages/cloud` gains the `@everlast-lm/testkit` dev dependency.
  `packages/telemetry` still imports no workspace package, so its token test wires in-memory exporters itself.
  Behaviour evidence: one owner for token metrics (`GenAiTokenSpanProcessor`, counting inference and embedding spans
  only); the shared clients fix the feature of their own methods (`runWithFeature`) while services and the Studio
  runner set notebook and user (`runWithTelemetryContext`); no workflow, transaction or authorization moved. US3
  (T049–T054) adds `setHttpRoute` to the `./sdk` export, called only by the worker's composition root
  (`apps/worker/src/server.ts`); the `unmatched` rule is one SDK hook, and no route, guard or error envelope changed.
  US4 (T055–T060) adds `recordUsage` to the `.` export and calls it only from the owning services
  (`apps/api/src/{notebooks,sources,chat,notes,studio}/*.service.ts`, plus `notes/note-usage.ts`) and the Studio
  runner, after the use case committed; controllers, guards and repositories emit nothing. The only adapter change is
  that `deleteSource` (`packages/db/src/source-sync.ts`) returns the locked row's `media_type` in its result; the
  transaction, lock and deletion outbox are unchanged. Behaviour evidence: T056 asserts exactly one event per action
  and zero for a rejected, replayed or failed admission; T057 asserts one `studio.finished` per runner transition.
  US5 (T061–T066) adds no production edge: `packages/telemetry` now uses the generated `ATTR_*`/`EVENT_*` constants
  for every name it sets, and the root-owned tooling grows `scripts/check-telemetry-literals.mjs` and the
  `live-check` command in `scripts/telemetry.mjs`. The test-only `@everlast-lm/testkit` reader exports its last
  metrics when the SDK shuts down. T065 adds one explicit export, `AllowlistSpanExporter` from `./sdk`, which only the
  testkit uses, so live-check receives raw spans while its in-memory copy stays filtered; the production pipeline is
  unchanged. Behaviour evidence: the literal check and the live-check run pass on the actual tree (15,612 sample
  entities, 0 violations), and the three negative cases fail by name (`validation.md`); no runtime behaviour changed.
  US6 (T067–T078) changes no application or package source: the collector sidecar, IAM roles, APIs and the new
  `infra/modules/observability` are OpenTofu, wired as defaulted pass-through variables (`otel_enabled`,
  `otel_metrics_backend`) from `infra/environments/*` through `infra/stacks/v1_foundation`; the applications only read
  the standard `OTEL_*` environment the module sets. The root-owned `scripts/telemetry.mjs` gains two Weaver dashboard
  targets (template `telemetry/templates/registry/dashboard`). Behaviour evidence: the mocked `tofu test` suites
  (compute 13, iam_identity 7, project_services 2, observability 4, dev 24) assert the ingress container stays first,
  `D16` CPU allocation is unchanged, the worker exports synchronously, only the derived metrics switch backend, and
  `otel_enabled = false` removes every sidecar and `OTEL_*` variable; `pnpm telemetry:collector-validate` passes all
  four template variants.
- **Legacy exceptions**: none used or added.
- **Final recheck (T081, 2026-12-15)**: automated: `pnpm test:architecture` (72), `pnpm check:architecture` (0 findings,
  0 legacy exceptions) and `pnpm check:architecture-artifacts` (0 findings) pass on the final tree. Manual: no shared →
  app edge added (only the pre-existing `packages/evals` harness), testkit stays test-only, `packages/telemetry` imports
  no workspace package, usage is emitted only by the owning services and the Studio runner, and token recording has one
  owner. Details: `validation.md` ("Architecture boundary recheck").
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` are
  available (D21/D25); results are recorded at tasks/implement/converge, separately from manual review.

## Flow-back (CC-01)

Plan decisions that refine upstream text, applied in this stage:
- Spec: FR-003 (outbox propagation), FR-013/FR-019 (bucket set, export cadence per service), FR-015/FR-023 (two token
  metrics), FR-030 (allowlist), FR-033 (env-var config, startup-only probe on `worker`, backend switch).
- Package card: plan research items resolved (link to research); duties note the backend switch.
- `D28`: collector image pinned and verified; metrics backend switch; worker flush; EU buckets; IAM without
  `serviceUsageConsumer`; env-var config.
- ADR-001 adoption record: corrections table rows updated from "unverified" to the R1/R2 results.

Implementation flow-back (T080, 2026-12-15): `D28` gains an implementation record (start-up preload, token metrics,
final `everlast.feature` list, classifier additions, governance and harness mode, collector pipelines, IAM and storage
details, exemplar check); the ADR-001 adoption record lists the departures from its body; the package card records the
outcome; spec FR-033, US6 scenario 2 and the contracts carry the T071–T075 changes. SRS §4.4 is unchanged (no limit
changed).

## Amendment 2026-12-15: development content mode (`DEV-10`, `D29`)

Owner decision after implementation (spec Clarifications 5–9, FR-036–FR-041, SC-010). Every place that removes content
from logs, spans or span events switches with one static content mode. `redacted` (default) keeps today's behaviour
byte for byte; `full` is allowed on `dev` only and blocks every production release (SRS §5.4, `DEV-10`).

### Redaction inventory and full-mode behaviour

Every switched code path carries a `DEV-10 R<n>` marker so the exit (FR-041) is one grep.

| ID | Location | `redacted` (unchanged) | `full` |
| :- | :- | :- | :- |
| R1 | `packages/telemetry/src/filter.ts` | allowlist, no status message, frame-only stack, Google `server.address` only, no link attributes | all attributes, status message and link attributes exported; strings credential-masked and capped |
| R2 | `packages/telemetry/src/sdk.ts` (content capture) | GenAI capture forced `NO_CONTENT` | `SPAN_ONLY` (ADK 2.5 reads it per run; run config still ignored) |
| R3 | `packages/telemetry/src/genai.ts` (`withGenAiSpan`) | `error.type` only | plus exception event, status message, `gen_ai.input.messages` / `gen_ai.output.messages` (request contents and response candidates) |
| R4 | `packages/telemetry/src/jobs.ts` (`withJobSpan`) | error class only | plus exception event and status message |
| R5 | `apps/api/src/common/error-envelope.ts` (request span) | nothing on the span | exception event on the active request span |
| R6 | `packages/telemetry/src/sdk.ts` (`pg`) | no parameter values | unchanged by owner decision (Clarification 8) |
| R7 | `packages/telemetry/src/logger.ts` | message ≤ 500, primitive context with lowercase keys | message and each field ≤ 16 KiB, objects and arrays kept, any identifier key, credentials masked |
| R8 | `packages/cloud/src/log.ts` (`logFailure`) | message policy, frame-only stack, one cause level | full message, full stack, cause chain, own properties; the `messages` policy is ignored |
| R9 | 15 `logFailure(..., { messages: "none" })` call sites | messages `null` | covered by R8, no call-site change |
| R10 | `apps/api/src/telemetry/nest-logger.ts` | `"Unhandled error"` + frames; Error → name; objects → type | message, full stack, serialized objects and extra parameters |
| R11 | `apps/api/src/common/error-envelope.ts` | 4xx, body-parser and `ServiceUnavailable` not logged | logged (INFO for 4xx, WARNING for `ServiceUnavailable`) with full detail |
| R12 | `packages/cloud/src/structured-generation.ts` | upstream message removed for private caches; rejected output length only | upstream message always, rejected output text, original error as `cause` |
| R13 | `packages/studio/src/reports/vertex-model.ts` | reason and status | plus full error detail; original error as `cause` of `ReportGenerationError` |
| R14 | `apps/worker/src/ingestion/drive.ts` | error name | full error detail |
| R15 | `apps/render/src/main.ts` | no message (converter stderr), no object names | message via R8, input and output object names |
| R16 | `packages/telemetry/src/sdk.ts` (export failure) | code or class | plus message |
| R17 | wrapper errors | upstream detail dropped | `StructuredGenerationError` and `ReportGenerationError` keep `cause`; `NoteSourceIngestionError` needs none (the original is logged in full at `note-sources.ts:140`) |
| R18 | usage events and metrics | IDs and enums only | unchanged: metric labels stay content-free (FR-039, `D28` global Monitoring exception) |

### Design

- `packages/telemetry/src/content-mode.ts` reads `EVERLAST_TELEMETRY_CONTENT` once at module load into the frozen
  `TELEMETRY_CONTENT_MODE`; there is no setter (FR-037). It also owns the 16 KiB cap, credential masking (key names
  and value patterns: bearer tokens, OAuth `code`/token parameters, `client_secret`, `key`, signed-URL signatures),
  `describeError` (name, message, code, status, stack, cause chain up to 5 levels, own properties) and the start-up
  warning. Spans get exceptions through `recordFullException`, a no-op in `redacted`.
- Implementation flow-back (security review of `565651a`, FR-038): the text masker applies the key rule
  (`isCredentialKey`) to `"key": "value"` members in JSON text, so text and object masking cover the same keys
  (`cookie`, `x-goog-api-key`, camel-case tokens). It also masks credential header lines (`Cookie`, `Set-Cookie`,
  `x-goog-api-key`, `x-api-key`, non-Bearer `Authorization`), form parameters at the start of text or a line
  (`code=`, `assertion=`, `client_assertion=`) and bare JWT, `ya29.`, `1//` and `AIza…` tokens. The Nest logger
  (R10) serializes objects through `maskCredentials`, which is also cycle-safe. Second review (`db10a9a`):
  well-known credential headers are masked to the end of the line whatever the scheme (`Digest`, `Negotiate`, …);
  any `Name: value` header line and any quoted `key: 'value'` member in object dumps is masked when the name passes
  `isCredentialKey` (`X-Auth-Token`, `clientSecret`). Third review (`4c816c2`, ReDoS): `maskCredentialText` masks and
  caps in one step and scans only the first 16 KiB + 4096 characters; header-line indentation and separators stay on
  one line, and quoted member values stop at the first quote and at 4096 characters. Fourth review (`76ca4bb`):
  named values (credential header lines, well-known headers, `key: 'value'` / `"key": "value"` / `key=value`
  members) are masked by a linear scanner instead of value regexes: a quoted value ends at its own closing quote
  (other quotes inside are kept in the value), an unterminated one is masked to the end of the line or of the scanned
  text, a value indented on the next line is masked, and PEM private keys are masked. Fifth review (`e15d16e`): the
  scheme and token rules run before the named-value scan, and an unquoted value that starts with an auth scheme
  (`Bearer`, `Digest`, `Token`, …) is masked to the end of the line. Sixth review (`d107be0`): the scan skips a value
  only when it is just the placeholder, so a value whose first token the token rules already masked is masked whole.
- `startTelemetry` sets an SDK attribute value limit of 16 KiB in `full` only and adds the resource attribute
  `everlast.telemetry.content_mode` (declared in the registry, allowlisted in both modes). Full-only GenAI message
  attributes are declared in a registry group outside the allowlist (like `registry.everlast.dropped`).
- `TELEMETRY_ATTRIBUTE_FILTER=off` stays a separate CI-only knob for Weaver live-check (raw spans, no masking); folding it
  into the content mode would turn the five live-check tests into full-mode runs. Recorded as a refinement of the
  2026-12-15 proposal.
- Infrastructure: `telemetry_content_mode` (`redacted` | `full`) in `infra/modules/compute` and the `v1_foundation`
  stack, set as `EVERLAST_TELEMETRY_CONTENT` on `api`, `worker` and the `render` job; a precondition on the `api`
  service fails the plan for `full` outside `dev` (FR-040). `infra/environments/dev` defaults to `full`; `staging` and
  `prod` do not pass it.
- Tests: a Vitest project `unit-full` runs `*.full.test.ts` with `EVERLAST_TELEMETRY_CONTENT=full`; the `unit` and
  `integration` projects exclude them and keep proving the `redacted` behaviour unchanged (SC-010).

### Constitution and boundary check (amendment)

- `CC-01`: `DEV-10`, `D29`, SRS §4.4/§5.4/§5.5, package card and FR-036–FR-041 recorded before code. `CC-02`: the
  full-mode tests and the `tofu test` cases are written first and observed failing. `CC-07`: the constitution's
  `NFR-SEC-01` clauses (enterprise no-training endpoints) are unaffected; the deviation concerns SRS §4.4 only and is
  bounded to `dev` with credentials masked; residency holds (content only in `europe-west4` logs and traces).
  `CC-08`: more log and trace volume on `dev` only, usage-billed, no fixed cost (`D24`).
- `CC-09`: no new workspace edge. New public exports of `@everlast-lm/telemetry` (`.`): `TELEMETRY_CONTENT_MODE`,
  `TelemetryContentMode`, `describeError`, `maskCredentials`, `recordActiveSpanException`, `fullContentCause`;
  consumers `packages/{cloud,studio}`, `apps/{api,worker,render}` (existing edges). Workflow ownership unchanged:
  logging stays at the existing failure sites; the error filter only adds a span event.

## Project Structure

### Documentation (this feature)

```text
specs/021-observability-telemetry/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── telemetry-signals.md        # signal catalogue contract (names, instruments, attributes, sources)
│   ├── log-entry.schema.json       # structured log line contract
│   ├── collector-config.md         # sidecar pipeline contract (both variants)
│   └── infrastructure.md           # OpenTofu variables, IAM, buckets, dashboard
├── checklists/requirements.md
└── tasks.md                        # /speckit-tasks
```

### Source Code (repository root)

```text
telemetry/
├── registry/                       # Weaver registry: manifest + everlast.*.yaml (NFR-OBS-05)
└── templates/                      # Weaver templates: ts/ (generated code), markdown/ (catalog)

packages/telemetry/                 # NEW @everlast-lm/telemetry
├── package.json                    # exports: ".", "./register", "./sdk"
├── src/
│   ├── index.ts                    # API surface (no SDK)
│   ├── context.ts                  # runWithTelemetryContext (feature, notebook, user, code location)
│   ├── genai.ts                    # withGenAiSpan + GenAiTokenSpanProcessor
│   ├── gcp-services.ts             # host/path → gcp.client.service, everlast.gcp.operation
│   ├── usage.ts                    # recordUsage → counter + log event
│   ├── logger.ts                   # writeLogEntry (trace fields, sourceLocation)
│   ├── filter.ts                   # allowlist span exporter wrapper
│   ├── sdk.ts                      # startTelemetry / forceFlushTelemetry / shutdownTelemetry
│   ├── register.ts                 # --import preload (iitm hook + startTelemetry)
│   └── generated/                  # Weaver output (do not edit)
└── test/

packages/testkit/src/telemetry.ts   # test harness (in-memory exporters, OTLP JSON receiver)
apps/api/src/telemetry/             # Nest logger adapter, route interceptor, module
apps/api/Dockerfile                 # CMD node --enable-source-maps --import @everlast-lm/telemetry/register …
apps/worker/src/server.ts           # drain span + flush
scripts/start.mjs                   # worker preload
apps/render/src/main.ts             # trace from env into log lines
packages/{cloud,studio,db}          # GenAI wrappers, Studio usage at terminal transitions, job payload traceparent key
infra/modules/{compute,iam_identity,project_services,observability}   # sidecar, IAM, APIs, buckets, dashboard
infra/modules/compute/otel/collector.yaml.tftpl
docs/TELEMETRY_CATALOG.md           # generated
docs/deploy-v4.5-cutover.md         # sidecar, IAM, API and verification steps
docs/gemini-model-region-map.md     # telemetry storage section
.github/workflows/ci.yml            # telemetry job
```

**Structure & File Ownership Decision**: This package owns `packages/telemetry/**`, `telemetry/**`,
`apps/api/src/telemetry/**`, `infra/modules/observability/**`, `infra/modules/compute/otel/**`,
`docs/TELEMETRY_CATALOG.md` and `specs/021-observability-telemetry/**`. It edits, in place and narrowly, the files
listed in the inventory above plus `pnpm-lock.yaml`, `vitest.config.ts`, the two Dockerfiles, CI workflows, runbook,
region map and the Gate v4.5 rows of `specs/020-active-learning-cutover/validation.md` (cut-over record). No migration
files.

## Complexity Tracking

| Gate / Decision | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `D28` / `CC-08` (new libraries, sidecar, Weaver) | Owner decision ADR-001; traces need an SDK, exemplars need the collector (`#5147`), governance needs Weaver | Logs-only (no waterfalls, weak histograms); in-process Google exporters (couples code, no exemplars) |
| R2 metrics backend switch | Telemetry API exemplar support undocumented | Committing to one path would risk an unpassable Gate #5c or a late rewrite |
| R10 `traceparent` key in job payloads | Outbox batching breaks header propagation | Cloud Tasks headers do not reach jobs; a new column is a schema change for no gain |

### Credential masking test data (2026-12-20, FR-038, NFR-SEC-01, DEV-10)

[021-observability-telemetry] T114 keeps the bare-token and trailing-value cases in
`packages/telemetry/test/content-mode.test.ts` with an explicitly synthetic repeated character
payload. A source scan found a provider-shaped literal before the edit and none after.
Manual CC-09 review by Codex against `76a5016` passes. Only the test harness owns this
fixture. Imports, public exports, runtime masking, workflows and C-01 through C-03 are unchanged.
No exception is needed. The unit and unit-full projects pass all 129 telemetry tests.

[021-observability-telemetry] T115 (FR-038, NFR-SEC-01) follows up on the
`prefer-template` failure in PR #268. Manual CC-09 review by Codex on 2026-12-20
against `53dbb07` confirms identical synthetic test data and no import, export,
production or workflow changes. Verify with full lint and typecheck in addition to
the telemetry projects and source scan.
