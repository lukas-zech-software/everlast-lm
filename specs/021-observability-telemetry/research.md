# Research: Observability & Telemetry (Package 4.5.7)

**Feature**: `specs/021-observability-telemetry` | **Date**: 2026-12-14 | **SRS**: `NFR-OBS-01..05`, `NFR-SEC-01`, `Gate v4.5` #5
**Governing decisions**: `D28`, [ADR-001](../../docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md) and its adoption record.

Each item lists **Decision**, **Rationale**, **Alternatives considered** and **Evidence** (how it was verified on
2026-12-14). "Verified" means checked against an installed artefact, a pulled image or a command; "documented" means
read in vendor docs; "unverified" items carry a verification task.

---

## R1 — Collector image and `spanmetrics` (`NFR-OBS-02`, `NFR-OBS-03`; ADR-001 §6.1)

- **Decision**: Use the Google-Built OpenTelemetry Collector `otelcol-google:0.166.0`, pinned by digest
  `sha256:0636f9e9b777de1ac52107ee3d527ba01ac58667b609638cccaa80d7e9c916f8`. No contrib or `ocb` image.
- **Rationale**: The image ships every component the design needs: `otlp` receiver, `memory_limiter`, `batch`,
  `resourcedetection`, `metricstarttime`, `transform`, the `spanmetrics` connector, `otlphttp` and `otlp` exporters,
  `googlemanagedprometheus` exporter, `googleclientauth` and `health_check` extensions, and the `env` config provider.
  ADR-001's decision rule therefore selects the Google image.
- **Alternatives**: `otel/opentelemetry-collector-contrib` (larger, not Google-supported); custom `ocb` build (extra CI
  image pipeline). Both unnecessary.
- **Evidence (verified)**: `docker run --entrypoint /otelcol-google <image> components` lists `spanmetrics`
  (`spanmetricsconnector v0.166.0`), `googleclientauth`, `health_check`, `otlphttp`, `googlemanagedprometheus`,
  `metricstarttime`, `transform`; providers include `env`, `file`, `googlesecretmanager`. The image entrypoint carries
  feature gates (`exporter.googlemanagedprometheus.intToDouble`, …); overriding only the container **args** keeps them.

## R2 — Exemplars through the Telemetry API (`NFR-OBS-02`, `NFR-OBS-03`, `Gate v4.5` #5c)

