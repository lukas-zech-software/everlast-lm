# Package 4.5.7 — Observability & Telemetry

- **Release:** v4.5
- **Goal:** Give the rebuilt `api` and `worker` correlated traces, metrics and logs in Google Cloud Observability, covering every Google Cloud call (Gemini on Vertex AI above all), HTTP performance and per-notebook usage, with a schema-governed telemetry registry ([ADR-001](../../../docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md), `D28`).
- **FRs:** `NFR-OBS-01`, `NFR-OBS-02`, `NFR-OBS-03`, `NFR-OBS-04`, `NFR-OBS-05` (SRS §4.4)
- **Gate criteria (SRS §5.4):** Gate v4.5 #5; the local suites of Gates v1.0–v4.0 keep passing unchanged (Gate v4.5 #1).
- **Out of scope:** Alerting policies, uptime checks and SLOs; BigQuery sinks and Looker Studio reports; browser telemetry (real-user monitoring) in `apps/web`; OTLP export from `apps/render`; `staging` and `prod` environments; SDK-side metric exemplars (blocked upstream by `open-telemetry/opentelemetry-js#5147`).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including the [integration branch](../README.md#integration-branch-v45). This package starts after package 4.5.5 has merged into `release/v4.5`. The `dev` cut-over, the Gate v4.5 live evaluation and the merge into `main` (package 4.5.5 duties) run after this package has merged (`D28`).

## Binding rules for every card in this package

- **Content-free telemetry (`NFR-SEC-01`, grill F5).** No span, span event, metric, log entry or resource attribute contains prompts, source or chunk text, model output, note text, notebook or source titles, file or object names, URLs of web sources, query strings, email addresses, credentials, OAuth codes or signed URLs. Allowed: internal IDs (UUIDs), enums, counts, sizes, durations, status codes, model names, Google API host names and bounded operation names. GenAI message-content capture stays off: telemetry startup forces `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT` to `NO_CONTENT` and logs one warning if the environment set another value. Exception messages on spans follow the `logFailure` message policy: none where an error may quote model, source or document text. *Development exception ([`DEV-10`](../../System_Requirements_Specification_Gemeni_Notebook.md#55-dokumentierte-spezifikationsabweichungen-spec-deviation-log), [`D29`](../../../docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15), 2026-12-15): on `dev` only, the deploy-time content mode `full` logs and traces complete error details and GenAI content; credentials stay masked and metrics stay content-free. The rule above holds unchanged in the default mode `redacted`, and the open deviation blocks every production release.*
- **Telemetry never changes behaviour.** A telemetry failure (collector down, export error, full queue, invalid attribute) never fails, delays beyond the bounds below, or alters a user action, HTTP response, job outcome or C-01..C-03 data.
- **Scope of services.** OTLP export applies to `apps/api` and `apps/worker` on Cloud Run. `apps/render` writes structured logs only (isolated network, no egress). `apps/web` relies on Cloud Run's built-in request metrics.
- **Cardinality.** File paths and line numbers never appear as metric labels. URL paths with IDs never appear as metric labels; routes use templates. Non-Google host names never appear as metric labels. The only ID labels allowed are the notebook and user labels of `NFR-OBS-04`, bounded by admin-created accounts (`D22`), owner-only use until v6 and at most 100 notebooks per user (`FR-WM-07`).
- **Residency (`D3`, `D28`).** Telemetry storage is pinned to the EU wherever Google Cloud allows it; every signal that cannot be pinned is listed in the region map as an owner-approved exception for content-free telemetry.
- **Registry first (`NFR-OBS-05`).** Every custom signal in the cards below is declared in the Weaver registry before code emits it.

---

### NFR-OBS-01 — Distributed tracing & trace-correlated logs

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.7 |
| Priority (within package) | P1 |
| Actors | Owner (as operator); no end-user change |
| Depends on | `FR-PL-01`, `NFR-SEC-01`, `C-02`, `C-03` |
| Evidence status | Not applicable: owner requirement (`D28`, ADR-001), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* `api` and `worker` shall start the OpenTelemetry SDK before any other module is loaded and export spans over OTLP to the collector sidecar on `127.0.0.1`, which forwards them to Cloud Trace through `telemetry.googleapis.com`.
- *Event:* When `api` receives an HTTP request or `worker` receives a task, the service shall create a server span; when the request carries a W3C `traceparent` header, the span shall continue that trace.
- *Event:* When `api` enqueues a Cloud Task or starts a Cloud Run job, it shall propagate the trace context, so that `worker` spans and `render` log entries join the originating trace.
- *Ubiquitous:* Every ADK agent run, tool call, Gemini call, other Google Cloud call and Cloud SQL query shall appear as a child span of the active request or task span.
- *Ubiquitous:* GenAI and ADK spans shall carry `code.file.path` (repository-relative `.ts` path), `code.line.number` and `code.function.name` of the calling application code.
- *Ubiquitous:* Every log line written by `api`, `worker` and `render` shall be one JSON object with `severity` and `message`. While a span is active, the line shall also carry `logging.googleapis.com/trace` (`projects/<project>/traces/<trace-id>`), `logging.googleapis.com/spanId`, `logging.googleapis.com/trace_sampled` and `logging.googleapis.com/sourceLocation` (`file`, `line`, `function`, resolved to `.ts` sources).
- *Ubiquitous:* NestJS log levels shall map to Cloud Logging severities: `verbose` and `debug` → `DEBUG`, `log` → `INFO`, `warn` → `WARNING`, `error` → `ERROR`, `fatal` → `CRITICAL`.
- *Event:* When the service receives `SIGTERM`, it shall flush buffered spans and metrics before it exits.
- *Unwanted:* If the collector is unreachable or export fails, then the service shall drop telemetry from a bounded queue and keep serving; at most one export-failure warning per minute shall be logged.
- *Optional:* Where telemetry export is not configured (local development, unit and integration tests), the services shall start and behave unchanged; tests may attach in-memory exporters.

**User story:** As the owner operating Everlast LM, I want to follow one request from the HTTP call through the ADK agent and every Gemini and Google Cloud call to its log lines, so that I can find the cause of a slow or failed request without guessing.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Trace sampling | Sampler | Parent-based, always on; must stay at 100 % while `spanmetrics` derives metrics from spans | 100 % |
| OTLP endpoint | URL | Loopback only in Cloud Run | `http://127.0.0.1:4318` |
| Span export queue | Spans | Bounded; drop when full | Plan decides (SDK default 2,048) |
| Shutdown flush | Seconds | Finishes inside Cloud Run's 10 s `SIGTERM` window | ≤ 5 s |
| Health and readiness probes | Requests | Not traced | — |

**Outputs & state**
- Visible: Cloud Trace waterfalls; Logs Explorer entries reachable from a trace through "View logs".
- Persisted: spans in Cloud Trace and logs in Cloud Logging, under Google's retention; nothing in the application database.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: A grounded chat turn yields one connected trace
  Given telemetry export to an in-memory exporter
  When the owner submits a chat turn on notebook N with explicit Ready sources
  Then one trace contains the HTTP server span, the ADK agent span, the Gemini call span and the Cloud SQL query spans
  And the Gemini call span carries code.file.path, code.line.number and code.function.name

Scenario: Log lines carry the active trace
  Given an active request span with trace ID T and span ID S
  When application code logs a warning
  Then the JSON line has severity "WARNING", logging.googleapis.com/trace "projects/<project>/traces/T" and logging.googleapis.com/spanId "S"
  And logging.googleapis.com/sourceLocation points to the .ts file and line that logged

Scenario: Trace context crosses Cloud Tasks
  Given the API enqueues an ingestion task while handling request trace T
  When the worker handles that task
  Then the worker's task span belongs to trace T

Scenario: Collector outage does not affect users
  Given the collector is unreachable
  When the owner uploads a source and submits a chat turn
  Then both succeed with unchanged responses
  And at most one export-failure warning per minute is logged

Scenario: No content reaches telemetry
  Given a chat turn, a Studio report and a web-source ingestion have run
  When all exported spans, metric attributes and log lines are inspected
  Then none contains the prompt, any chunk text, the answer text, a title, a file name, a URL query or an email address
```

**Edge & error cases**
- Inbound request without `traceparent` → a new trace starts.
- Request rejected by authentication → the server span still records status `401`/`403`, without token or identity details.
- Streaming (SSE) responses → the server span ends when the stream ends.
- Process crash without `SIGTERM` → telemetry still buffered is lost; no retry or persistence.
- `render` job → its log lines carry the trace ID passed by `worker`; it exports no spans.

**Measurable criteria**
- Integration tests assert the span tree and attributes for one chat turn, one source ingestion and one Studio generation with in-memory exporters.
- A redaction test feeds known marker strings through prompts, chunks, titles, file names and URLs and finds none of them in any exported span, metric or log line.
- A unit test proves the severity mapping and the trace and `sourceLocation` fields.

**Deviations from reference:** None.

**Out of scope:** Log-based alerting; tail sampling; trace export from `render` and `web`.

**Open questions:** None.

---

### NFR-OBS-02 — Google Cloud service & GenAI metrics

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.7 |
| Priority (within package) | P1 |
| Actors | Owner (as operator) |
| Depends on | `NFR-OBS-01`, `NFR-SEC-01`, `D23` |
| Evidence status | Not applicable: owner requirement (`D28`, ADR-001) |

**Requirement (EARS)**
- *Ubiquitous:* Every outbound call from `api` or `worker` to a Google Cloud service shall be a client span carrying a bounded service name (Vertex AI, Model Armor, Cloud Storage, Cloud Tasks, Cloud Run, Identity Platform, Secure Token, Secret Manager, Google Drive, OAuth, Cloud SQL; any other `googleapis.com` host → `other`) and a bounded operation name.
- *Ubiquitous:* The collector shall derive from these client spans a request count, an error count and a duration histogram per service, operation and outcome, with exemplars that link to the span.
- *Ubiquitous:* Every Gemini call (all through Vertex AI; the Gemini Developer API stays forbidden, `NFR-SEC-01`, `D23`) shall carry the GenAI semantic conventions: `gen_ai.provider.name = gcp.vertex_ai`, `gen_ai.operation.name`, `gen_ai.request.model`, `gen_ai.response.finish_reasons` and the application feature that made the call.
- *Event:* When a Gemini response reports usage metadata, the service shall record token usage by model, token type (input, output and, where reported, cached and thinking) and feature.
- *Ubiquitous:* ADK agent runs and tool calls shall be measured through ADK's built-in OpenTelemetry instrumentation where it meets the content-free rule, instead of duplicate custom wrappers.
- *Unwanted:* If a Gemini response has no usage metadata (error, blocked, cancelled), then the service shall record the call's outcome and duration and no token values.
- *Unwanted:* If a call goes to a host outside `googleapis.com` (for example a web-source fetch, `FR-SI-05`), then its span shall record neither host nor URL in metric dimensions.

**User story:** As the owner paying for Vertex AI and other Google Cloud services, I want token use, latency, errors and finish reasons per model, feature and service, so that I can see what each feature costs and which dependency slows or breaks it.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Duration histogram buckets | Seconds | Must resolve 5 ms DB calls and the 120 s ASR limit (`DEV-07`) | Plan decides; span 0.005 s – 120 s |
| `spanmetrics` cardinality limit | Series per metric | Overflow goes to one overflow series | 500 (ADR-001) |
| Metric export interval | Seconds | ≥ 10 and ≤ 60 | 60 |
| Feature names | Enum | Declared in the registry (for example chat, source-guide, report, mindmap, flashcards, quiz, slides, infographic, embedding, ocr, screening, code-execution) | — |

**Outputs & state**
- Visible: Cloud Monitoring (Managed Service for Prometheus, PromQL) metrics and exemplar links into Cloud Trace.
- Persisted: time series in Cloud Monitoring under Google's retention.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: A Gemini call records tokens and conventions
  Given a model double that returns usage metadata with 1200 input and 300 output tokens and finish reason STOP
  When the chat feature calls Gemini through the shared client
  Then token usage records 1200 input and 300 output tokens for model M and feature "chat"
  And the call span has gen_ai.provider.name "gcp.vertex_ai" and gen_ai.response.finish_reasons ["STOP"]

Scenario: Every Google Cloud dependency is classified
  Given HTTP doubles for every Google Cloud endpoint the code calls
  When each adapter makes one call
  Then each client span carries a service name from the registry enum and never "other" for a known host

Scenario: Failed Gemini call
  Given Vertex AI returns 429
  When a Studio report calls Gemini
  Then the span status is ERROR with error.type "429" and no token usage is recorded
```

**Edge & error cases**
- Retries → each attempt is its own client span; the operation's parent span covers all attempts.
- Streaming Gemini responses → tokens are recorded once, from the final usage metadata.
- Embedding calls → recorded as `embeddings` operations with input tokens where reported.
- New Google host added later → classified `other` until the registry and classifier are updated; the registry check flags it in tests.

**Measurable criteria**
- A contract test lists every Google Cloud host used in `apps/` and `packages/` and fails if one lacks a registry classification.
- Integration tests assert token-usage and duration data for chat, one Studio generator, embeddings and code execution with doubles.

**Deviations from reference:** `gen_ai.provider.name` replaces the deprecated `gen_ai.system` used in ADR-001 (adoption record).

**Out of scope:** Cost in currency (derive from token counts in reports); quota dashboards from Google's own service metrics.

**Open questions:** None.

---

### NFR-OBS-03 — HTTP performance metrics

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.7 |
| Priority (within package) | P1 |
| Actors | Owner (as operator) |
| Depends on | `NFR-OBS-01`, `FR-PL-01`, `NFR-PERF-01` |
| Evidence status | Not applicable: owner requirement (`D28`) |

**Requirement (EARS)**
- *Ubiquitous:* Inbound HTTP requests to `api` and `worker` shall produce a request count, an error count and a duration histogram per HTTP method, route template and status code, with exemplars that link to the server span.
- *Unwanted:* If a request matches no route, then the route dimension shall be a fixed value (for example `unmatched`), never the raw path.
- *Ubiquitous:* Status codes `4xx` and `5xx` shall be distinguishable in the error metrics.

**User story:** As the owner, I want latency percentiles and error rates per API route, so that I can spot slow or failing endpoints and check `NFR-PERF-01` behaviour in production.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Route dimension | Route template | NestJS/Express template, never a concrete path | — |
| Duration buckets | Seconds | Same set as `NFR-OBS-02` | — |
| Health and readiness probes | Requests | Not counted | — |

**Outputs & state**
- Visible: PromQL-queryable request rate, error rate and P50/P95/P99 latency per route.
- Persisted: time series in Cloud Monitoring.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Route templates, not paths
  Given requests to /api/notebooks/{id} for two different notebooks
  When the HTTP metrics are read
  Then both requests count under one route template series

Scenario: Unknown route
  When a client requests a path that matches no route
  Then the request counts under route "unmatched" with status 404
```

**Edge & error cases**
- SSE chat stream → duration covers the whole stream; the time to the first validated answer stays a client-side measurement (`NFR-PERF-01`, `D27`).
- Request aborted by the client → counted with the status the server recorded and outcome `aborted` where the instrumentation reports it.

**Measurable criteria**
- Integration test: the route dimension of every registered NestJS route is a template; no metric attribute value contains a UUID except the `NFR-OBS-04` labels.

**Deviations from reference:** None.

**Out of scope:** Server-side TTFT metric; `web` service HTTP metrics beyond Cloud Run's built-in ones.

**Open questions:** None.

---

### NFR-OBS-04 — Notebook usage metrics

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.7 |
| Priority (within package) | P2 |
| Actors | Owner (as operator and as the measured user) |
| Depends on | `NFR-OBS-02`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-SI-01`, `FR-GC-01`, `FR-NM-01`, `C-03`, `D22` |
| Evidence status | Not applicable: owner requirement (`D28`; per-notebook labels decided 2026-12-14) |

**Requirement (EARS)**
- *Event:* When a user action completes, the service shall increment a usage counter labelled with the notebook ID and user ID (internal IDs) and the action's bounded attributes. Actions: notebook created, opened and deleted; source added (by media type) and removed; chat turn (outcome answered, refused or failed); note saved; Studio generation requested and finished (by artifact type and outcome completed, failed or cancelled).
- *Event:* When a Gemini call made for a notebook reports usage metadata, the service shall add its tokens to a notebook token counter labelled with notebook ID, user ID, token type and feature.
- *Event:* When a usage counter is incremented, the service shall also write one structured log event (`event_name`, notebook ID, user ID, bounded attributes, trace fields) for Log Analytics SQL reports.
- *Unwanted:* If a usage action fails authorization or validation, then no usage counter shall be incremented for it.
- *Unwanted:* If recording usage fails, then the user action shall still succeed.

**User story:** As the owner, I want to see how each notebook is used and how many tokens it consumes, so that I can judge which notebooks and features matter and what they cost.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Notebook label | Internal notebook UUID | Never a title | — |
| User label | Internal user ID | Never an email or display name | — |
| Cardinality bound | Notebooks | ≤ 100 per user (`FR-WM-07`); admin-created accounts only (`D22`) | — |
| Studio artifact type | Enum | The `C-03` registry's generator types | — |

**Outputs & state**
- Visible: per-notebook and per-user usage and token charts in Cloud Monitoring; SQL reports in Log Analytics.
- Persisted: time series and log events under Google's retention. Deleting a notebook stops its series; past points keep the bare ID, which no longer resolves to any content.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: A chat turn counts for its notebook
  Given owner U and notebook N
  When U submits a chat turn on N that is answered
  Then the chat-turn counter for notebook N, user U and outcome "answered" increases by 1
  And one usage log event with event_name for chat turns, notebook N and user U is written

Scenario: Tokens attributed to the notebook
  Given a Studio report on notebook N whose Gemini calls report 5000 input and 800 output tokens
  When the report completes
  Then the notebook token counter for N adds 5000 input and 800 output tokens for feature "report"

Scenario: Rejected actions are not counted
  When a user without access to notebook N tries to open it
  Then the request is rejected and no usage counter changes
```

**Edge & error cases**
- Background work (Source Guides, ingestion) → counted for the notebook that owns the source; the user label is the notebook owner.
- Studio retry → a new requested event; the failed attempt keeps its failed event.
- Calls with no notebook context → no notebook token counter update; the `NFR-OBS-02` token metric still counts them.

**Measurable criteria**
- Integration tests cover each listed action once and the rejected-action case.

**Deviations from reference:** None.

**Out of scope:** End-user analytics UI (v6 analytics dashboard, `FR-WM-07` Enterprise tier); per-user billing.

**Open questions:** None.

---

### NFR-OBS-05 — Telemetry schema governance

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.7 |
| Priority (within package) | P1 |
| Actors | Owner (as developer) |
| Depends on | `NFR-OBS-01..04`, `FR-PL-03` |
| Evidence status | Not applicable: owner requirement (`D28`, ADR-001 §7) |

**Requirement (EARS)**
- *Ubiquitous:* Every custom metric, span, attribute and log event shall be declared in an OpenTelemetry Weaver registry in the repository, with description, unit, instrument, stability, required attributes and a Google Cloud query example; standard conventions (HTTP, database, GenAI) shall be referenced from pinned upstream registries.
- *Ubiquitous:* Weaver shall generate the TypeScript constants and helpers that application code uses for signal and attribute names, and the telemetry catalog `docs/TELEMETRY_CATALOG.md` (signals, sources, units, labels, PromQL and SQL queries).
- *Event:* When CI runs, it shall fail if the registry is invalid, if regenerated code or catalog differ from the committed files, or if `weaver registry live-check` over the OTLP output of the integration tests finds an undeclared signal or attribute or a missing required attribute.
- *Event:* When a pull request removes or renames a signal or changes its unit or instrument without a deprecation entry, CI shall fail and print the `weaver registry diff` report.
- *Ubiquitous:* Application code shall not hand-type custom signal or attribute names; a check shall fail on such literals outside the generated module.

**User story:** As the owner building reports, I want one catalog that always matches what the code emits and where to query it, so that dashboards and reports never break silently.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Weaver version | Pinned release or container digest | Same version locally and in CI | — |
| Live-check compliance | Share of observed signals | 100 % declared; 0 missing required attributes | — |
| CI cost | Minutes, USD | Runs locally and in CI at `$0`; no cloud access | — |

**Outputs & state**
- Visible: `docs/TELEMETRY_CATALOG.md`; CI job results and the live-check coverage report.
- Persisted: registry YAML, generated TypeScript and the catalog in Git.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Undeclared attribute fails CI
  Given code that adds an attribute missing from the registry
  When the integration tests run under live-check
  Then CI fails and names the attribute

Scenario: Drift fails CI
  Given a registry change without regenerated files
  When CI regenerates code and catalog
  Then CI fails because the committed files differ

Scenario: Breaking rename needs a deprecation entry
  Given a pull request that renames a metric without marking the old name deprecated
  When CI compares the registry with the base branch
  Then CI fails and shows the diff report
```

**Edge & error cases**
- Signals emitted by libraries (HTTP, database, ADK) → declared by reference to the pinned upstream registry or listed as accepted library signals; unknown ones fail live-check.
- Weaver unavailable in CI → the job fails (never skipped as passing); report `UNAVAILABLE` only if the runner itself is missing.

**Measurable criteria**
- `weaver registry check`, the regeneration drift check and `weaver registry live-check` pass in CI on the package's final commit.

**Deviations from reference:** None.

**Out of scope:** Weaver-generated code for `apps/web`.

**Open questions:** None.

---

## Package duties

- Infrastructure (`dev` only): collector sidecar on the `api` and `worker` Cloud Run services (startup ordering, health check, image pinned by digest, configuration rendered by OpenTofu into an environment variable), `roles/telemetry.writer` for their service accounts, enabled telemetry APIs, traces and application logs in `europe-west4` (log bucket with Log Analytics), a deploy-time switch for the derived-metrics backend, and one Cloud Monitoring dashboard (GenAI, Google Cloud services, HTTP, notebook usage) built from catalog queries, all in OpenTofu.
- Add the sidecar, IAM, API and verification steps to `docs/deploy-v4.5-cutover.md`, and the Gate v4.5 #5 checks to `specs/020-active-learning-cutover/validation.md` (or this package's validation record) and to the release pull request's checklist.
- Update `docs/gemini-model-region-map.md` (or a telemetry region map) with every telemetry signal's storage location and the approved exceptions.
- Keep the local suites of Gates v1.0–v4.0 green; telemetry tests use in-memory exporters and no cloud access.

## Plan research items (resolved 2026-12-14, [research](../../../specs/021-observability-telemetry/research.md))

1. `otelcol-google:0.166.0` ships `spanmetrics` (verified with the image's `components` command): use it directly. Exemplars through the Telemetry API are undocumented; the cut-over check decides, with a deploy-time fallback to the Managed Service for Prometheus exporter (R1, R2).
2. `worker` stays on request-based billing and flushes synchronously at the end of each task through a collector pipeline without batching; derived worker series may lag by one task (R3).
3. Traces and application logs are stored in `europe-west4`; Cloud Monitoring time series stay global under the approved content-free exception (R4).

## Implementation outcome (2026-12-15, [validation](../../../specs/021-observability-telemetry/validation.md))

Code, registry, catalog, infrastructure and runbook are implemented in `specs/021-observability-telemetry`; the details
are in the `D28` implementation record. Changes against the research items: the collector runs a separate
`metrics/derived` pipeline so only the derived metrics switch backend (R2); `roles/monitoring.metricWriter` is granted
only with that fallback; import an existing `_Trace` only in `europe-west4` and block other locations (R4); the dashboard is generated from the
registry, and exemplars are checked in the Metrics Explorer heatmap. Applying to `dev` and checks #5b/#5c stay owner-run
during the cut-over.

## Gate

Gate v4.5 #5 (SRS §5.4): (a) Weaver checks pass in CI; (b) on `dev`, one grounded chat turn yields a Cloud Trace waterfall API → ADK agent → Gemini with `code.*` attributes and correlated logs with `severity` and `sourceLocation`; (c) Cloud Monitoring shows the latency histogram with an exemplar link to that trace, token usage, HTTP metrics, Google Cloud service metrics and the notebook usage counters. (b) and (c) are checked once by hand and recorded (`D24`).
