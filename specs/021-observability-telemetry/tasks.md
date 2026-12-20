---

description: "Task list for package 4.5.7 — Observability & Telemetry"
---

# Tasks: Observability & Telemetry (Package 4.5.7)

**Input**: Design documents from `specs/021-observability-telemetry/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`)
**Package Source**: `spec/requirements/v4.5/package_4_5_7_observability_telemetry.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `NFR-OBS-01..05`, `NFR-SEC-01`; unchanged and protected: `C-01..C-03`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-02` | **Release Gate**: `Gate v4.5` (#5; #1 regression)

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (no open clarification markers), `research.md` R1–R15, `data-model.md`, `contracts/`

**Tests**: MANDATORY (Constitution II / `CC-02`). Each story phase lists its spec-derived tests first; they must fail (`Red`) before the implementation tasks that follow (`Green → Refactor`). A runner that does not exist is reported `UNAVAILABLE`, never as passing.

**Organization**: One phase per user story (spec priorities). Qualify every reference outside this file as `[021-observability-telemetry] T001` (commits, PRs, issues, handoffs).

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path`

- **[P]**: parallel-safe (disjoint files, prerequisites done)
- **[Story]**: `[US1]`..`[US6]` from `spec.md`
- Every task cites at least one SRS ID or gate (`CC-01`)

## Conventions for all tasks

- Pure unit tests (no database, no child process) live in `packages/telemetry/test/` (covered by the `UNIT` glob added in T002) or are added to the `UNIT` list in `vitest.config.ts` by the task that creates them; `*.integration.test.ts` files under `apps/*/test/` run in the `integration` project (PostgreSQL via `TEST_DATABASE_URL`).
- Tests import the harness from `@everlast-lm/testkit/telemetry` only; production code must never import `@everlast-lm/testkit` (`no-production-testkit`).
- Application code uses the generated names and helpers from `@everlast-lm/telemetry`; hand-typed `everlast.*` / `gen_ai.*` string literals outside `packages/telemetry/src/generated/` fail T061.
- Every Google endpoint is a test double; no automated test touches Google Cloud or adds a paid run (SC-009, `D24`).
- Content-free rule (`NFR-SEC-01`, FR-030): never weaken a redaction or cardinality test to make it pass; fix the registry, the allowlist or the call site.

---

## Phase 1: Setup

**Purpose**: Baseline, package scaffolding, registry skeleton and tooling.

- [X] T001 Verify the baseline: branch `021-observability-telemetry` starts from `release/v4.5` @ `23a0d15` with packages 4.5.1–4.5.5 merged, `.specify/feature.json` points to `specs/021-observability-telemetry`; run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:scripts` and record the green baseline (`Gate v4.5` #1, SC-009) in a new `specs/021-observability-telemetry/validation.md`
- [X] T002 Scaffold `@everlast-lm/telemetry`: `packages/telemetry/package.json` (private, `"type": "module"`, exports `.` → `src/index.ts`, `./register` → `src/register.ts`, `./sdk` → `src/sdk.ts`, each with the `types`/`import`/`default` triple used by `packages/cloud`), `packages/telemetry/tsconfig.json` extending `tsconfig.base.json`, empty `src/index.ts`; pin dependencies to the versions ADK 2.5.0 already installs (research R5): `@opentelemetry/api` 1.10.x; `sdk-trace-node`, `sdk-trace-base`, `sdk-metrics`, `resources`, `core` 2.12.x; `exporter-trace-otlp-http`, `exporter-metrics-otlp-http`, `exporter-trace-otlp-grpc`, `exporter-metrics-otlp-grpc`, `instrumentation`, `instrumentation-http` 0.223.x; `instrumentation-undici`, `instrumentation-pg`, `instrumentation-express`, `instrumentation-nestjs-core` from the contrib release built against core 2.12; `semantic-conventions` 1.43.x; `import-in-the-middle`; run `pnpm install` and confirm with `pnpm why @opentelemetry/api` that one version resolves; add `"packages/telemetry/test/**/*.test.ts"` with a `specs/021` comment to the `UNIT` list in `vitest.config.ts` (`NFR-OBS-01`, `D28`) in `packages/telemetry/package.json`, `pnpm-lock.yaml`, `vitest.config.ts`
- [X] T003 [P] Add the child-process part of the test harness: `startOtlpJsonReceiver()` (HTTP server on an ephemeral `127.0.0.1` port accepting OTLP/HTTP JSON on `/v1/traces` and `/v1/metrics`, returning decoded spans with parent IDs, attributes, events, resource, and metric points) in `packages/testkit/src/telemetry.ts` and a new `./telemetry` export in `packages/testkit/package.json` (`NFR-OBS-01`, `CC-02`)
- [X] T004 [P] Create the registry skeleton: `telemetry/registry/registry_manifest.yaml` (name `everlast`, dependencies on `semantic-conventions` `v1.45.0` `model/` and `semantic-conventions-genai` `v0.1.0`), empty `telemetry/registry/everlast.yaml`, template roots `telemetry/templates/registry/typescript/weaver.yaml` and `telemetry/templates/registry/markdown/weaver.yaml` (`NFR-OBS-05`, research R13)
- [X] T005 [P] Write the tooling test (Red) in `scripts/test/telemetry-tooling.test.mjs` and add it to `test:scripts` in `package.json` (`NFR-OBS-05`, FR-028, FR-029, edge case "Governance tool missing"). With a stubbed process runner, `scripts/telemetry.mjs`:
  - builds the expected Docker commands for `check`, `generate`, `diff <base-ref>` and `collector-validate`, with the Weaver `v0.29.0` image and the `otelcol-google` image pinned by digest;
  - prints `UNAVAILABLE: docker not found` and exits non-zero when Docker is missing;
  - fails, printing the diff, when `diff` reports a removed or renamed signal, or a changed unit or instrument, without `deprecated`.
- [X] T006 Implement `scripts/telemetry.mjs` with subcommands `check`, `generate`, `diff <base-ref>` and `collector-validate` (Weaver `v0.29.0` by digest — resolve and record the digest in the script; `otelcol-google@sha256:0636f9e9…916f8` from research R1; `live-check` follows in T063), and add `telemetry:check|generate|diff|live-check|collector-validate` scripts to the root `package.json` (`NFR-OBS-05`, FR-028, FR-029) in `scripts/telemetry.mjs`, `package.json` (T005 green)

---

## Phase 2: Foundational (blocking)

**Purpose**: Instrumentation spike, generated names, SDK bootstrap, export filter, telemetry context, entry points. No user story starts before this checkpoint.

### Tests (write first, observe Red)

- [X] T007 Write the R5 instrumentation spike test (`NFR-OBS-01`, FR-001, FR-004, research R5) in `apps/api/test/telemetry/instrumentation-spike.integration.test.ts` with fixture `packages/telemetry/test/fixtures/spike-app.ts`:
  - **Case A (type-stripped TS, like `worker`)**: spawn `node --import <register specifier> packages/telemetry/test/fixtures/spike-app.ts` (a `node:http` server that runs one `pg` query on `TEST_DATABASE_URL` and one `fetch` to a local double per request), with `OTEL_EXPORTER_OTLP_ENDPOINT` set to the T003 receiver and `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`. Assert one trace with a SERVER span, a `pg` CLIENT span and an `undici` CLIENT span.
  - **Case B (compiled NestJS, like `api`)**: spawn `node --enable-source-maps --import <register specifier> scripts/serve-api.mjs` with the environment `playwright.config.ts` gives the API web server. Assert a SERVER span carrying a NestJS/express route and `pg` CLIENT spans for one public request.
  - **Case C (in-process)**: in a Vitest worker, start telemetry before importing `pg` and `node:http`, and record whether auto-instrumentation produces spans.
  - **Case D (entry-point wiring)**: parse the `CMD` of `apps/api/Dockerfile` and the root `Dockerfile` and assert that `--import <register specifier>` precedes the entry script and that `api` also passes `--enable-source-maps` (Red until T020).
  - Try both specifiers (`@everlast-lm/telemetry/register` and `./packages/telemetry/src/register.ts`).
  - The outcome decides the register specifier and the harness mode for the later span-tree tests (in-process vs child process).
- [X] T008 [P] Write the generated-artefact test (`NFR-OBS-05`, FR-026, FR-027, FR-030) in `packages/telemetry/test/generated.test.ts`. It asserts:
  - Generated enums equal `data-model.md` exactly:
    - `everlast.action`: `notebook.created`, `notebook.opened`, `notebook.deleted`, `source.added`, `source.removed`, `chat.turn`, `note.saved`, `studio.requested`, `studio.finished`.
    - `everlast.outcome`: `none`, `answered`, `refused`, `failed`, `completed`, `cancelled`.
    - `everlast.token.kind`: `input`, `output`, `cache_read_input`, `reasoning_output`.
    - `everlast.job.kind`: `ingest`, `sync`, `cleanup`, `studio`.
    - The `gcp.client.service` values of research R9.
    - The `everlast.feature` list fixed in T013.
  - M3 `gen_ai.client.inference.operation.{input,output}_tokens` and `gen_ai.client.embeddings.operation.input_tokens` are Histograms with unit `{token}` (semconv-genai v0.1.0; flow-back from T013).
  - M4 `everlast.genai.token.usage` is a Counter with unit `{token}`.
  - M5 `everlast.notebook.actions` is a Counter with unit `{action}`.
  - The attribute allowlist contains every span attribute listed in `data-model.md` and none of the "Forbidden content" names in `contracts/telemetry-signals.md`.
- [X] T009 [P] Write the export-filter test (`NFR-SEC-01`, FR-018, FR-030, research R8) in `packages/telemetry/test/filter.test.ts`. It asserts:
  - Undeclared span, event and resource attributes are dropped.
  - `exception.message` is dropped. `exception.stacktrace` keeps frame lines only, with the header line removed.
  - `url.full`, `url.path`, `url.query`, `db.query.text`, `gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.tool.call.arguments` and `gen_ai.tool.call.result` are removed.
  - `server.address` is kept only for `*.googleapis.com`.
  - `TELEMETRY_ATTRIBUTE_FILTER=off` passes every attribute through.
- [X] T010 [P] Write the SDK behaviour test (FR-002, FR-010, FR-011, FR-019, `NFR-SEC-01`) in `packages/telemetry/test/sdk.test.ts`. It asserts:
  - (a) Without `OTEL_EXPORTER_OTLP_ENDPOINT` and without overrides, `startTelemetry` returns a no-op handle and registers no global provider.
  - (b) The sampler is parent-based always-on:
    - a sampled remote `traceparent` continues;
    - no parent starts a new sampled trace;
    - an unsampled parent stays unsampled.
  - (c) With `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=SPAN_ONLY`, startup forces `NO_CONTENT`, sets `ADK_TELEMETRY_IGNORE_RUN_CONFIG=true` and writes exactly one `WARNING` line.
  - (d) Inbound `/healthz` and `/readyz` requests create no span.
  - (e) `OTEL_EXPORTER_OTLP_PROTOCOL=grpc` selects the gRPC exporters.
  - (f) The periodic metric reader exports every 60,000 ms (FR-019).
- [X] T011 [P] Write the telemetry-context test (FR-005, research R7) in `packages/telemetry/test/context.test.ts`. It asserts:
  - `runWithTelemetryContext({ feature, notebookId, userId }, fn)` is visible in nested async work and does not leak to sibling work.
  - The captured `codeLocation` is the first stack frame outside `packages/telemetry` and `node_modules`: a repository-relative `.ts` path under `apps/` or `packages/`, plus line number and function name.
  - Under `--enable-source-maps`, a frame in `apps/api/dist` maps back to `apps/api/src/**/*.ts`.
- [X] T012 [P] Write the lifecycle test (FR-008, FR-009, FR-019) in `packages/telemetry/test/lifecycle.test.ts`. It asserts:
  - `forceFlushTelemetry()` and `shutdownTelemetry()` resolve within 5 s, even with a hanging exporter.
  - Buffered spans are exported on flush.
  - With a continuously failing exporter, at most one `WARNING` "telemetry export failed" line is written per 60 s (fake timers).
  - The span queue is bounded at 2,048 and drops beyond that.

### Implementation

- [X] T013 Declare the registry content in `telemetry/registry/everlast.yaml` and `telemetry/registry/everlast-library.yaml` (`NFR-OBS-05`, FR-026), following `data-model.md` and `contracts/telemetry-signals.md`:
  - `everlast.*` attributes, with the final `everlast.feature` list mapping every GenAI call site found in T047.
  - References to upstream `http.*`, `db.*`, `gen_ai.*`, `code.*`, `gcp.client.service`, `user.id` and `error.type`.
  - Spans S1–S6, metrics M1–M5 and the event `everlast.usage`.
  - Accepted library signals (ADK `gen_ai.invoke_agent.duration`, `gen_ai.execute_tool.duration`, …).
  - For each signal, a `note` giving its source (`sdk`/`collector`/`library`) and a Google Cloud query.
  - Done when `pnpm telemetry:check` passes.
- [X] T014 Write Weaver templates under `telemetry/templates/registry/**` (`NFR-OBS-05`, FR-027) that generate:
  - `packages/telemetry/src/generated/{names,enums,helpers,allowlist}.ts`, headed "generated — do not edit";
  - `docs/TELEMETRY_CATALOG.md`: per signal its description, instrument, unit, attributes, source, storage location and queries, rendered for both `metrics_backend` values (research R2).
  - Run `pnpm telemetry:generate`; T008 turns green.
- [X] T015 Implement the allowlist span-exporter wrapper (FR-030, research R8) in `packages/telemetry/src/filter.ts` (T009 green)
- [X] T016 Implement `runWithTelemetryContext`, `getTelemetryContext` and `currentTraceparent()` on a dedicated `AsyncLocalStorage` (flow-back: works with telemetry off); never exported as baggage (FR-005, R10) in `packages/telemetry/src/context.ts` (T011 green)
- [X] T017 Implement `startTelemetry(options)`, `forceFlushTelemetry(timeoutMs = 5000)` and `shutdownTelemetry(timeoutMs = 5000)` (FR-001, FR-008–FR-011, FR-019) in `packages/telemetry/src/sdk.ts`. T010 and T012 turn green.
  - Options: `serviceName`, `serviceVersion`, and optional `spanExporter`/`metricReader` overrides for tests.
  - Resource: `service.name`, `service.version`, `deployment.environment.name`.
  - Sampler: `ParentBased(AlwaysOn)`.
  - Span pipeline: the filter wrapper, then a batch processor with `maxQueueSize` 2048.
  - Exporters: OTLP HTTP by default, gRPC when `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`, both to `OTEL_EXPORTER_OTLP_ENDPOINT`.
  - Metrics: a periodic metric reader every 60 s.
  - Propagation: the W3C trace-context propagator.
  - Instrumentations:
    - `undici`;
    - `http`, ignoring `/healthz` and `/readyz`;
    - `pg`, with no query text;
    - `express` and `nestjs-core`.
  - Export failures produce a throttled warning.
- [X] T018 Implement the `--import` preload in `packages/telemetry/src/register.ts` (FR-001, research R5, R6):
  - First force `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=NO_CONTENT` and `ADK_TELEMETRY_IGNORE_RUN_CONFIG=true`.
  - Then register the `import-in-the-middle` loader hook.
  - Then call `startTelemetry({ serviceName: process.env.OTEL_SERVICE_NAME })`.
  - T007 turns green. If it cannot, apply the R5 fallback: a Kysely query plugin in `packages/db` and manual server spans. Record the outcome, the specifier and the harness mode in `research.md` R5 (flow-back).
- [X] T019 Add `createInMemoryTelemetry()` (in-memory span exporter and metric reader through the `startTelemetry` overrides, with `spans()`, `metricPoints()` and `reset()`) and `captureLogLines()` (`NFR-OBS-01..04`, `CC-02`) in `packages/testkit/src/telemetry.ts`:
  - Use the harness mode decided by T007.
  - When `TELEMETRY_LIVE_CHECK=1`, also export over OTLP gRPC to `127.0.0.1:4317` (used by T063).
- [X] T020 Wire the process entry points (FR-001):
  - `apps/api/Dockerfile` CMD: `node --enable-source-maps --import <T007 specifier> apps/api/dist/main.js`.
  - Root `Dockerfile` (worker) CMD: `node --import <T007 specifier> scripts/start.mjs`.
  - Make sure both images contain `packages/telemetry` and its dependencies.
  - Give the local start scripts in `apps/api/package.json` and the root `package.json` the same flags.
- [X] T021 Define the public API in `packages/telemetry/src/index.ts` (CC-09):
  - Re-export the generated names, enums and helpers, plus `runWithTelemetryContext`, `currentTraceparent`, and tracer and meter accessors.
  - `.` must not import the SDK.
  - `packages/telemetry` imports no workspace package.

**Checkpoint**: T007–T012 green; spike outcome recorded; user stories may start.

---

## Phase 3: User Story 1 — Follow one request end to end (P1) 🎯 MVP

**Goal**: Connected traces with code locations and trace-correlated JSON logs for `api`, `worker` and `render`; telemetry is content-free and never changes behaviour (`NFR-OBS-01`, `NFR-SEC-01`).

**Independent Test**: In-memory/OTLP harness runs one chat turn, one ingestion (API → outbox → worker) and one Studio generation; span trees, code locations and log trace fields are asserted (SC-001–SC-003).

### Tests for User Story 1 (write first, observe Red) ⚠️

- [X] T022 [P] [US1] Write the logger test (FR-006, `NFR-SEC-01`) in `packages/telemetry/test/logger.test.ts`, checked against a Zod mirror of `contracts/log-entry.schema.json`:
  - Every entry is one JSON object per line.
  - `severity` is one of `DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`. `message` is at most 500 characters.
  - Inside an active span the entry carries:
    - `logging.googleapis.com/trace` = `projects/<GCP_PROJECT_ID>/traces/<32 hex>`;
    - `logging.googleapis.com/spanId` (16 hex);
    - `logging.googleapis.com/trace_sampled` (boolean).
  - `logging.googleapis.com/sourceLocation` is `{file, line, function}`; `file` matches `^(apps|packages|scripts)/[^ ]+\.(ts|mjs)$` and `line` is a digit string.
  - `ERROR` and `CRITICAL` go to stderr, all other severities to stdout.
  - Context values are string, number, boolean or null only; anything else is dropped.
- [X] T023 [P] [US1] Write the Nest logger adapter test (FR-007, FR-008) in `apps/api/test/telemetry/nest-logger.test.ts` and add it to the `UNIT` list:
  - `verbose` and `debug` map to `DEBUG`, `log` to `INFO`, `warn` to `WARNING`, `error` to `ERROR`, `fatal` to `CRITICAL`.
  - The Nest context string goes into `scope`.
  - `TelemetryModule.onApplicationShutdown` awaits `shutdownTelemetry()` (FR-008).
- [X] T024 [P] [US1] Extend `packages/cloud/test/log.test.ts` (FR-006, `NFR-SEC-01`):
  - `logFailure` writes through `writeLogEntry`.
  - It keeps the `messages: "all" | "none"` policy and frame-only stacks.
  - Inside an active span it adds the trace fields.
- [X] T025 [P] [US1] Write the chat-trace test (US1 scenarios 1–2, SC-001, FR-004, FR-005) in `apps/api/test/telemetry/chat-trace.integration.test.ts`. Run a chat turn on notebook N with explicit Ready sources and a model double, then assert that one trace holds:
  - the HTTP server span with a template `http.route`;
  - an `invoke_agent …` span;
  - an inference span with `gen_ai.provider.name=gcp.vertex_ai`;
  - at least one `pg` span.
  - The agent and inference spans also carry `code.file.path` (under `apps/api/src/chat/`), `code.line.number` and `code.function.name`.
  - A warning logged during the turn has `WARNING` severity, that turn's trace and span IDs, and a `.ts` source location.
  - The turn records `everlast.genai.token.usage` points with feature `chat` (SC-004).
  - A compute turn (code execution enabled, sandbox double) whose code is corrected once adds an `invoke_agent code_correction` span (with `code.*`) to the trace and records token points with feature `code_execution` for the `correctCode` call (FR-004, SC-004). *Flow-back (research R6): the agents use no ADK tools, so ADK emits no `execute_tool …` span.*
- [X] T026 [P] [US1] Write the propagation test (US1 scenario 3, FR-003, research R10, SC-001) in `apps/worker/test/telemetry-propagation.integration.test.ts`. It asserts:
  - `enqueueJob` inside span T stores `payload.traceparent` matching `^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$`. Outside a span it stores no key.
  - A drained ingest job produces a `job ingest` span whose parent is T, with `everlast.job.kind`, `everlast.job.attempt` and `everlast.notebook.id`.
  - An invalid `traceparent` starts a new root trace and the job still succeeds.
  - A Studio job yields `job studio` in the originating trace.
  - The render client passes a `TRACEPARENT` env override.
- [X] T027 [P] [US1] Write the render log test (FR-006, edge case "Rendering job") in `apps/render/test/render-trace-log.test.ts` and add it to the `UNIT` list:
  - With `TRACEPARENT` set, every log line carries the matching trace and span fields; without it, none do.
  - `render` registers no exporter.
- [X] T028 [P] [US1] Write the worker drain test (FR-002, FR-008, FR-019, FR-034, research R3) in `apps/worker/test/telemetry.integration.test.ts`. It asserts:
  - `POST /tasks/drain` creates a SERVER span.
  - `forceFlushTelemetry()` resolves before the response is written (call order).
  - `/healthz` creates no span.
  - On `SIGTERM`, `shutdownTelemetry()` is awaited, for at most 5 s, before exit.
- [X] T029 [P] [US1] Write the outage test (US1 scenario 4, FR-009, FR-031, SC-003) in `apps/api/test/telemetry/collector-outage.integration.test.ts`:
  - Point the exporter at a closed port, and in a second variant add a span processor that throws.
  - A source upload and a chat turn return the same status and body as with telemetry off.
  - At most 1 export-failure warning is written per minute.
- [X] T030 [P] [US1] Write the redaction test (US1 scenario 5, FR-030, SC-002) in `apps/api/test/telemetry/redaction.integration.test.ts`:
  - Place unique markers in the prompt, source chunks, notebook and source titles, file names, the web-source URL path and query, note text and model output.
  - Run a chat turn, a Studio report, a web-source ingestion and a note save.
  - Scan all exported span names, attributes, events and resources, all metric attribute values and all captured log lines; 0 markers may appear.

### Implementation for User Story 1

- [X] T031 [US1] Implement `writeLogEntry(severity, message, context?)` with trace fields from the active span (project from `GCP_PROJECT_ID`) and `sourceLocation` from `context.ts`; export it from `.` (FR-006) in `packages/telemetry/src/logger.ts` (T022 green)
- [X] T032 [US1] Route `logFailure` through `writeLogEntry`, keeping the `FailureContext` rules (FR-006, `NFR-SEC-01`) in `packages/cloud/src/log.ts` (T024 green)
- [X] T033 [US1] Wire NestJS logging and shutdown (FR-006–FR-008). T023 turns green.
  - Add `TelemetryNestLogger implements LoggerService` in `apps/api/src/telemetry/nest-logger.ts`.
  - Add `TelemetryModule` with `onApplicationShutdown` → `shutdownTelemetry()` in `apps/api/src/telemetry/telemetry.module.ts`.
  - Register it in `apps/api/src/app.module.ts`.
  - Replace `new ConsoleLogger({ json: true, colors: false })` in `apps/api/src/bootstrap.ts`.
- [X] T034 [US1] Stamp code locations onto GenAI and agent spans (FR-004, FR-005, research R6). T025 turns green, except its two token-usage cases, which need the token processor (T045).
  - Add `CodeLocationSpanProcessor` in `packages/telemetry/src/genai.ts`: on start, copy `code.*` from the telemetry context onto spans with `gen_ai.operation.name`. Register it in `sdk.ts`.
  - Wrap the ADK runner calls in `apps/api/src/chat/model.ts`: `generate` with `runWithTelemetryContext({ feature: "chat", notebookId, userId })`, `correctCode` with feature `code_execution`.
- [X] T035 [US1] Propagate trace context through the job outbox (FR-003, research R10). T026 and T027 turn green.
  - `enqueueJob` in `packages/db/src/jobs.ts` sets `payload.traceparent = currentTraceparent()` when a span is active and the key is absent.
  - `apps/worker/src/jobs.ts` starts a `job {kind}` span with the extracted parent (invalid → root) and sets its attributes through the generated helpers.
  - `apps/worker/src/ingestion/render-client.ts` passes `TRACEPARENT` as an env override.
  - `apps/render/src/main.ts` logs through `writeLogEntry` with trace fields from `TRACEPARENT`.
- [X] T036 [US1] Flush and shut down telemetry in the worker (FR-008, FR-019, FR-034). T028 turns green.
  - In `apps/worker/src/server.ts`, await `forceFlushTelemetry()` after `drain()` and before responding.
  - In `startWorker`, add a `SIGTERM` handler: stop polling, await `shutdownTelemetry()` (≤ 5 s), then exit 0.
  - Replace the ad-hoc `console.*` JSON lines in `apps/worker/src/**` with `writeLogEntry`.
- [X] T037 [US1] Turn T029 and T030 green by fixing leaks in the registry, the allowlist or the call site, never by weakening a test (FR-030, FR-031) in `telemetry/registry/everlast.yaml` and the affected `src` files

**Checkpoint**: US1 green — traces, logs, propagation, outage and redaction proven locally (MVP).

---

## Phase 4: User Story 2 — Gemini and Google Cloud cost and health (P1)

**Goal**: Classified Google Cloud client spans, GenAI spans with semconv attributes, token metrics recorded once (`NFR-OBS-02`).

**Independent Test**: Model and HTTP doubles for every Google endpoint; one call per adapter; assert service/operation names, GenAI attributes and token points (SC-004).

### Tests for User Story 2 (write first, observe Red) ⚠️

- [X] T038 [P] [US2] Write the classifier test (FR-012, FR-018) in `packages/telemetry/test/gcp-services.test.ts`:
  - Every row of the research R9 table (host plus path prefix) maps to its `gcp.client.service` and `everlast.gcp.operation`.
  - An unknown `*.googleapis.com` host maps to `other`/`other`.
  - `metadata.google.internal` maps to `metadata` and is excluded from derived metrics.
  - A non-Google host gets no service and no host attribute.
  - Implementation note: the metadata server is never traced (`UNTRACED_HOSTS` in `sdk.ts`), so it needs no metric exclusion flag; the classifier still maps it to `metadata`/`token`.
- [X] T039 [P] [US2] Write the host-coverage test (SC-004, edge case "New Google host") in `packages/telemetry/test/host-coverage.test.ts`. It scans `apps/*/src/**/*.ts` and `packages/*/src/**/*.ts`, excluding `apps/web`, `packages/evals` and tests, for `*.googleapis.com` hostnames, and fails naming each host the classifier maps to `other`.
- [X] T040 [P] [US2] Write the token recorder test (US2 scenarios 1 and 3, FR-014–FR-017, research R7) in `packages/telemetry/test/genai-token.test.ts`. It asserts:
  - 1,200 input and 300 output tokens with finish reason `STOP` yield `gen_ai.client.inference.operation.input_tokens` 1,200 and `…output_tokens` 300 histogram points for model M with `everlast.feature=chat`, plus `everlast.genai.token.usage` counter points for `input` and `output`.
  - `gen_ai.usage.cache_read.input_tokens` and `gen_ai.usage.reasoning.output_tokens` appear only as counter kinds `cache_read_input` and `reasoning_output`.
  - `everlast.notebook.id` and `user.id` are set only when the context has them.
  - Implementation note: output tokens count candidate plus reasoning tokens, as ADK 2.5 does (`TokenUsage`), so the example's output point is 350 when 50 reasoning tokens are reported. `packages/telemetry` imports no workspace package, so this test wires in-memory exporters itself instead of the testkit harness.
  - A span without usage attributes records no token points.
  - A `429` yields span status ERROR, `error.type="429"` and no token points.
  - Each span is recorded exactly once, with no double count between ADK inference spans and `withGenAiSpan`.
- [X] T041 [P] [US2] Write the adapter test (FR-014, FR-015) in `packages/cloud/test/genai-telemetry.test.ts` and add it to the `UNIT` list:
  - `structured-generation`, `embeddings` and `topic-emoji` each emit one GenAI span with `gen_ai.provider.name=gcp.vertex_ai`, `gen_ai.operation.name` (`generate_content` or `embed_content`), `gen_ai.request.model`, `everlast.feature` from the context, and the caller's `code.*`.
  - A `generate_content` response with finish reason `STOP` sets `gen_ai.response.finish_reasons` to `["STOP"]` (US2 scenario 1).
  - Streaming paths record tokens once, from the final usage metadata.
  - Implementation note: finish reasons are lowercased (`["stop"]`), matching ADK's inference spans, so both sources agree. No direct streaming `@google/genai` call exists in `packages/cloud` or `packages/studio` (2026-12-15 grep), so the streaming bullet has no code path to test.
- [X] T042 [P] [US2] Write the Studio model test (FR-014, FR-017) in `packages/studio/test/vertex-model-telemetry.test.ts` and add it to the `UNIT` list:
  - A report generation through `reports/vertex-model.ts` emits a GenAI span with feature `report`.
  - A `429` double behaves as in US2 scenario 3.
- [X] T043 [P] [US2] Write the Google client-span test (US2 scenario 2, FR-012, edge case "Retries") in `apps/api/test/telemetry/gcp-client-spans.integration.test.ts`:
  - Use HTTP doubles (an undici `MockAgent` as global dispatcher) for Vertex AI, the Agent Engine sandbox, Model Armor, Cloud Storage, Cloud Tasks (`apps/api/src/cloud/job-notifier.ts`), Cloud Run jobs, Identity Platform, Secure Token keys, Secret Manager, Drive and OAuth.
  - Each adapter call yields a CLIENT span with the registry service name (never `other`) and an operation.
  - A retried call yields one span per attempt.
  - `pg` spans carry `gcp.client.service=cloudsql`.
  - Implementation note: an undici `MockAgent` cannot see gaxios traffic (`google-auth-library`, `@google-cloud/storage` and every `client.request` adapter use node-fetch over `node:https`). `@everlast-lm/testkit/google-double` instead routes `fetch` and the default `node:https`/`node:http` agents for Google hosts to one local server and provides a generated service-account key as ADC; nothing leaves the machine (D24). The worker adapters (Model Armor, Cloud Run jobs, Drive, Speech) are covered in `apps/worker/test/telemetry-gcp-client-spans.integration.test.ts`, because an API test must not import worker code (CC-09). This test was written after T044 landed; T038/T039 had shown the classifier Red first. It passed on its first run, so T048 needed no extra rows.

### Implementation for User Story 2

- [X] T044 [US2] Implement the table-driven classifier in `packages/telemetry/src/gcp-services.ts` (FR-012, FR-018). T038 and T039 turn green.
  - Apply it in the `undici`/`http` request hooks and the `pg` request hook in `sdk.ts`.
  - Strip host and URL attributes for non-Google destinations.
  - Implementation note: classification runs in the `startSpanHook` (undici) and `startOutgoingSpanHook` (http) hooks, so the attributes exist at span start. Instrumentations cannot remove attributes, so the export allowlist does the stripping: `server.address` survives only for `*.googleapis.com`, and no `url.*` attribute is allowlisted (FR-018). `pg` query spans get `cloudsql`/`query`; connect spans get `cloudsql` only.
- [X] T045 [US2] Implement `withGenAiSpan({ operation, model }, fn, extractUsage)` and `GenAiTokenSpanProcessor` in `packages/telemetry/src/genai.ts` (FR-014–FR-017). T040 turns green.
  - `withGenAiSpan` sets `gen_ai.response.finish_reasons` and the `gen_ai.usage.*` attributes from the response.
  - The processor reads `gen_ai.usage.*` on span end and records M3 and M4 through the generated helpers.
  - Register it in `sdk.ts`.
  - Implementation note: only inference (`generate_content`) and embedding spans are counted, never `invoke_agent`/`invoke_workflow`, so ADK's aggregated agent usage cannot double count. The processor takes the meter provider at construction, so `sdk.ts` now creates the meter provider before the tracer provider. The user comes from the telemetry context at span start and never becomes a span attribute.
- [X] T046 [US2] Wrap the direct `@google/genai` calls with `withGenAiSpan` (FR-014) in `packages/cloud/src/structured-generation.ts`, `packages/cloud/src/embeddings.ts`, `packages/cloud/src/topic-emoji.ts` and `packages/studio/src/reports/vertex-model.ts` (T041, T042 green)
  - Implementation note: the Studio context runtime's `countTokens` calls get `count_tokens` spans (no token metrics). Context-cache create and delete stay plain HTTP client spans (`aiplatform`/`other`).
- [X] T047 [US2] Set `runWithTelemetryContext` (feature, notebook, user) at every GenAI call site (FR-014, FR-015, edge case "Background work"):
  - `apps/api/src/source-guides/guide-generator.ts` and `apps/api/src/source-guides/topic-icon.service.ts`;
  - `apps/api/src/studio/report-suggestions.service.ts`, `apps/api/src/studio/quiz-grader.ts` and `apps/api/src/studio/explain.ts`;
  - `apps/api/src/notes/notes-assistant.service.ts`;
  - `packages/studio/src/runner.ts` (artifact type → feature);
  - `apps/worker/src/ingestion/{pipeline,media,screening}.ts`, where the user is the notebook owner.
  - Each site maps to exactly one `everlast.feature` value from T013.
  - Implementation note: the shared Vertex clients fix the feature of their own methods with the new `runWithFeature` (Source Guide, overview, follow-ups, report suggestions, topic emoji, report model), which keeps the caller's notebook, user and code location. Services and the Studio runner set notebook and user with `runWithTelemetryContext`. Also covered beyond the list: `chat-control/{follow-ups,overview}.service.ts`, the chat and grounded-turn (Studio explain, feature `chat`) query embeddings, and the Note Assistant comparison embedding. `media.ts` (Speech) and `screening.ts` (Model Armor) make no GenAI calls, so they need no feature. Ingestion embeddings carry the notebook but not the user: sources do not store an owner, and an extra notebook query per job is not worth an optional attribute.
- [X] T048 [US2] Turn T043 green by adding missing classifier rows or operation mappings (FR-012) in `packages/telemetry/src/gcp-services.ts`. Leave adapters unchanged unless one bypasses `fetch`.

**Checkpoint**: US2 green — token usage recorded for chat, a Studio generator, embeddings and code execution (SC-004).

---

## Phase 5: User Story 3 — HTTP performance per route (P1)

**Goal**: Server spans carry route templates (`unmatched` for unknown paths) so the collector derives per-route rate, errors and latency (`NFR-OBS-03`).

**Independent Test**: Two paths of one template plus an unknown path; assert route dimensions (SC-005).

### Tests for User Story 3 (write first, observe Red) ⚠️

- [X] T049 [P] [US3] Write the route test (US3 scenarios 1–2, FR-002, FR-020, FR-021, edge cases "Rejected authentication" and "Streaming chat response") in `apps/api/test/telemetry/http-route.integration.test.ts`. It asserts:
  - Notebook-detail requests for two different notebooks both carry `http.route` = the route template.
  - An unknown path yields `http.route="unmatched"` with status `404`.
  - A rejected authentication records `401`/`403` with no identity attributes.
  - An SSE chat server span ends when the stream ends.
  - A request carrying a sampled W3C `traceparent` header produces a server span in that trace (FR-002).
  - Implementation note: the `traceparent` case sends its request over a raw socket, because the test's instrumented `fetch` replaces the header with its own client span's context. Red was only the `unmatched` case: Express instrumentation already sets matched templates and the `{METHOD} {route}` span name for Nest routes.
- [X] T050 [P] [US3] Write the worker route test (FR-020, FR-021) in `apps/worker/test/telemetry-route.integration.test.ts`: `/tasks/drain` yields `http.route="/tasks/drain"`, and an unknown path yields `unmatched`.
- [X] T051 [P] [US3] Write the cardinality test (SC-005, FR-032) in `apps/api/test/telemetry/metric-cardinality.integration.test.ts`. After a chat turn, an ingestion and a usage action, it asserts:
  - No metric attribute value matches a UUID pattern, except under `everlast.notebook.id` and `user.id`.
  - No metric carries `code.*`, `url.*` or a non-Google `server.address`.
  - Implementation note: passed on its first run. The metrics seen are M3, M4 and ADK's own `gen_ai.invoke_agent.*` and `gen_ai.invoke_workflow.duration` (agent and workflow names only). Usage actions join once US4 lands.

### Implementation for User Story 3

- [X] T052 [US3] Set route templates in `apps/api` (FR-020, FR-021). T049 turns green.
  - Add a global interceptor in `apps/api/src/telemetry/route.interceptor.ts` that sets `http.route` on the active server span from Nest route metadata and renames the span `{METHOD} {route}`.
  - `apps/api/src/common/error-envelope.ts` sets `unmatched` when no route matched.
  - Register the interceptor in `apps/api/src/telemetry/telemetry.module.ts`.
  - Implementation note (simpler than planned): no interceptor. Matched templates and span names already come from the Express instrumentation. One `applyCustomAttributesOnSpan` hook in `packages/telemetry/src/sdk.ts` marks any request no router claimed as `http.route=unmatched` for both `api` and `worker`, and its span name stays `{METHOD}`. `error-envelope.ts` stays unchanged.
- [X] T053 [US3] Set `http.route` for known paths and `unmatched` otherwise (FR-020, FR-021) in `apps/worker/src/server.ts` (T050 green)
  - Implementation note: the worker names the drain route with `setHttpRoute("/tasks/drain")` (new `./sdk` export, called from its composition root). The HTTP instrumentation applies it at response end, including on the `403` branch.
- [X] T054 [US3] Fix every T051 violation at its source, in the registry or the call site (FR-032)
  - Implementation note: no violation found (T051 green on first run); nothing to change.

**Checkpoint**: US3 green.

---

## Phase 6: User Story 4 — Notebook usage (P2)

**Goal**: Per-notebook and per-user usage counters and usage log events emitted by the owning workflows (`NFR-OBS-04`).

**Independent Test**: Each listed action once plus one unauthorized action; assert counters and log events (SC-006).

### Tests for User Story 4 (write first, observe Red) ⚠️

- [X] T055 [P] [US4] Write the usage helper test (FR-022, FR-024, FR-025) in `packages/telemetry/test/usage.test.ts`. It asserts that `recordUsage({ action, notebookId, userId, outcome, mediaType?, artifactType? })`:
  - adds 1 to `everlast.notebook.actions` with exactly those attributes;
  - writes one `everlast.usage` log line with `everlast.action`, `everlast.notebook.id`, `user.id` and `everlast.outcome` (schema-valid), plus the trace fields when a span is active;
  - is a type error for an action or outcome outside its enum;
  - swallows errors from a throwing meter or logger.
- [X] T056 [P] [US4] Write the usage integration test (US4 scenarios 1 and 3, SC-006, FR-022–FR-025, `FR-WM-04`) in `apps/api/test/telemetry/usage.integration.test.ts`. Each action, performed once, produces exactly 1 increment and 1 log event with notebook N and user U:
  - `notebook.created`, `notebook.opened`, `notebook.deleted`;
  - `source.added` (upload, URL, Drive, note → source) and `source.removed`, each with `everlast.source.media_type`;
  - `chat.turn` with outcomes `answered`, `refused` and `failed`;
  - `note.saved`;
  - `studio.requested` with `everlast.studio.artifact_type`; a retry produces a new event.
  - A non-owner opening N is rejected and produces 0 increments. A rolled-back transaction also produces 0.
  - Implementation note: Drive shares the `importLinked` path the test exercises with a web URL, so it emits the same `source.added`; media types are the stored `C-01` values (`copied_text`, `application/pdf`, `text/html`, `note_markdown`). A completed-upload replay, a notebook-create replay and a failed blank-text admission add 0.
- [X] T057 [P] [US4] Write the Studio usage test (US4 scenario 2, FR-023, edge case "Studio retry", `C-03`) in `packages/studio/test/runner-usage.integration.test.ts`:
  - A report on N whose model doubles report 5,000 input and 800 output tokens adds 5,000 `input` and 800 `output` to `everlast.genai.token.usage` for N, with feature `report`.
  - Terminal transitions emit `studio.finished` with `completed`, `failed` or `cancelled`.
  - A failed attempt keeps its failed event when it is retried.
  - Implementation note: written as the unit test `packages/studio/test/runner-usage.test.ts` (the in-memory repository and fixtures need no database), listed in the `unit` project of `vitest.config.ts`.

### Implementation for User Story 4

- [X] T058 [US4] Implement `recordUsage` (counter + `everlast.usage` log event, errors swallowed) (FR-022, FR-024, FR-025) in `packages/telemetry/src/usage.ts` (T055 green)
  - Implementation note: the counter is resolved against `metrics.getMeterProvider()` at call time and cached per provider (the JS metrics API has no proxy meter), under the single `@everlast-lm/telemetry` scope.
- [X] T059 [US4] Emit usage after commit in the owning services only, never in controllers, guards or repositories (CC-09) (FR-022, FR-025). T056 turns green.
  - `apps/api/src/notebooks/notebooks.service.ts`: created, opened (detail read), deleted.
  - `apps/api/src/sources/sources.service.ts`: added, removed.
  - `apps/api/src/notes/note-source.service.ts`: `source.added`.
  - `apps/api/src/chat/chat.service.ts`: `chat.turn` with its outcome.
  - `apps/api/src/notes/notes.service.ts`: `note.saved`.
  - `apps/api/src/studio/studio.service.ts`: `studio.requested`, including retries.
  - Implementation notes:
    - `notebook.opened` is emitted by `NotebooksService.opened` (the `POST /api/notebooks/:notebookId/opened` signal the web app sends once per open), not by the detail read, which the web app also calls on refresh and after mutations. `notebook.created` skips idempotent replays.
    - `source.removed` needs the media type, so the `deleteSource` adapter (`packages/db/src/source-sync.ts`) now also returns the locked row's `media_type`; no SQL behaviour changed.
    - `note.saved` covers create, update, convert-to-editable and a first save-from-message (also the Studio report → note step); the helper is `apps/api/src/notes/note-usage.ts`.
    - `chat.turn` wraps the admitted turn (`withTurnUsage` in `chat.service.ts`): `refused` for a published refusal, `answered` otherwise (clarifications included), `failed` for any error after admission except a cancelled generation; replays and rejected requests add 0.
- [X] T060 [US4] Emit `studio.finished` at the terminal transition, with the notebook owner as user (FR-022, `C-03`) in `packages/studio/src/runner.ts` (T057 green)
  - Implementation note: emitted only when the runner's own transition succeeded (`publishCompleted`, `failAttempt` when the fenced or unfenced fail returned the row, `cancel` when the row became `Cancelled`); a lost lease emits nothing.

**Checkpoint**: US4 green.

---

## Phase 7: User Story 5 — A telemetry catalog that never drifts (P1)

**Goal**: CI rejects invalid registry, stale generated files, undeclared signals and breaking renames (`NFR-OBS-05`, `Gate v4.5` #5a).

**Independent Test**: The three negative cases each fail with a named reason (SC-007).

### Tests for User Story 5 (write first, observe Red) ⚠️

- [X] T061 [P] [US5] Write the literal check (FR-027) in `scripts/test/telemetry-literals.test.mjs` and add it to `test:scripts` in `package.json`:
  - It fails when an `everlast.` or `gen_ai.` string literal (single, double or template quotes) appears in `apps/*/src` or `packages/*/src` outside `packages/telemetry/src/generated/`.
  - It passes on a clean fixture.
  - Implementation note: `scripts/check-telemetry-literals.mjs` parses with the TS 6 compiler API (`typescript-compiler`), so comments never count. A name is a lowercase dotted snake_case token; `apps/web` is not scanned (browser telemetry is out of scope, and its `everlast.*` storage keys are not signals). The repository scan found 9 literals in `packages/telemetry/src`; they now use generated constants, and the names template gained `EVENT_*` constants (`EVENT_EVERLAST_USAGE`).
- [X] T062 [P] [US5] Extend `scripts/test/telemetry-tooling.test.mjs` with `live-check` cases (FR-028). With a stubbed process runner and a canned Weaver report, `scripts/telemetry.mjs live-check`:
  - starts Weaver with `--input-source otlp --otlp-grpc-port 4317 --admin-port 4320 --output http --format json`;
  - calls `POST /stop` after the tests and reads the report;
  - fails on any violation, naming each undeclared attribute or signal, and on a missing required attribute;
  - passes on a clean report.
  - Implementation note: added a `diff` case that fails when the base ref is missing, because a shallow CI checkout would otherwise pass as "first introduction" (N/A).

### Implementation for User Story 5

- [X] T063 [US5] Implement `live-check` in `scripts/telemetry.mjs` (FR-028):
  - Start Weaver `registry live-check --input-source otlp --otlp-grpc-port 4317 --admin-port 4320 --output http --format json`.
  - Run T025, T026, T043, T049 and T056 with `TELEMETRY_LIVE_CHECK=1`, `OTEL_EXPORTER_OTLP_PROTOCOL=grpc` and `TELEMETRY_ATTRIBUTE_FILTER=off`.
  - Then `POST /stop`, read the report, and fail on violations, naming each undeclared attribute.
  - T062 turns green.
  - Implementation notes:
    - Weaver runs detached in Docker with `--otlp-grpc-address 0.0.0.0`, because the published ports `127.0.0.1:4317` and `127.0.0.1:4320` must reach the listeners inside the container. A finding is every `seen_non_registry_*` name plus every distinct `violation` advice; `improvement` and `information` advices (`not_stable`, undocumented `error.type` values) do not fail.
    - The first real run found 8 findings. ADK 2.5.0 records `gen_ai.invoke_workflow.duration` unconditionally, so it is now declared with `gen_ai.workflow.name` and `gen_ai.workflow.nested` in `everlast-library.yaml`. T043 called the adapters without a feature, so its token metrics lacked the required `everlast.feature`; it now sets one, like every production call site.
    - The testkit metric reader also exports to live-check when the SDK shuts down: the API's own shutdown hook stops the SDK before the test's `stop()`.
    - Result: `telemetry live-check: PASS (13401 sample entities, 0 violations)`.
- [X] T064 [US5] Add a CI job `telemetry` to `.github/workflows/ci.yml` with a PostgreSQL service like `integration-tests` (FR-028, FR-029, `Gate v4.5` #5a). It runs:
  - `pnpm telemetry:check`;
  - `pnpm telemetry:generate && git diff --exit-code packages/telemetry/src/generated docs/TELEMETRY_CATALOG.md infra/modules/observability/dashboards`;
  - `pnpm telemetry:diff origin/${{ github.base_ref || 'release/v4.5' }}`;
  - `pnpm telemetry:live-check`;
  - `pnpm telemetry:collector-validate`.
  - Implementation note: the job checks out with `fetch-depth: 0` (the registry diff needs the base branch), installs OpenTofu 1.10.0 like `opentofu.yml`, and checks drift with `git status --porcelain`, so untracked generated files count too.
- [X] T065 [US5] Prove the three negative cases (SC-007, US5 scenarios 1–3) and record each command and its failure output in `specs/021-observability-telemetry/validation.md`:
  - (1) an undeclared attribute;
  - (2) a registry edit without regeneration;
  - (3) a metric rename without `deprecated`.
  - Run them on a throw-away branch, then delete it.
  - Implementation note: all three fail with a named reason (see `validation.md`). Proving them exposed two false passes, both fixed with tests first: live-check never saw undeclared attributes (the testkit kept the allowlist on, so Weaver now gets raw spans and the 17 deliberately dropped library attributes are declared in `registry.everlast.dropped`), and `diff` read `report.registry` instead of Weaver v0.29.0's `report.changes`.
- [X] T066 [US5] Complete the generated catalog `docs/TELEMETRY_CATALOG.md` (FR-026, FR-027, FR-035) by extending the templates:
  - Each signal lists its storage location: traces in `_Trace` (`europe-west4`), logs in `everlast-dev-logs` (`europe-west4`), metrics in Cloud Monitoring (global, approved exception).
  - Each signal has queries for both metrics backends.
  - Implementation note: spans, events and logs already carried their storage line and the metrics their two queries; each metric now also names its Cloud Monitoring storage and its Managed Service for Prometheus series name.

**Checkpoint**: US5 green; Gate v4.5 #5a provable in CI.

---

## Phase 8: User Story 6 — Telemetry arrives in Google Cloud on `dev` (P1)

**Goal**: OpenTofu sidecars, IAM, APIs, EU storage and dashboard; runbook and region map; owner-run live check during cut-over (`Gate v4.5` #5b/#5c, `D3`, `D28`).

**Independent Test**: Offline `tofu test` and collector `validate` in CI; the live check is one manual run (SC-008, `D24`).

### Tests for User Story 6 (write first, observe Red) ⚠️

- [X] T067 [P] [US6] Write the sidecar test (FR-013, FR-033, FR-034, `D16`) in `infra/modules/compute/tests/otel_sidecar.tftest.hcl` with a mocked provider, following `contracts/infrastructure.md` and `contracts/collector-config.md`. It asserts:
  - `api` and `worker` each have an `otel-collector` sidecar with the image-digest variable, args `--config=env:OTELCOL_CONFIG`, `cpu = "0.5"` and `memory = "256Mi"`.
  - Both have a startup probe on HTTP `13133`; only `api` has a liveness probe.
  - The ingress container has `depends_on` and the `OTEL_*` environment.
  - `otel_enabled = false` removes the sidecars and the environment.
  - Rendered config:
    - `batch` only for `api`;
    - `sending_queue.enabled: false` for `worker`;
    - `spanmetrics` dimensions are exactly the research R12 list, with no `code.`, `url.`, `everlast.notebook.id` or `user.id`;
    - `spanmetrics` explicit buckets are exactly `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60, 120]` with `histogram.unit: s`, `aggregation_cardinality_limit: 500`, `exemplars.enabled: true` and `max_per_data_point: 5` (FR-013);
    - `metrics_backend = "managed_prometheus"` routes the derived pipeline to `googlemanagedprometheus`.
  - `api` keeps `cpu_idle = false` and `worker` keeps `cpu_idle = true`.
  - Implementation note: Red observed (undeclared variables, no `otel-collector` container); green after T071/T072 (13/13 in `infra/modules/compute`, including `split_services` and `d16`). List-typed attributes are compared with `tolist([...])`.
- [X] T068 [P] [US6] Write the IAM test (FR-033, `CC-07`) in `infra/modules/iam_identity/tests/telemetry_writer.tftest.hcl`:
  - The `api` and `worker` service accounts get `roles/telemetry.writer`.
  - They get `roles/monitoring.metricWriter` only with `managed_prometheus`.
  - No `roles/serviceusage.serviceUsageConsumer` is granted.
  - Implementation note: Red observed (2 failing runs); green after T073 (7/7).
- [X] T069 [P] [US6] Write the storage test (FR-033, FR-035, `D3`) in `infra/modules/observability/tests/storage.tftest.hcl`. It asserts:
  - Project settings `default_storage_location = "eu"`.
  - The `_Trace` bucket is in `europe-west4`.
  - Log bucket `everlast-dev-logs`: `europe-west4`, `enable_analytics = true`, `retention_days = 30`.
  - The sink filter covers the `api`, `worker` and `web` services and the `render` job, and a `_Default` exclusion uses the same filter.
  - The dashboard is created from the selected backend's JSON.
  - Implementation note: Red by absence of the module; green after T074 (4/4). The dashboard is named `everlast-<env>-observability`; the test compares `mosaicLayout` with the generated JSON.
- [X] T070 [P] [US6] Write the API-enablement test (FR-033) in `infra/modules/project_services/tests/telemetry_apis.tftest.hcl`: `telemetry.googleapis.com` and `observability.googleapis.com` are enabled. Add `modules/observability` and `modules/project_services` to the offline `tofu test` loop in `.github/workflows/opentofu.yml`.
  - Implementation note: Red observed; green after T073 (2/2). `modules/project_services` and `modules/observability` joined the offline loop in `.github/workflows/opentofu.yml`.

### Implementation for User Story 6

- [X] T071 [US6] Write the collector template per `contracts/collector-config.md` (FR-033, research R12) in `infra/modules/compute/otel/collector.yaml.tftpl` (T067 config assertions green; `pnpm telemetry:collector-validate` passes both variants, rendered through `tofu console` `templatefile()`)
  - Implementation note: Done: the spanmetrics buckets are durations (`5ms`…`120s`), and metrics run in two pipelines (`metrics`, `metrics/derived`) so only the derived ones switch backend; `pnpm telemetry:collector-validate` passes all four variants (batching × backend). Flowed back into `contracts/collector-config.md`.
- [X] T072 [US6] Add the sidecar containers, probes, `depends_on` and environment, plus three variables (FR-033, FR-034), in `infra/modules/compute/main.tf` and `infra/modules/compute/variables.tf`. T067 turns green.
  - `otel_collector_image`: default is the R1 digest.
  - `otel_metrics_backend`: default `telemetry_api`, validated against `telemetry_api` and `managed_prometheus`.
  - `otel_enabled`: default `true`.
  - Implementation note: Done, plus `otel_collector_cpu`/`otel_collector_memory` (defaults `0.5`/`256Mi`) for post-cut-over tuning and the outputs `otel_sidecars`/`otel_collector_config`.
- [X] T073 [US6] Add the telemetry roles in `infra/modules/iam_identity` (T068 green) and the two APIs in `infra/modules/project_services` (T070 green) (FR-033, `D28`)
  - Implementation note: Done: `roles/telemetry.writer` always; `roles/monitoring.metricWriter` moved behind `otel_metrics_backend = "managed_prometheus"` (it was unconditional before, CC-07).
- [X] T074 [US6] Create `infra/modules/observability/{main.tf,variables.tf,outputs.tf,versions.tf}` (FR-033, FR-035). T069 turns green.
  - Resources: observability project settings, the `_Trace` bucket, the EU log bucket, the sink, the `_Default` exclusion and the dashboard.
  - Generate `infra/modules/observability/dashboards/{telemetry_api,managed_prometheus}.json` from a Weaver template in `telemetry/templates/registry/dashboard/`.
  - Dashboard widgets:
    - GenAI latency P50/P95 with exemplars;
    - tokens by model and feature;
    - Google Cloud service calls, errors and latency;
    - HTTP rate, errors and latency by route;
    - notebook actions and tokens by notebook.
  - Implementation note: Done: dashboards generated by two `pnpm telemetry:generate` targets (`-D backend=…`, tooling test added); PromQL line charts without legend templates (Cloud Monitoring uses `${labels.…}`); P50 and P95 are separate tiles. `_Trace` uses `ignore_changes = [location]` so an imported bucket outside the EU is not replaced. Exemplars are checked in the Metrics Explorer heatmap (quickstart §4, spec US6 scenario 2 flow-back).
- [X] T075 [US6] Wire the modules into `infra/stacks/v1_foundation` and `infra/environments/dev` as pass-through variables with defaults, so no new required tfvars appear. Run `tofu fmt -recursive`, `tofu -chdir=infra/environments/dev validate` and the offline `tofu test` loop (FR-033).
  - Implementation note: Done: `otel_enabled`/`otel_metrics_backend` pass through dev, staging and prod and the stack; `compute` depends on `module.observability` (R4 ordering). New output `telemetry` plus `infra/environments/dev/tests/telemetry_wiring.tftest.hcl` (Red, then green; dev 24/24). `tofu fmt -check -recursive` and `validate` (dev, staging, prod) pass.
- [X] T076 [US6] Add a pre-deploy telemetry section to the runbook in `docs/deploy-v4.5-cutover.md` (FR-035, `Gate v4.5` #5):
  - Enable the two APIs (owner-approved, `D28`).
  - Before the first span, check the `_Trace` bucket location with `gcloud observability buckets list`. Import only in europe-west4. Stop for owner review in every other location.
  - Run `tofu plan` only with `~/.config/everlast-lm/dev.auto.tfvars`, then apply.
  - Verify with quickstart §4.
  - If exemplars are missing, set `otel_metrics_backend = "managed_prometheus"`. If they are still missing, follow the `DEV-xx` escalation (research R2).
  - Rollback: `otel_enabled = false`.
  - Implementation note: Done: `docs/deploy-v4.5-cutover.md` §2a.
- [X] T077 [P] [US6] Add the "Telemetry storage" section per `contracts/infrastructure.md` (FR-035, `D3`, `D28`) in `docs/gemini-model-region-map.md`
  - Implementation note: Done.
- [X] T078 [US6] Prepare the gate record (`Gate v4.5` #5, SC-008):
  - Add pending Gate v4.5 #5a/#5b/#5c rows to `specs/020-active-learning-cutover/validation.md`.
  - Draft the release-PR #239 checklist text in `specs/021-observability-telemetry/validation.md`. Editing PR #239 is outward-facing and needs the owner's confirmation.
  - Implementation note: Done: rows 5a/5b/5c in `specs/020-active-learning-cutover/validation.md`; the PR #239 checklist draft is in `validation.md` and has not been posted (owner confirmation needed).
- [ ] T079 [US6] **Owner-run during the 4.5.5 cut-over, not part of this PR**: apply to `dev`, run quickstart §4 once, and record the trace ID, links and results in `specs/020-active-learning-cutover/validation.md` (SC-008, `Gate v4.5` #5b/#5c). On an exemplar failure, follow the research R2 fallback and escalation.

**Checkpoint**: US6 code and docs complete; live check scheduled with the cut-over.

---

## Phase 9: Polish, Flow-back & Gates

- [X] T080 Flow back (`CC-01`) the R5 spike outcome, the final `everlast.feature` list, the register specifier, the harness mode and any classifier additions into `specs/021-observability-telemetry/{spec,plan,research,data-model}.md`, `spec/requirements/v4.5/package_4_5_7_observability_telemetry.md`, the SRS §4.4 (only if a limit changes), `docs/solution-architecture.md` `D28` and the ADR-001 adoption record in `docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md`
- [X] T081 Recheck `CC-09` on the final diff and record automated and manual evidence separately in `plan.md` (Architecture Boundary Evidence) and `specs/021-observability-telemetry/validation.md`:
  - Run `pnpm test:architecture`, `pnpm check:architecture` and `pnpm check:architecture-artifacts`.
  - Confirm by hand:
    - no shared → app edge;
    - `@everlast-lm/testkit` imported from tests only;
    - `packages/telemetry` imports no workspace package;
    - usage emitted only by services and the Studio runner;
    - token recording has one owner.
  - Mark any missing checker `UNAVAILABLE`.
- [X] T082 Run the regression and proportionality checks (`Gate v4.5` #1, SC-009, `D24`) and record the results in `validation.md`:
  - `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:web`, `pnpm test:scripts` and `pnpm test:integration`;
  - `pnpm --filter @everlast-lm/api build`;
  - `pnpm eval:deterministic`, with thresholds unchanged;
  - `pnpm check:kpi-sanity -- --include-specs`, expecting 0 failures.
- [X] T083 Run quickstart §1–§3 and `node scripts/check-spec-integrity.mjs`, then record the results in `specs/021-observability-telemetry/validation.md` (`Gate v4.5`)

---

## Phase 10: Amendment — Development content mode (`DEV-10`, `D29`, 2026-12-15)

**Goal**: one static content mode switches every redaction point R1–R17 of the plan amendment; `redacted` stays the default and unchanged, `full` runs on `dev` only and blocks every production release (FR-036–FR-041, SC-010).

- [X] T084 Flow back the owner decision before code (`CC-01`): `DEV-10` in SRS §5.5, release blocker in §5.4, note in §4.4; `D29` in `docs/solution-architecture.md`; package card note; spec Clarifications 5–9, FR-030 amendment, FR-036–FR-041, SC-010; plan section "Amendment 2026-12-15" with the R1–R18 inventory
- [X] T085 Add the Vitest project `unit-full` (`EVERLAST_TELEMETRY_CONTENT=full`, includes `**/*.full.test.ts`) and exclude those files from `unit` and `integration` in `vitest.config.ts`; add `pnpm test:unit-full` and run it from `pnpm test` and the CI unit job (FR-037, SC-010)

### Tests (write first, observe Red)

- [X] T086 [P] Write `packages/telemetry/test/content-mode.test.ts` (`unit`, FR-037, FR-038, FR-039): absent, empty and unknown values parse to `redacted`; the module constant is `redacted` in this project; credential masking of keys and of bearer tokens, OAuth `code`/token parameters, `client_secret`, `key` and signed-URL signatures in text; the 16 KiB cap with a truncation note; `describeError` returns name, message, code, status, stack and a cause chain of at most 5 levels with masked own properties
- [X] T087 [P] Write `packages/telemetry/test/content-full.full.test.ts` (`unit-full`, FR-036–FR-040): R1 the filter exports undeclared attributes, `exception.message`, the status message and link attributes, masked and capped; R2 startup sets `SPAN_ONLY` and logs one `DEV-10` warning; the resource carries `everlast.telemetry.content_mode=full`; R3 a failed `withGenAiSpan` has an exception event and status message, a successful one carries `gen_ai.input.messages` and `gen_ai.output.messages`; R4 a failed `withJobSpan` has an exception event; R7 `writeLogEntry` keeps long messages up to the cap, objects, arrays and camelCase keys, and masks credentials; R16 the export-failure warning carries the message
- [X] T088 [P] Write `packages/cloud/test/log.full.test.ts` (`unit-full`, R8, R9, R12, R17): `logFailure` with `messages: "none"` still logs the full message, full stack with header, the cause chain and own properties with a masked `Authorization` header; structured generation logs the upstream message for private-cache calls and the rejected output text, and `StructuredGenerationError` keeps the original as `cause`
- [X] T089 [P] Write `apps/api/test/telemetry/content-full.full.test.ts` (`unit-full`, R5, R10, R11): the Nest logger logs message, full stack, objects and extra parameters; `resolveError` logs 4xx and `ServiceUnavailable` with full detail and records an exception event on the active span
- [X] T090 [P] Write `apps/render/test/render-failure-log.full.test.ts` and `packages/studio/test/vertex-model-telemetry.full.test.ts` (`unit-full`, R13, R15, R17): converter stderr and object names appear in the render failure log; a failed report attempt logs full error detail and `ReportGenerationError` keeps `cause`
- [X] T091 [P] Write `infra/modules/compute/tests/telemetry_content.tftest.hcl` and extend `infra/environments/dev/tests/telemetry_wiring.tftest.hcl` (FR-040): default `redacted` on `api`, `worker` and `render`; `full` fails the plan for `staging` and `prod`; `dev` runs `full`

### Implementation

- [X] T092 Implement `packages/telemetry/src/content-mode.ts` (mode constant, cap, masking, `describeError`, `recordFullException`, `fullContentCause`, start-up warning) and export the public names from `src/index.ts` (T086 green)
- [X] T093 Switch R1–R4, R7 and R16 in `packages/telemetry/src/{filter,sdk,genai,jobs,logger}.ts` with `DEV-10 R<n>` markers; full mode sets the 16 KiB SDK attribute limit and the resource attribute (T087 green)
- [X] T094 Switch R8/R9 in `packages/cloud/src/log.ts` and R12/R17 in `packages/cloud/src/structured-generation.ts` (T088 green)
- [X] T095 Switch R5, R10 and R11 in `apps/api/src/common/error-envelope.ts` and `apps/api/src/telemetry/nest-logger.ts` (T089 green)
- [X] T096 Switch R13/R17 in `packages/studio/src/reports/vertex-model.ts`, R14 in `apps/worker/src/ingestion/drive.ts` and R15 in `apps/render/src/main.ts` (T090 green)
- [X] T097 Declare `everlast.telemetry.content_mode` (resource) and the full-only GenAI message attributes in `telemetry/registry/everlast.yaml`, regenerate, and pass `pnpm telemetry:check`, the drift check and `pnpm telemetry:live-check` (`NFR-OBS-05`)
- [X] T098 Add `telemetry_content_mode` to `infra/modules/compute`, `infra/stacks/v1_foundation` and `infra/environments/dev` (default `full`), set `EVERLAST_TELEMETRY_CONTENT` on `api`, `worker` and `render`, add the `api` precondition; pass `tofu fmt`, `tofu validate` and `tofu test` (T091 green)

### Polish

- [X] T099 Update `docs/deploy-v4.5-cutover.md` §2a, the region map, `quickstart.md` and `contracts/log-entry.schema.json` for the content mode and the `DEV-10` release blocker (FR-041)
- [X] T100 Recheck `CC-09` on the final diff and rerun the regression set of T082 plus `pnpm test:unit-full`, the telemetry checks, `tofu test` and spec integrity; record the results in `validation.md`
- [X] T100a Security-review follow-up of `565651a` (FR-038): Red tests for JSON-text keys, form bodies, credential headers and bare tokens in `packages/telemetry/test/content-mode.test.ts` and for masked, cycle-safe Nest objects in `apps/api/test/telemetry/content-full.full.test.ts`; then align `maskCredentialText` with `isCredentialKey` and serialize Nest objects through `maskCredentials`; second review of `db10a9a`: Red test for non-Bearer `Authorization` schemes, custom credential headers and quoted credential members, then mask them; third review of `4c816c2` (ReDoS): Red timing and output-bound test, then mask before the cap with a bounded scan and keep the header and member rules on one line; fourth review of `76ca4bb`: Red tests for unterminated values that straddle the cut, other quotes inside a value, unquoted and next-line values and PEM keys, then a linear named-value scanner; fifth review of `e15d16e`: Red test for auth schemes in unquoted named values, then scheme rules first and scheme values masked to the end of the line; sixth review of `d107be0`: Red test for values whose first token was already masked, then skip only placeholder-only values
- [ ] T101 **Release blocker, owner-run before the first `staging`/`prod` deployment or external user (`DEV-10`, SRS §5.4)**: set `infra/environments/dev` to `redacted`, remove every `DEV-10` path, rerun the redaction test (SC-002) without exception, and close `DEV-10` and `D29`

---

## Release CI follow-up (NFR-OBS-05, FR-029, CC-09)

- [X] T102 [US5] Reproduce the private baseline access failure in `scripts/test/telemetry-tooling.test.mjs` by checking the Docker process identity and read-only mounts (NFR-OBS-05).
- [X] T103 [US5] Correct the Weaver process identity in `scripts/telemetry.mjs`, verify the real registry comparison and recheck the final tooling-only diff and CC-09 boundaries (NFR-OBS-05).

**Analysis and convergence (Codex, 2026-12-15, base `31adece`, NFR-OBS-05).** FR-029 already requires the comparison.
Manual CC-09 PASS for the CLI and its script test. No public API, package edge, runtime workflow, exception or permission
change. The read-only mounts stay read-only. The regression test failed before the fix. In the pinned Weaver container a
Linux tmpfs at `/baseline` with mode 0700 and the caller's UID/GID reproduced the CI permission error (exit 1) with the
image user and passed (exit 0) as the caller. Registry comparison against `origin/release/v4.5`, registry check,
67 script tests, 72 architecture fixtures, both architecture checks, spec integrity, KPI sanity and scoped ESLint and
Prettier passed locally. The GitHub rerun is still pending.

## Dependencies & Execution Order

- **Setup (T001–T006)** → **Foundational (T007–T021)** → user stories.
  - T007 runs first in Phase 2.
  - T018 and T019 depend on its outcome.
  - T013 and T014 block every test that uses generated names.
- **US1 (T022–T037)** is the MVP. It provides `writeLogEntry`, code-location stamping, outbox propagation and the worker flush that US2–US4 rely on.
- **US2 (T038–T048)** depends on Foundational and T034, which provides the `genai.ts` file.
- **US3 (T049–T054)** depends on Foundational and T033 (`TelemetryModule`). T051 also runs the US4 usage action, so finish US4 before T054.
- **US4 (T055–T060)** depends on Foundational, T031 (logger) and T045 (token processor), which T057 needs.
- **US5 (T061–T066)** depends on T013–T014. T063 needs the integration tests from US1–US4.
- **US6 (T067–T078)** depends on T014 for the dashboards and on T006 for collector validation. Otherwise it is independent of US1–US5 and can run in parallel after Foundational.
- **T079** is owner-run after this package merges, during the 4.5.5 cut-over.
- **Polish (T080–T083)** runs last.
- **Amendment (T084–T101)**: T084 → T085 → tests T086–T091 (parallel) → T092 → T093–T098 → T099–T100. T101 stays open as the `DEV-10` release blocker.
- **Flow-back on reality gaps**: when implementation contradicts the plan (for example, the R5 fallback), update `spec.md`, `plan.md` and the upstream card, SRS and `D28` before completing, then rerun `/speckit-analyze`.

### Parallel examples

- **Phase 1**: T003, T004 and T005 together; T006 after T005.
- **Phase 2 tests**: T008–T012 together, after T007 is written.
- **US1 tests**: T022–T030 together. They are separate files and share only the harness.
- **US2 tests**: T038–T043. **US3 tests**: T049–T051. **US4 tests**: T055–T057.
- **US6**: T067–T070 together, and T077 in parallel with T071–T076.
- **Across stories**: after Foundational, US6 (infra) can run alongside US1–US4 (code).

## Implementation Strategy

1. **MVP**: Setup, Foundational and US1. Traces, logs, propagation, outage safety and redaction are then proven locally.
2. **Increment 2**: US2 and US3, covering the owner's explicit metric demands (Google Cloud, Gemini, HTTP).
3. **Increment 3**: US4 (usage) and US5 (governance CI).
4. **Increment 4**: US6 (infra, runbook, region map), then Polish and the PR into `release/v4.5`.
5. **After merge**: the owner runs T079 during the 4.5.5 cut-over. Gate v4.5 #5 then closes and the release PR #239 can merge.

## Release preflight · Gate v4.5 #5 (NFR-OBS-01, NFR-SEC-01)

- [X] T104 [US6] Add negative mocked plans to `infra/modules/observability/tests/storage.tftest.hcl` for locations outside europe-west4 (FR-033, D3).
- [X] T105 [US6] Guard the actual trace and log locations in `infra/modules/observability/main.tf`, preserve imported resources, update R4 and runbook §2a, and verify offline (FR-033, FR-035, CC-07, CC-09).

T104–T105 verification (NFR-OBS-01, CC-09) at 31adece plus the residency fix. The US plan first failed both
expected-failure assertions. With storage postconditions all six mocked plans pass, including the EU multiregion
rejection. The stack still orders compute after observability. No new public interfaces, imports or exceptions.
Live verification remains T079.

## Architecture Task Coverage (mandatory; CC-09)

- **Characterize before change**: T025, T026, T029 and T056 assert that responses, job outcomes, authorization rejections and transactions behave the same with telemetry on, off or failing (FR-031). Authorization, scope snapshots (`C-02`), the Studio lifecycle (`C-03`), quota reservation (`FR-WM-07`), publication fencing and `D16` sweeps are only observed, never changed.
- **Boundary mapping**: each new module and export maps to a row of the plan inventory:
  - `@everlast-lm/telemetry` `.`, `./register` and `./sdk`: T002, T017, T018, T021;
  - `@everlast-lm/testkit/telemetry`: T003, T019;
  - `apps/api/src/telemetry/*`: T033, T052;
  - the usage emitters: T059, T060;
  - `packages/db` enqueue: T035;
  - the infra modules: T071–T075.
- **Checker fixtures**: not in scope. The existing rules (`no-production-testkit`, `no-shared-to-app`, `package-cycle`, `public-entrypoint`) cover the new edges.
- **Final verification**: T081 runs the automated checks on the final diff and records manual evidence separately. A missing checker is reported `UNAVAILABLE`.
- **Legacy exceptions**: none used, added or widened (`scripts/architecture-policy.json` stays `[]`).
- **Upstream refresh**: T080, followed by a `/speckit-analyze` rerun when the architecture changes.

### PR 239 telemetry parsing review (CC-09, NFR-OBS-01/02, NFR-SEC-01)

- [X] T110 Exercise caller paths with parentheses, invalid frames, aliased methods and loopback OTLP paths in `packages/telemetry/test/{context,sdk}.test.ts`. Check the domain boundary in `apps/api/test/telemetry/gcp-client-spans.integration.test.ts` (NFR-OBS-01/02, NFR-SEC-01).
- [X] T111 Replace ambiguous frame, alias and trailing separator matching in `packages/telemetry/src/{context,sdk}.ts`, tighten the test host filter and recheck all telemetry tests and CC-09 on the diff (NFR-OBS-01/02, NFR-SEC-01).

### Release branch telemetry subprocesses (CC-09, NFR-OBS-05)

- [X] T112 [US5] Reproduce the broken pipe in `scripts/test/telemetry-tooling.test.mjs` and characterize explicit input and child failures (NFR-OBS-05, FR-029).
- [X] T113 [US5] Fix input handling in `scripts/telemetry.mjs`, verify the registry diff and recheck CC-09 on the tooling-only diff (NFR-OBS-05, FR-029).

### Credential masking test data (FR-038, NFR-SEC-01, DEV-10, CC-09)

- [X] T114 Replace the provider-shaped literal in `packages/telemetry/test/content-mode.test.ts` with synthetic input, verify bare-token and trailing-value masking in the telemetry suite, scan tracked files and review the harness boundary.
- [X] T115 Correct the T114 fixture's string syntax in `packages/telemetry/test/content-mode.test.ts` after CI lint failure and recheck masking and CC-09 (FR-038, NFR-SEC-01).