- **Decision**: Export spanmetrics-derived histograms (with exemplars) to the Telemetry API (`telemetry.googleapis.com`),
  the path Google now recommends. Keep a deploy-time switch (`otel_metrics_backend = "telemetry_api" |
  "managed_prometheus"`) that routes the **derived** metrics pipeline through the `googlemanagedprometheus` exporter
  instead, whose README states it sends "metrics (including trace exemplars)". The cut-over verification (#5c) decides;
  the default stays `telemetry_api`.
- **Rationale**: Managed Service for Prometheus stores exemplars on histogram (Distribution) points for 24 months and
  needs `project_id`, `trace_id`, `span_id` on the exemplar to link to Cloud Trace. The Telemetry API maps OTLP
  histograms to Distributions but its reference does not mention exemplars, so ingestion is **unverified**. The fallback
  exporter is in the same image, so switching costs one variable and the `roles/monitoring.metricWriter` role.
  Naming differs per path (Telemetry API keeps dots and adds no suffixes; the exporter converts to underscores and
  appends unit/`_total` suffixes), so the Weaver catalog template takes the backend as a parameter and renders the
  matching PromQL, and the dashboard is generated from the same parameter.
- **Alternatives**: SDK-side exemplars (blocked by `opentelemetry-js#5147`; `sdk-metrics` 2.12 has filter classes but
  the OTLP transformer never serialises exemplars — verified in Context7 source excerpts); attribute-only drill-down
  (owner rejected 2026-12-14 in favour of spanmetrics).
- **Evidence**: documented — MSP exemplars page; Telemetry API `v1.metrics` reference (histogram mapping, delta accepted,
  no exemplar statement); `googlemanagedprometheus` exporter README; `setup-otel` page ("no longer recommended").
- **Escalation rule (`D24`)**: if neither path shows exemplars on `dev`, do not build custom plumbing: record a `DEV-xx`
  recalibration of Gate v4.5 #5c to attribute-based drill-down and flow it back to SRS §5.4, the card and `D28`.

## R3 — `worker` telemetry under CPU throttling (`NFR-OBS-01`, FR-034, `CC-08`)

- **Decision**: Keep `worker` on request-based billing (`cpu_idle = true`). At the end of every `/tasks/drain` request,
  before the HTTP response, `worker` calls `forceFlush()` on its tracer and meter providers (bounded by 5 s). The
  worker's collector pipeline has **no `batch` processor** and its exporters run with `sending_queue.enabled: false`,
  so the OTLP receiver returns only after Google accepted the data; the flush therefore completes inside the request.
  `spanmetrics` keeps `metrics_flush_interval: 15s`; its derived worker series are emitted when the instance next has
  CPU (next task) or during the 10 s `SIGTERM` window. The collector sidecar on `worker` gets a **startup probe only**
  (no liveness probe), because Cloud Run requires instance-based billing for health-check probes outside requests.
- **Rationale**: Cloud Run allocates CPU to all containers, sidecars included, only while a request is in flight,
  at startup and during the 10 s shutdown window. A synchronous flush keeps spans and SDK metrics complete without
  paying for idle CPU. Derived worker latency series may lag by one task; that is acceptable for a hobby deployment and
  the Gate #5 check uses an `api` chat turn.
- **Alternatives**: instance-based billing for `worker` (simplest, but bills every idle tail of up to ~15 min per scale-up,
  `D24`/`CC-08` cost pressure) — rejected; recorded as the fallback if the cut-over check shows systematic loss.
  In-app duration metrics for `worker` only (two mechanisms for one signal) — rejected.
- **Evidence (documented)**: Cloud Run container contract ("CPU is always allocated to all containers including
  sidecars … as long as the revision is processing at least one request"; `SIGTERM` gives 10 s of CPU); billing
  settings (health-check probes require instance-based billing; OpenTelemetry agents named as background work).
- **`api`**: already `cpu_idle = false` (`D16`), so its collector runs normally with `batch`, startup and liveness probes.

## R4 — EU storage per signal (`D3`, `D28`, Constitution VI)

| Signal | Storage | Decision | Evidence |
| :- | :- | :- | :- |
| Traces | Observability bucket `_Trace` | Pin to `europe-west4`: enable `observability.googleapis.com`, set `google_observability_project_settings.default_storage_location = "eu"` and manage `google_observability_bucket` `_Trace` in `europe-west4` **before** the first span is written. If the location differs, stop. [Google’s one-time reprovisioning procedure](https://docs.cloud.google.com/trace/docs/reprovision-observability-bucket) destroys stored traces and requires separate owner approval before import. | Documented (observability-bucket locations list `eu` and `europe-west4`; defaults apply to new buckets only); provider docs for both resources (Context7). |
| Logs | Log bucket | `_Default` cannot be relocated. Create `everlast-<env>-logs` in `europe-west4` with Log Analytics (`enable_analytics = true`), route the Cloud Run logs of `api`, `worker`, `render`, `web` there with a project sink, and exclude them from `_Default`. Logs written before the switch stay in `global` (pre-existing state, content-free under `NFR-SEC-01`). | Documented ("You can't change the location of existing buckets"; new bucket + sink redirect). |
| Metrics | Cloud Monitoring / MSP (Monarch) | Cannot be pinned ("a global product"). **Approved exception** (`D28`, owner 2026-12-14): content-free time series (IDs, enums, counts, durations; exemplars carry trace/span IDs only). | Documented (region-support). |
| Cloud Run request logs, audit logs | `_Required` / `_Default` | Unchanged; outside this package. | — |

The region map (`docs/gemini-model-region-map.md`, new "Telemetry storage" section) records each row and the exception.

## R5 — Instrumenting an ESM, type-stripped Node 26 runtime (`NFR-OBS-01`)

- **Decision**: A preload module `@everlast-lm/telemetry/register` starts the SDK via `node --import`, registers the
  `import-in-the-middle` loader hook (`module.register("@opentelemetry/instrumentation/hook.mjs")`) for ESM imports, and
  enables these instrumentations only: `undici` (all `fetch`, via diagnostics channels), `http` (inbound server spans
  and Node `http` clients), `pg`, `express`/`nestjs-core` for `api`. Everything else (including `fs`) is off.
- **Rationale**: `api` runs compiled ESM (`apps/api/dist`, source maps already on in `tsconfig.build.json`) and loads
  workspace packages as TypeScript through Node 26 type stripping; `worker` runs TypeScript directly. Type stripping
  replaces types with whitespace, so line numbers in packages are exact without source maps; `api` needs
  `--enable-source-maps`. `@google/genai`, ADK and `gaxios` 8.3 (used by `@google-cloud/storage` and
  `google-auth-library`) all call `globalThis.fetch`, so the `undici` instrumentation sees every Google call without
  monkey-patching (verified: `gaxios` 8.3.2 calls `globalThis.fetch`).
- **Risk and test-first spike**: whether `import-in-the-middle` patches `pg` and `node:http` under Node 26 type stripping
  is **unverified**. The first implementation task is a failing integration test that boots `api` and `worker` with an
  in-memory exporter and asserts server, `pg` and `undici` spans. Fallback if `pg` cannot be patched: a Kysely plugin
  (`packages/db`) that opens client spans around queries; for HTTP server spans, a NestJS middleware and the worker
  request handler create them manually.
- **Versions**: align with the OpenTelemetry versions ADK 2.5.0 already installs: `@opentelemetry/api` 1.10,
  `sdk-trace-node`/`sdk-metrics`/`resources`/`core` 2.12, OTLP exporters 0.223, `semantic-conventions` 1.43;
  instrumentation packages at the matching contrib release.
- **Spike outcome (T007, 2026-12-15; flow-back)**: the preload works in both runtimes, so the fallback is not needed.
  `apps/api/test/telemetry/instrumentation-spike.integration.test.ts` is green against PostgreSQL:
  - *Specifier*: the repository-relative path `./packages/telemetry/src/register.ts`. The bare
    `@everlast-lm/telemetry/register` fails with `ERR_MODULE_NOT_FOUND` from the image working directory `/app` (the
    root manifest does not depend on the package). Image CMDs: `api` `node --enable-source-maps --import
    ./packages/telemetry/src/register.ts apps/api/dist/main.js`; `worker` `node --import
    ./packages/telemetry/src/register.ts scripts/start.mjs`; `scripts/dev.mjs` uses the same flags.
  - *Loader hook*: `import-in-the-middle` 3.7.1 synchronous hooks (`register-hooks.mjs`, `module.registerHooks`), not
    `module.register`. The hook must be restricted to `pg`, `pg-pool`, `express`, `http`, `https`: unrestricted, it broke
    ESM named re-exports of the workspace packages (`DEFAULT_NOTEBOOK_TITLE` from `@everlast-lm/contracts`).
  - *Instrumentations*: `instrumentation-nestjs-core` 0.70 supports Nest `<12` only (the repo runs 12.6), so it is not
    installed. `instrumentation-express` sets `http.route` on the server span even with every layer type ignored, so
    the layer spans are off. `instrumentation-pg` runs with `requireParentSpan: true`, otherwise background pollers
    create root `pg` spans. The HTTP, undici and pg instrumentation metrics are dropped by views (R12 covers them).
  - *Builtins loaded early*: when `node:http` is imported before the SDK starts, the import hook never sees it.
    `startTelemetry` therefore `require`s `http`/`https` once after enabling; the instrumentation patches
    `Server.prototype.emit` globally and guards against double patching.
  - *Harness mode*: span-tree tests run **in-process** (`createInMemoryTelemetry()` in `@everlast-lm/testkit/telemetry`,
    real SDK pipeline including the export filter, in-memory exporters), started before the code under test imports
    `pg`. Child processes with the OTLP JSON receiver are used only for entry-point tests.

## R6 — ADK 2.5.0 built-in telemetry (`NFR-OBS-01`, `NFR-OBS-02`, `NFR-SEC-01`)

- **Decision**: Reuse ADK's own spans and metrics (agent `invoke_agent …`, tool `execute_tool …`, inference spans with
  `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.finish_reasons`, `gen_ai.usage.input_tokens`,
  `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, `gen_ai.usage.reasoning.output_tokens`; metrics
  `gen_ai.invoke_agent.duration`, `gen_ai.execute_tool.duration`, …). They flow into the global providers that the
  telemetry bootstrap registers. Content capture is forced off: before ADK loads, the bootstrap sets
  `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=NO_CONTENT` and `ADK_TELEMETRY_IGNORE_RUN_CONFIG=true` (a
  per-run `captureMessageContent` override would otherwise win), and logs one warning if the environment had another
  value. No ADK experimental features are enabled.
- **Evidence (verified in `node_modules/@google/adk/dist/esm/telemetry`)**: `config.js` reads the env var (default
  `NO_CONTENT`), honours `RunConfig.captureMessageContent` unless `ADK_TELEMETRY_IGNORE_RUN_CONFIG` is truthy; tool spans
  add `gen_ai.tool.call.arguments`/`result` and inference spans add `gen_ai.input.messages`/`output.messages` only when
  content capture is on. ADK emits OTel logs only through a registered `LoggerProvider`; none is registered.
- **Defence in depth**: the export-time attribute allowlist (R8) drops content attributes even if capture were enabled.
- **Implementation flow-back (T025/T034, 2026-12-15, verified with the ADK transport stubbed)**:
  - ADK labels Gemini spans `gen_ai.provider.name=gcp.gemini` unless `GOOGLE_GENAI_USE_ENTERPRISE` is set, even with
    `vertexai: true`. Every Everlast Gemini call goes through Vertex AI (`D23`), so `CodeLocationSpanProcessor` rewrites
    `gcp.gemini` to `gcp.vertex_ai`; the runtime environment is left unchanged.
  - A run also emits an `invoke_workflow <agent>` span and a `gen_ai.invoke_workflow.duration` metric; the metric is a
    library signal to declare in `everlast-library.yaml` (US2/US6 registry work).
  - ADK lowercases finish reasons (`["stop"]`).
  - The grounded and code-correction agents use no ADK tools (the sandbox runs outside ADK), so no `execute_tool …`
    span occurs. A corrected compute turn shows a second `invoke_agent code_correction` span with its inference span
    in the same trace; T025 asserts that instead.

## R7 — GenAI conventions and token metrics (`NFR-OBS-02`, `NFR-OBS-04`; ADR corrections)

- **Decision**:
  - `gen_ai.provider.name = "gcp.vertex_ai"` on every Gemini span (replaces deprecated `gen_ai.system`).
  - Token histograms per the pinned semconv-genai v0.1.0 (R13): `gen_ai.client.inference.operation.input_tokens` and
    `…output_tokens` for `generate_content`, `gen_ai.client.embeddings.operation.input_tokens` for embeddings; each a
    **Histogram** in `{token}`. *Implementation flow-back (2026-12-15)*: v0.1.0 deprecates `gen_ai.client.token.usage`
    and excludes `gen_ai.token.type` from dependency resolution, so the registry cannot reference them; ADK 2.5.0 emits
    neither, so nothing depends on the old name.
  - `everlast.genai.token.usage`: Counter, unit `{token}`, attributes provider, model, operation, `everlast.feature`,
    `everlast.token.kind` ∈ `input | output | cache_read_input | reasoning_output`, and — only when the call ran for a
    notebook — `everlast.notebook.id` and `user.id`. This single counter covers FR-015's cached/thinking detail and
    FR-023's notebook token counter.
  - Tokens are recorded by one `GenAiTokenSpanProcessor` at span end from the `gen_ai.usage.*` attributes, for ADK spans
    and for spans of the shared `withGenAiSpan` wrapper alike; feature, notebook and user come from a telemetry context
    captured at span start. One recording path prevents double counting.
  - Gemini duration and errors come from `spanmetrics` over those spans (exemplars), not from a duplicate SDK histogram
    (`gen_ai.client.operation.duration` is not emitted by the SDK; ADR-001 §5.2).
- **Rationale**: semconv compliance for standard dashboards plus one project counter for the extra dimensions; the
  ADR's "SDK Counter" for `gen_ai.client.token.usage` conflicts with semconv and is corrected in the adoption record.
- **Evidence**: semconv registry (deprecated `gen_ai.system`, histogram definitions); ADK attribute names (R6).
- **Implementation flow-back (T040–T047)**: token counts follow ADK 2.5's `TokenUsage`: input is prompt plus tool-use
  prompt tokens (cached tokens included), output is candidate plus reasoning tokens, and finish reasons are lowercased,
  so ADK spans and `withGenAiSpan` spans agree. `GenAiTokenSpanProcessor` counts only inference and embedding spans
  (`invoke_agent`/`invoke_workflow` spans may repeat aggregated usage). Embedding tokens come from Vertex AI's
  `statistics.tokenCount` per embedding. Shared clients fix their own feature with `runWithFeature`, which keeps the
  caller's notebook, user and code location; the user reaches the counter through the processor, never as a span
  attribute. Ingestion usage carries the notebook only (sources store no owner).

## R8 — Content-free enforcement (`NFR-SEC-01`, FR-030, FR-032)

- **Decision**: An export-time **attribute allowlist** generated from the Weaver registry wraps the span exporter: every
  exported span keeps only declared attributes (resource, span, event); `exception.message` is dropped and
  `exception.stacktrace` keeps frame lines only (header removed, as `logFailure` does). Client-span URLs (`url.full`,
  `url.path`, `url.query`, `server.address` of non-Google hosts) are not on the allowlist. Metric attributes are set only
  by generated helpers. The allowlist can be switched off **only** by `TELEMETRY_ATTRIBUTE_FILTER=off`, which only the
  live-check CI job sets (so live-check sees and reports undeclared attributes).
- **Rationale**: an allowlist at the single export choke point fails safe for future library attributes; combined with
  live-check it keeps registry, code and privacy aligned.
- **Alternatives**: denylist redaction (misses new attributes); per-instrumentation hooks only (scattered).
- **Logs**: the shared structured logger writes only `severity`, `message`, trace fields, `sourceLocation` and
  caller-supplied context restricted to IDs/enums/counts (existing `FailureContext` rule); `logFailure`'s message policy is
  kept.
- **Implementation flow-back (T063, T065; 2026-12-15)**: library attributes the allowlist removes are declared in the
  registry group `registry.everlast.dropped` (17 today: client and peer addresses, user agent, URL parts, SQL text and
  namespace, `exception.message`, ADK agent description and IDs). The group is not on the generated allowlist, so nothing
  in it is exported; it exists so live-check, which receives raw spans, reports 100 % declared and fails on any new
  library attribute until it is classified. The testkit tees raw spans to Weaver and filtered spans to its in-memory
  exporter, so integration assertions still see exactly what production exports.

## R9 — Google Cloud service classification (`NFR-OBS-02`, FR-012)

- **Decision**: A table-driven classifier maps the request host (and, where needed, the path prefix) to
  `gcp.client.service` (semconv attribute) and `everlast.gcp.operation` (bounded enum per service), applied in the
  `undici`/`http` request hooks; Cloud SQL queries get `gcp.client.service = "cloudsql"` via the `pg` instrumentation
  hook. Hosts found in the code (2026-12-14 grep):

| Host | `gcp.client.service` | Example operations |
| :- | :- | :- |
| `aiplatform.eu.rep.googleapis.com`, `europe-west4-aiplatform.googleapis.com` | `aiplatform` | `generate_content`, `count_tokens`, `embed_content`, `sandbox_execute`, `sandbox_create`, `sandbox_delete` |
| `modelarmor.europe-west4.rep.googleapis.com` | `modelarmor` | `sanitize_user_prompt`, `sanitize_model_response` |
| `storage.googleapis.com` | `storage` | `upload`, `download`, `delete`, `sign_url` |
| `cloudtasks.googleapis.com` | `cloudtasks` | `create_task` |
| `run.googleapis.com` | `run` | `run_job`, `get_operation` |
| `identitytoolkit.googleapis.com` | `identitytoolkit` | `accounts_lookup`, `accounts_update`, `config` |
| `securetoken.googleapis.com`, `www.googleapis.com/robot/v1/metadata/x509/securetoken…` | `securetoken` | `public_keys` |
| `secretmanager.googleapis.com` | `secretmanager` | `access_version`, `add_version` |
| `www.googleapis.com/drive/v3` | `drive` | `files_get`, `files_export`, `operations_get` |
| `oauth2.googleapis.com` | `oauth2` | `token` |
| Cloud SQL (`pg`) | `cloudsql` | `query` (statement type only) |
| other `*.googleapis.com` | `other` | `other` |
| non-Google | — (no `gcp.client.service`, no host) | — |

- A contract test greps `apps/` and `packages/` for `googleapis.com` hosts and fails when one lacks a classifier row
  (FR-012, SC-004). The metadata server (`metadata.google.internal`, token refresh) is classified `metadata` and excluded
  from derived metrics to avoid noise.
- **Implementation flow-back (T043, T044)**: the metadata server is never traced (`UNTRACED_HOSTS`), so no metric
  exclusion is needed. Storage `sign_url` is `iamcredentials`/`sign_blob` on Cloud Run; Drive operation polls are
  `get_operation`; `securetoken.googleapis.com/v1/token` is `token`. Regional hosts (`europe-west4-aiplatform`,
  `eu-documentai`) are matched on the label after the location prefix; `www.googleapis.com` is split by path (Drive,
  Secure Token keys, Storage). Classification runs in the instrumentations' start hooks; the export allowlist removes the
  host and URL of non-Google destinations. gaxios (auth library, Cloud Storage, `client.request` adapters) uses
  node-fetch over `node:https`, so the `http` instrumentation, not `undici`, sees those calls; the T043 double routes both.

## R10 — Trace propagation through the job outbox (`NFR-OBS-01`, FR-003)

- **Decision**: Jobs reach `worker` through the Postgres outbox (`jobs.payload jsonb`), not 1:1 through Cloud Tasks (a
  drain task wakes the worker; one drain processes many jobs). The single enqueue function (`packages/db/src/jobs.ts`) therefore stores the W3C
  `traceparent` of the active span in the job payload under the optional string key `traceparent` (payloads are
  `Record<string, string>`); `worker` starts each job span as a **child** of
  that context, so ingestion and Studio jobs appear in the originating trace. The drain request itself gets its own
  server span. `render` jobs receive the job's `traceparent` as an environment override and write it into their log
  lines (`logging.googleapis.com/trace`); they export no spans. No migration: `payload` is already `jsonb`; job logic ignores the extra key.
- **Implementation flow-back (T035)**: `withJobSpan` (CONSUMER, `job {kind}`) carries `everlast.job.kind`,
  `everlast.job.attempt` and, when the payload has `notebook_id`, `everlast.notebook.id`; ingest and sync jobs (whose
  payloads carry only the source or operation) set the notebook once they load it. A handler error is logged through
  `logFailure` with `messages: "none"`; the old line logged the raw error message. The render job gets
  `GCP_PROJECT_ID` (infra) so its trace field can name the project.
- **Alternatives**: Cloud Tasks header propagation (does not survive the outbox batching); span links only (weaker
  waterfall); a new `trace_context` column (schema change for no benefit).

## R11 — Structured logging (`NFR-OBS-01`, FR-006/007)

- **Decision**: No new logging library. `@everlast-lm/telemetry` exports a framework-free JSON log writer (one line per
  entry on stdout, `ERROR`/`CRITICAL` on stderr) that adds trace fields from the active span and `sourceLocation` from
  the first stack frame outside the logger (repository-relative path, `.ts` line via type stripping or source maps).
  `apps/api` wraps it in a NestJS `LoggerService` adapter (level mapping FR-007) and passes it to `NestFactory.create`;
  `packages/cloud` `logFailure` writes through it; `worker` and `render` replace their ad-hoc `console.*` JSON lines.
- **Alternatives**: `pino`/`nestjs-pino` (new dependency and its own serialisation; no gain at hobby scale).
- **Implementation flow-back (T031–T036)**:
  - `writeLogEntry(severity, message, context?, { boundary })` resolves the source location with
    `Error.captureStackTrace(…, boundary)`, so `logFailure` and the Nest adapter report their caller.
  - Context values are primitives only (contract), so the Studio report diagnostic joins its section keys into one
    string.
  - The Nest adapter logs an error that comes with a stack as `Unhandled error` plus frame lines, because the
    exception message may quote user text.
  - The remaining ad-hoc `console.*` JSON lines in `apps/api` (code-execution reconcile, job notifier) and
    `packages/{cloud,studio}` (structured generation, report model) also go through `writeLogEntry`.
  - `startTelemetry` sets the log project from `GCP_PROJECT_ID`. Every span processor is wrapped in
    `GuardedSpanProcessor` (FR-031), because the SDK calls processor hooks unguarded.

## R12 — Collector configuration delivery (`D28`, FR-033)

- **Decision**: OpenTofu renders the collector YAML from `infra/modules/compute/otel/collector.yaml.tftpl` (variables:
  project ID, batch on/off, metrics backend) and passes it to the sidecar as the env var `OTELCOL_CONFIG` with args
  `--config=env:OTELCOL_CONFIG`. No Secret Manager secret, no extra IAM. CI validates both rendered variants with
  `otelcol-google validate` in Docker.
- **Alternatives**: Secret Manager volume (Google's sample; adds a secret and accessor role); custom image with baked
  config (extra build pipeline).
- **Base**: Google's Cloud Run recipe (OTLP receiver on the IPv4 loopback `127.0.0.1`, `memory_limiter`, `resourcedetection` `gcp`,
  `resource/gcp_project_id`, `metricstarttime`, the two `transform` processors, `googleclientauth`, `health_check` on
  `13133`) plus the `spanmetrics` connector. Exporters: OTLP to `telemetry.googleapis.com` for traces and metrics.
  `spanmetrics`: `histogram.unit: s`, explicit buckets `0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60, 120`,
  exemplars on (`max_per_data_point: 5`), `aggregation_cardinality_limit: 500`, dimensions `http.request.method`,
  `http.route`, `http.response.status_code`, `gcp.client.service`, `everlast.gcp.operation`, `gen_ai.provider.name`,
  `gen_ai.request.model`, `gen_ai.operation.name`, `everlast.feature`, `error.type` — never `code.*`, URLs or IDs.

## R13 — Weaver toolchain (`NFR-OBS-05`)

- **Decision**: Pin Weaver `v0.29.0` (container image by digest in CI; same version locally through `pnpm telemetry:*`
  scripts that call Docker). Registry at `telemetry/registry/` with dependencies on `semantic-conventions` `v1.45.0`
  (`model/`) and `semantic-conventions-genai` `v0.1.0`. Templates at `telemetry/templates/` generate
  `packages/telemetry/src/generated/*.ts` (names, enums, typed record helpers, attribute allowlist) and
  `docs/TELEMETRY_CATALOG.md`. CI job `telemetry` runs: `weaver registry check`; regenerate and `git diff --exit-code`;
  `weaver registry diff` against the PR base (fails on removed/renamed signals or changed unit/instrument without
  `deprecated`); `weaver registry live-check --input-source otlp --otlp-grpc-port 4317 --admin-port 4320 --output http`
  while the telemetry integration tests export over OTLP gRPC to it, then `POST /stop`, `GET /report`, fail on
  violations. A grep check rejects hand-typed custom names (`everlast.` / `gen_ai.` string literals) outside
  `generated/`.
- **Implementation flow-back (T004, T013, T014; 2026-12-15)**:
  - The manifest is `telemetry/registry/manifest.yaml` with `file_format: definition_manifest/2.0`
    (`registry_manifest.yaml` is legacy in v0.29.0). It needs both direct dependencies: the GenAI registry alone
    exposes only the core attributes it references itself (`http.route`, `user.id`, `code.*`, `db.*` did not resolve).
  - Metric groups carry `annotations.everlast.source` (`sdk` / `collector` / `library`) and `query_by`. The
    TypeScript `METRICS` helper lists only `sdk` metrics; the catalog renders PromQL for both metrics backends (R2)
    from `query_by`.
  - `weaver registry diff` does not report unit or instrument changes, so a third template target, `signals`, emits
    `{metrics: [{name, unit, instrument}]}` for head and base, and `scripts/telemetry.mjs` compares them.
  - Library metrics: ADK's four default metrics are declared in `telemetry/registry/everlast-library.yaml` as ADK
    records them (call counts in unit `1`). The HTTP and pg instrumentation metrics are dropped by SDK views because
    spanmetrics M1/M2 cover them (R12).
- **Implementation flow-back (T061–T065; 2026-12-15)**:
  - `weaver registry diff --diff-format json` (v0.29.0) reports `{head, baseline, changes: {metrics, registry_attributes,
    spans, events, entities}}`; the evaluator reads `changes` and also fails on any base metric missing from head.
  - The literal check parses TypeScript instead of grepping, so comments never count; `apps/web` is out of scope.
  - live-check runs Weaver in Docker with `--otlp-grpc-address 0.0.0.0` behind loopback-only published ports; only
    `violation` advices and `seen_non_registry_*` names fail.
  - ADK 2.5.0 records `gen_ai.invoke_workflow.duration` unconditionally; it is declared in `everlast-library.yaml`.
- **Rationale**: live-check listens on OTLP gRPC only, so the tests use the gRPC trace and metric exporters in that job;
  everything runs at `$0` without cloud access.
- **Evidence**: Weaver docs (Context7: live-check options, admin API, stop conditions, `--fail-on`); release tags via
  `gh api` (Weaver v0.29.0 2026-12-03; semantic-conventions v1.45.0; semantic-conventions-genai v0.1.0).

## R14 — IAM and APIs (`D28`, FR-033, `CC-07`)

- **Decision**: `roles/telemetry.writer` for the `api` and `worker` service accounts (contains
  `telemetry.traces.write`, `monitoring.timeSeries.create`, `logging.logEntries.create` — verified with
  `gcloud iam roles describe`). `roles/serviceusage.serviceUsageConsumer` is **not** granted: the service accounts call
  APIs in their own project, where usage is billed to that project; add it only if the cut-over shows
  `USER_PROJECT_DENIED`. `roles/monitoring.metricWriter` only when `otel_metrics_backend = "managed_prometheus"`.
  APIs added to `infra/modules/project_services`: `telemetry.googleapis.com`, `observability.googleapis.com`
  (`cloudtrace`, `monitoring`, `logging` are already enabled).

## R15 — Proportionality (`D24`, `CC-08`)

- `pnpm check:kpi-sanity -- --include-specs` (2026-12-14): 0 failures, 1 pre-existing warning
  (`specs/018-curation-text-studio/research.md:181`), none in this feature.
- No new latency targets; Gate #5b/#5c is one manual check (`N = 1`). Telemetry tests run locally with in-memory or
  Weaver OTLP receivers. Costs are usage-based; the sidecar scales to zero with its service.
