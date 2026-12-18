# Feature Specification: Observability & Telemetry (Package 4.5.7)

**Feature Branch**: `021-observability-telemetry`
**Created**: 2026-12-14
**Status**: Draft
**Package Source**: `spec/requirements/v4.5/package_4_5_7_observability_telemetry.md`
**SRS IDs in Scope**: `NFR-OBS-01`, `NFR-OBS-02`, `NFR-OBS-03`, `NFR-OBS-04`, `NFR-OBS-05`; cross-cutting `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01`, `FR-PL-01`, `FR-PL-03`, `FR-WM-04`, `FR-WM-07`, `C-02`, `C-03` (frozen, unchanged); deviation `DEV-10` (`D29`, 2026-12-15)
**Release & Gate**: `v4.5` (`Gate v4.5`, check #5)
**Input**: User description: "Integrate ADR-001 (idiomatic observability architecture for NestJS on Cloud Run) … create a specification and prepare its implementation. Part of release v4.5, extends the scope. The implementation must include metrics for any interaction with Google Cloud Services, especially Vertex AI and Gemini API, but also for HTTP performance metrics and user usage metrics for notebooks."

## Source Traceability & Package Scope *(mandatory)*

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `NFR-OBS-01` | Distributed tracing & trace-correlated logs | [`package_4_5_7…#nfr-obs-01--distributed-tracing--trace-correlated-logs`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-01--distributed-tracing--trace-correlated-logs) | `D28`, ADR-001, `NFR-SEC-01`, `D16` |
| `NFR-OBS-02` | Google Cloud service & GenAI metrics | [`package_4_5_7…#nfr-obs-02--google-cloud-service--genai-metrics`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-02--google-cloud-service--genai-metrics) | `D28`, `D23`, `NFR-SEC-01` |
| `NFR-OBS-03` | HTTP performance metrics | [`package_4_5_7…#nfr-obs-03--http-performance-metrics`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-03--http-performance-metrics) | `D28`, `D27` |
| `NFR-OBS-04` | Notebook usage metrics | [`package_4_5_7…#nfr-obs-04--notebook-usage-metrics`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-04--notebook-usage-metrics) | `D28` (per-notebook labels), `D22`, `FR-WM-07` |
| `NFR-OBS-05` | Telemetry schema governance | [`package_4_5_7…#nfr-obs-05--telemetry-schema-governance`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-05--telemetry-schema-governance) | `D28`, ADR-001 §7 |
| Package duties & gate | Infrastructure, runbook, region map, Gate v4.5 #5 | [`package_4_5_7…#package-duties`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#package-duties), [`#gate`](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#gate) | `D3`, `D24`, `D28` |

- **Within-Release Prerequisites (`spec/requirements/README.md`)**: packages 4.5.1–4.5.5 are merged into `release/v4.5` (4.5.5 via PR #237). This package precedes the 4.5.5 cut-over steps (`dev` deploy, Gate v4.5 live evaluation, merge into `main`), which run after it merges (`D28`). 4.5.6 (optional PWA) is independent.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only. The owner is both the operator who reads telemetry and the user whose actions are measured; no end-user behaviour changes.
- **Data Residency (`D3`)**: `europe-west4` default; telemetry storage pinned to the EU where Google Cloud allows it. Owner-approved exception (2026-12-14, `D28`) for content-free telemetry that cannot be pinned, to be listed per signal in the region map during planning.
- **Upstream Flow-Back Status (`CC-01`)**: the owner decisions of 2026-12-14 are recorded in the package card, SRS §4.4/§5.3/§5.4, `D28` and the ADR-001 adoption record. Later refinements flow back to the same places.

## Clarifications

### Session 2026-12-14 (owner, before specification)

1. **Gate membership** (`Gate v4.5`): this package is part of Gate v4.5 as check #5. The `dev` cut-over, the live evaluation and the merge into `main` wait for it.
2. **Metric-to-trace link** (`NFR-OBS-02`, `NFR-OBS-03`): the OpenTelemetry JS SDK does not export exemplars (`open-telemetry/opentelemetry-js#5147`). Latency histograms with exemplars are therefore derived from spans in the collector (`spanmetrics`), per the revised ADR-001. Token and usage counters come from the SDK without exemplars.
3. **Usage metric shape** (`NFR-OBS-04`): usage metrics carry notebook ID and user ID labels (internal IDs only), bounded by `D22` and `FR-WM-07`.
4. **Residency** (`D3`): prefer EU storage; approve a recorded exception for content-free telemetry that cannot be pinned.

### Session 2026-12-15 (owner, after implementation: development content mode)

5. **Full telemetry content during development** (`NFR-SEC-01`, `DEV-10`, `D29`): there are no real users yet, so the content-free rule (FR-030) only hides debugging detail. Every place that removes content from logs, spans or span events (plan amendment inventory R1–R18) switches with one deploy-time content mode; `redacted` keeps today's behaviour and stays the default.
6. **Static switch, not a code change** (`D29`): the mode is fixed per deployment (environment variable on the Cloud Run revision); no runtime switch. OpenTofu allows `full` on `dev` only.
7. **Credentials stay masked** (`NFR-SEC-01`, `D29`): authorization and cookie values, bearer tokens, OAuth codes and tokens, client secrets, API keys, passwords and signed-URL signatures are masked in both modes.
8. **Also capture what is not recorded today** (`DEV-10`): GenAI prompts and responses on direct Gemini calls, exceptions on request spans and logged 4xx rejections are in scope; SQL parameter values stay out (embedding vectors are noise).
9. **Release blocker** (`DEV-10`, SRS §5.4): the open deviation blocks every production release; it is closed by restoring `redacted` on `dev`, removing the full-mode paths and proving FR-030 again.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Follow one request end to end (Priority: P1)

**SRS IDs**: `NFR-OBS-01`, `NFR-SEC-01`, `C-02`, `C-03`
**Actors**: Owner (as operator)

The owner opens a slow or failed chat turn in the trace viewer and sees one connected waterfall: the HTTP request, the agent run, each model call, each Google Cloud call and each database query, with the code location of the calling code. From the trace they jump to the log lines written during that request, filtered to that trace, with correct severities and code locations.

**Why this priority**: Without connected traces and logs, no other signal can be explained; it is the backbone of Gate v4.5 #5b.

**Independent Test**: With an in-memory exporter, run one chat turn, one source ingestion (API → job outbox → worker) and one Studio generation in the integration suite; assert the span trees, the code-location attributes and the trace fields of every log line written meanwhile.

**Acceptance Scenarios**:

1. **Given** telemetry export to an in-memory exporter, **When** the owner submits a chat turn on notebook N with explicit Ready sources, **Then** one trace contains the HTTP server span, the agent span, the model call span and the database query spans, and the model call span carries the code file path, line number and function name (`NFR-OBS-01`).
2. **Given** an active request span with trace T and span S, **When** application code logs a warning, **Then** the JSON line has severity `WARNING`, the trace field `projects/<project>/traces/T`, span field `S` and a source location pointing to the `.ts` file and line that logged (`NFR-OBS-01`).
3. **Given** the API enqueues an ingestion task while handling trace T, **When** the worker handles that task, **Then** the worker's task span belongs to trace T (`NFR-OBS-01`).
4. **Given** the collector is unreachable, **When** the owner uploads a source and submits a chat turn, **Then** both succeed with unchanged responses and at most one export-failure warning per minute is logged (`NFR-OBS-01`).
5. **Given** a chat turn, a Studio report and a web-source ingestion have run with marker strings in prompts, chunks, titles, file names and URLs, **When** all exported spans, metric attributes and log lines are inspected, **Then** none contains any marker (`NFR-OBS-01`, `NFR-SEC-01`).

---

### User Story 2 - See Gemini and Google Cloud cost and health (Priority: P1)

**SRS IDs**: `NFR-OBS-02`, `NFR-SEC-01`, `D23`
**Actors**: Owner (as operator)

The owner sees, per model and feature, how many tokens Gemini on Vertex AI consumed, how long calls took, how often they failed and why they finished. For every other Google Cloud dependency (embeddings, code execution, Model Armor, Cloud Storage, Cloud Tasks, Cloud Run jobs, Identity Platform, Secret Manager, Google Drive, OAuth, Cloud SQL) they see request, error and latency figures per service and operation, and can click from a latency chart to an example trace.

**Why this priority**: The owner's explicit requirement; model spend and dependency health are the main operating risks of the project.

**Independent Test**: With model and HTTP doubles for every Google Cloud endpoint the code calls, make one call per adapter and assert the client spans' service and operation names, the GenAI attributes, and the token-usage data points.

**Acceptance Scenarios**:

1. **Given** a model double returning usage metadata with 1,200 input and 300 output tokens and finish reason `STOP`, **When** the chat feature calls Gemini through the shared client, **Then** token usage records 1,200 input and 300 output tokens for model M and feature `chat`, and the call span has provider `gcp.vertex_ai` and finish reasons `["STOP"]` (`NFR-OBS-02`).
2. **Given** HTTP doubles for every Google Cloud endpoint, **When** each adapter makes one call, **Then** each client span carries a service name from the registry and never `other` for a known host (`NFR-OBS-02`).
3. **Given** Vertex AI returns `429`, **When** a Studio report calls Gemini, **Then** the span status is error with error type `429` and no token usage is recorded (`NFR-OBS-02`).

---

### User Story 3 - HTTP performance per route (Priority: P1)

**SRS IDs**: `NFR-OBS-03`, `NFR-PERF-01`, `FR-PL-01`
**Actors**: Owner (as operator)

The owner sees request rate, error rate (4xx and 5xx separately) and latency percentiles for every API and worker route, grouped by route template, and can click from a latency chart to an example trace.

**Why this priority**: The owner's explicit requirement; it shows production behaviour of every endpoint rebuilt in v4.5.

**Independent Test**: Call two concrete paths of one route template and one unknown path in the integration suite; assert the derived dimensions.

**Acceptance Scenarios**:

1. **Given** requests to the notebook detail route for two different notebooks, **When** the HTTP metrics are read, **Then** both count under one route-template series (`NFR-OBS-03`).
2. **When** a client requests a path that matches no route, **Then** the request counts under route `unmatched` with status `404` (`NFR-OBS-03`).

---

### User Story 4 - Notebook usage (Priority: P2)

**SRS IDs**: `NFR-OBS-04`, `FR-WM-04`, `FR-WM-07`, `C-03`, `D22`
**Actors**: Owner (as operator and as the measured user)

The owner sees, per notebook and per user, how often notebooks are created, opened and deleted, sources added and removed, chat turns answered, refused or failed, notes saved and Studio generations requested and finished, and how many Gemini tokens each notebook consumed. The same events are available as log records for SQL reports.

**Why this priority**: Explicitly requested; less urgent than operating signals because it serves reporting, not incident response.

**Independent Test**: Perform each listed action once plus one unauthorized action in the integration suite; assert counter increments with the right labels and the matching log events.

**Acceptance Scenarios**:

1. **Given** owner U and notebook N, **When** U submits a chat turn on N that is answered, **Then** the chat-turn counter for N, U and outcome `answered` increases by 1 and one usage log event for N and U is written (`NFR-OBS-04`).
2. **Given** a Studio report on N whose Gemini calls report 5,000 input and 800 output tokens, **When** the report completes, **Then** the notebook token counter for N adds 5,000 input and 800 output tokens for feature `report` (`NFR-OBS-04`).
3. **When** a user without access to notebook N tries to open it, **Then** the request is rejected and no usage counter changes (`NFR-OBS-04`, `FR-WM-04`).

---

### User Story 5 - A telemetry catalog that never drifts (Priority: P1)

**SRS IDs**: `NFR-OBS-05`, `FR-PL-03`
**Actors**: Owner (as developer and report builder)

Every custom signal is declared once in a registry. The registry generates the names the code uses and a catalog that tells the report builder what exists, what it means, where it is stored and how to query it. CI rejects undeclared signals, stale generated files and breaking renames.

**Why this priority**: Prevents dashboards and reports from breaking silently; Gate v4.5 #5a.

**Independent Test**: In CI, add an undeclared attribute, change the registry without regenerating, and rename a metric without a deprecation entry; each run fails with a named reason.

**Acceptance Scenarios**:

1. **Given** code that adds an attribute missing from the registry, **When** the integration tests run under live-check, **Then** CI fails and names the attribute (`NFR-OBS-05`).
2. **Given** a registry change without regenerated files, **When** CI regenerates code and catalog, **Then** CI fails because the committed files differ (`NFR-OBS-05`).
3. **Given** a pull request that renames a metric without marking the old name deprecated, **When** CI compares the registry with the base branch, **Then** CI fails and shows the diff report (`NFR-OBS-05`).

---

### User Story 6 - Telemetry arrives in Google Cloud on `dev` (Priority: P1)

**SRS IDs**: `Gate v4.5` #5, `NFR-OBS-01..04`, `D3`, `D28`
**Actors**: Owner (as operator, running the cut-over)

After the cut-over deploy, the owner submits one grounded chat turn on `dev` and verifies: the waterfall in the trace viewer with code locations; "View logs" opens the correlated log lines with severity and code location; the monitoring dashboard shows the latency histogram with an exemplar that opens that trace, plus token usage, HTTP, Google Cloud service and notebook usage metrics. Telemetry storage sits in the EU or in a listed, approved exception.

**Why this priority**: It is the live half of Gate v4.5 #5; the release cannot merge into `main` without it.

**Independent Test**: The runbook's verification steps on `dev`, executed once by hand and recorded (`D24`).

**Acceptance Scenarios**:

1. **Given** the `dev` deployment with collector sidecars, **When** the owner submits one grounded chat turn, **Then** Cloud Trace shows API → agent → Gemini with code locations, and "View logs" shows the correlated entries with severity and source location (`Gate v4.5` #5b).
2. **Given** the same turn, **When** the owner opens the dashboard, **Then** the latency histogram (dashboard P50/P95; the exemplar in the Metrics Explorer heatmap, flow-back T074) has an exemplar linking to that trace, and token usage, HTTP, Google Cloud service and notebook usage series for that notebook are present (`Gate v4.5` #5c).
3. **Given** the deployed configuration, **When** the owner inspects telemetry storage locations, **Then** each is in the EU or listed as an approved exception in the region map (`D3`, `D28`).

### Edge Cases *(mandatory)*

- **No inbound trace header (`NFR-OBS-01`)**: a new trace starts.
- **Rejected authentication (`NFR-OBS-01`, `NFR-SEC-02`)**: the server span records status `401`/`403` without token or identity details; no usage counter changes (`NFR-OBS-04`).
- **Streaming chat response (`NFR-OBS-01`, `NFR-OBS-03`)**: the server span and the HTTP duration cover the whole stream; time to the first validated answer stays a client-side measurement (`NFR-PERF-01`, `D27`).
- **Process crash without `SIGTERM` (`NFR-OBS-01`)**: telemetry still buffered is lost; there is no retry or persistence.
- **Rendering job (`NFR-OBS-01`)**: `render` has no network egress; its log lines carry the trace ID passed by the worker and it exports no spans.
- **Retries (`NFR-OBS-02`)**: each attempt is its own client span under the operation's parent span.
- **Missing usage metadata (`NFR-OBS-02`)**: errors, blocked or cancelled calls record outcome and duration but no token values.
- **Streaming model responses (`NFR-OBS-02`)**: tokens are recorded once, from the final usage metadata.
- **Non-Google destinations (`NFR-OBS-02`, `NFR-SEC-01`)**: web-source fetches are traced without host or URL in metric dimensions or span attributes.
- **New Google host (`NFR-OBS-02`)**: classified `other` until registry and classifier are updated; the host-coverage contract test fails first.
- **Unmatched route (`NFR-OBS-03`)**: route dimension `unmatched`, never the raw path.
- **Background work (`NFR-OBS-04`)**: Source Guides and ingestion count for the notebook that owns the source; the user label is the notebook owner.
- **Studio retry (`NFR-OBS-04`, `C-03`)**: a new requested event; the failed attempt keeps its failed event.
- **Deleted notebook (`NFR-OBS-04`)**: its series stop; past points keep only the bare ID, which no longer resolves to content.
- **Library signals (`NFR-OBS-05`)**: HTTP, database and agent-framework signals are declared by reference to pinned upstream registries or listed as accepted library signals; unknown ones fail live-check.
- **Governance tool missing (`NFR-OBS-05`)**: the CI job fails; it is never skipped as passing. A missing runner is reported `UNAVAILABLE`.
- **Content-capture switch (`NFR-SEC-01`)**: if the environment enables GenAI message-content capture, telemetry startup forces it off and logs one warning; a test proves the override. In content mode `full` (`DEV-10`) startup sets `SPAN_ONLY` instead (FR-036).
- **Content mode `full` outside `dev` (`DEV-10`, `D29`)**: the infrastructure plan fails; an absent or misspelled value runs `redacted`.
- **Oversized content (`DEV-10`)**: full-mode values are cut at 16 KiB per log field and span attribute with a truncation note; a log line never exceeds Cloud Logging's entry limit.

## Requirements *(mandatory)*

### Functional Requirements

**Tracing and logs (`NFR-OBS-01`)**

- **FR-001 (`NFR-OBS-01`)**: *(Ubiquitous)* `api` and `worker` MUST start telemetry before any other application module is loaded and export spans to a collector sidecar on the loopback interface, which forwards them to Google Cloud's telemetry endpoint.
- **FR-002 (`NFR-OBS-01`)**: *(Event-driven)* When `api` receives an HTTP request or `worker` receives a task, the service MUST create a server span; when the request carries a W3C `traceparent` header, the span MUST continue that trace.
- **FR-003 (`NFR-OBS-01`)**: *(Event-driven)* When `api` enqueues a job, it MUST store the W3C trace context with the job, so that the `worker` job span continues the originating trace; when `worker` starts a `render` job, it MUST pass the trace context so `render` log entries carry the trace. (Plan R10: jobs travel through the database outbox, so a Cloud Tasks header alone cannot carry it.)
- **FR-004 (`NFR-OBS-01`)**: *(Ubiquitous)* Every agent run, tool call, Gemini call, other Google Cloud call and database query MUST appear as a child span of the active request or task span.
- **FR-005 (`NFR-OBS-01`)**: *(Ubiquitous)* GenAI and agent spans MUST carry the repository-relative `.ts` file path, line number and function name of the calling application code.
- **FR-006 (`NFR-OBS-01`)**: *(Ubiquitous)* Every log line of `api`, `worker` and `render` MUST be one JSON object with `severity` and `message`; while a span is active it MUST also carry the Cloud Logging trace, span ID, sampled flag and source location (`file`, `line`, `function`, resolved to `.ts` sources).
- **FR-007 (`NFR-OBS-01`)**: *(Ubiquitous)* Log levels MUST map: `verbose`/`debug` → `DEBUG`, `log` → `INFO`, `warn` → `WARNING`, `error` → `ERROR`, `fatal` → `CRITICAL`.
- **FR-008 (`NFR-OBS-01`)**: *(Event-driven)* When the service receives `SIGTERM`, it MUST flush buffered spans and metrics within 5 s, inside Cloud Run's 10 s shutdown window.
- **FR-009 (`NFR-OBS-01`)**: *(Unwanted)* If the collector is unreachable or export fails, then the service MUST drop telemetry from a bounded queue, keep serving with unchanged responses, and log at most one export-failure warning per minute.
- **FR-010 (`NFR-OBS-01`)**: *(Optional)* Where telemetry export is not configured (local development, tests), the services MUST start and behave unchanged; tests MAY attach in-memory exporters.
- **FR-011 (`NFR-OBS-01`)**: *(Ubiquitous)* Trace sampling MUST be parent-based and always on (100 %) while latency metrics are derived from spans; health and readiness probes MUST NOT be traced or counted. *Implementation flow-back (security review 2026-12-15)*: an inbound parent's sampled flag is ignored (remote parents are always sampled), so a client cannot switch tracing off for its own requests; the trace still continues per FR-002. A client can still choose the trace ID its request joins; this is accepted because it exposes no data.

**Google Cloud and GenAI metrics (`NFR-OBS-02`)**

- **FR-012 (`NFR-OBS-02`)**: *(Ubiquitous)* Every outbound call to a Google Cloud service MUST be a client span with a bounded service name (Vertex AI, Model Armor, Cloud Storage, Cloud Tasks, Cloud Run, Identity Platform, Secure Token, Secret Manager, Google Drive, OAuth, Cloud SQL; other `googleapis.com` hosts → `other`) and a bounded operation name.
- **FR-013 (`NFR-OBS-02`)**: *(Ubiquitous)* The collector MUST derive from client spans a request count, an error count and a duration histogram per service, operation and outcome, with exemplars linking to the span. Histogram buckets MUST be 5 ms, 10 ms, 25 ms, 50 ms, 100 ms, 250 ms, 500 ms, 1 s, 2.5 s, 5 s, 10 s, 20 s, 30 s, 60 s and 120 s (covering database calls and the 120 s ASR limit, `DEV-07`); the series per derived metric MUST be capped at 500 with one overflow series.
- **FR-014 (`NFR-OBS-02`)**: *(Ubiquitous)* Every Gemini call (all through Vertex AI; the Gemini Developer API stays forbidden) MUST carry provider `gcp.vertex_ai`, the operation name, the requested model, the response finish reasons and the application feature from a registry enum.
- **FR-015 (`NFR-OBS-02`)**: *(Event-driven)* When a Gemini response reports usage metadata, the service MUST record token usage by model, token type (input, output and, where reported, cached and thinking) and feature; streaming responses record tokens once from the final usage metadata. Input and output follow the GenAI token-usage convention; the cached and thinking detail goes to the project token counter that FR-023 also uses (plan R7). Tokens are recorded in exactly one place for agent-framework and direct calls alike.
- **FR-016 (`NFR-OBS-02`)**: *(Ubiquitous)* Agent runs and tool calls MUST be measured through the agent framework's built-in instrumentation where it meets the content-free rule, not through duplicate custom wrappers.
- **FR-017 (`NFR-OBS-02`)**: *(Unwanted)* If a Gemini response has no usage metadata, then the service MUST record outcome and duration and no token values.
- **FR-018 (`NFR-OBS-02`, `NFR-SEC-01`)**: *(Unwanted)* If a call goes to a host outside `googleapis.com`, then neither host nor URL MUST appear in metric dimensions or span attributes.
- **FR-019 (`NFR-OBS-02`)**: *(Ubiquitous)* `api` MUST export SDK metrics every 60 s; `worker` MUST flush spans and metrics at the end of every task, before responding, within 5 s (plan R3).

**HTTP performance (`NFR-OBS-03`)**

- **FR-020 (`NFR-OBS-03`)**: *(Ubiquitous)* Inbound HTTP requests to `api` and `worker` MUST produce a request count, an error count (4xx and 5xx distinguishable) and a duration histogram per method, route template and status code, with exemplars linking to the server span.
- **FR-021 (`NFR-OBS-03`)**: *(Unwanted)* If a request matches no route, then its route dimension MUST be `unmatched`, never the raw path.

**Notebook usage (`NFR-OBS-04`)**

- **FR-022 (`NFR-OBS-04`)**: *(Event-driven)* When a user action completes, the service MUST increment a usage counter labelled with notebook ID and user ID (internal IDs) and bounded attributes for: notebook created, opened, deleted; source added (by media type), removed; chat turn (answered, refused, failed); note saved; Studio generation requested and finished (by artifact type; completed, failed, cancelled).
- **FR-023 (`NFR-OBS-04`)**: *(Event-driven)* When a Gemini call made for a notebook reports usage metadata, the service MUST add its tokens to a notebook token counter labelled with notebook ID, user ID, token type and feature.
- **FR-024 (`NFR-OBS-04`)**: *(Event-driven)* When a usage counter is incremented, the service MUST write one structured usage log event with an event name, notebook ID, user ID, the bounded attributes and the trace fields.
- **FR-025 (`NFR-OBS-04`, `FR-WM-04`)**: *(Unwanted)* If an action fails authorization or validation, then no usage counter MUST change for it; if recording usage fails, the action MUST still succeed.

**Governance (`NFR-OBS-05`)**

- **FR-026 (`NFR-OBS-05`)**: *(Ubiquitous)* Every custom metric, span, attribute and log event MUST be declared in the repository's telemetry registry with description, unit, instrument, stability, required attributes and a Google Cloud query example; standard conventions (HTTP, database, GenAI) MUST be referenced from pinned upstream registries.
- **FR-027 (`NFR-OBS-05`)**: *(Ubiquitous)* The registry MUST generate the TypeScript names and helpers that application code uses and the catalog `docs/TELEMETRY_CATALOG.md`; application code MUST NOT hand-type custom signal or attribute names, enforced by a check.
- **FR-028 (`NFR-OBS-05`)**: *(Event-driven)* When CI runs, it MUST fail on an invalid registry, on generated code or catalog that differ from regeneration, and on undeclared signals or attributes or missing required attributes found by live-checking the integration tests' telemetry (100 % declared).
- **FR-029 (`NFR-OBS-05`)**: *(Event-driven)* When a pull request removes or renames a signal or changes its unit or instrument without a deprecation entry, CI MUST fail and print the registry diff.

**Content-free and non-interfering telemetry (all cards, `NFR-SEC-01`)**

- **FR-030 (`NFR-SEC-01`, `NFR-OBS-01..04`)**: *(Unwanted)* No span, span event, metric, log entry or resource attribute MUST contain prompts, source or chunk text, model output, note text, notebook or source titles, file or object names, web-source URLs, query strings, email addresses, credentials, OAuth codes or signed URLs. GenAI message-content capture MUST stay off; exception messages are not exported on spans (stack frames only). Enforcement: only attributes declared in the telemetry registry leave the process (plan R8). *(Amended 2026-12-15, `DEV-10`/`D29`: this rule holds in content mode `redacted`, the default and the only mode allowed outside `dev`; FR-036–FR-041 define the development exception.)*
- **FR-031 (`NFR-OBS-01..04`)**: *(Unwanted)* If any telemetry operation fails, then no user action, HTTP response, job outcome or `C-01`..`C-03` data MUST change.
- **FR-032 (`NFR-OBS-02..04`)**: *(Ubiquitous)* File paths, line numbers, raw URL paths and non-Google host names MUST NOT be metric labels; the only ID labels allowed are the notebook and user labels of FR-022/FR-023.

**Deployment and gate (package duties, `Gate v4.5` #5)**

- **FR-033 (`NFR-OBS-01..04`, `D28`)**: *(Ubiquitous)* The `dev` infrastructure MUST add the collector sidecar to `api` and `worker` (startup ordering, startup health check on both, liveness check on `api` only, image pinned by digest, configuration rendered as code), grant their service accounts telemetry write access, enable the required telemetry APIs, store traces and application logs in `europe-west4` (log bucket with SQL analytics), and provision one monitoring dashboard (GenAI, Google Cloud services, HTTP, notebook usage) from catalog queries, all as code. A deploy-time switch MUST allow routing derived metrics through Managed Service for Prometheus if exemplars do not arrive through the Telemetry API (plan R2). *(Implementation flow-back T071–T075: the derived metrics run in their own collector pipeline, so only they switch backend; `otel_enabled = false` removes the sidecars as the rollback; an existing `_Trace` bucket is imported only in `europe-west4` and a mismatched location blocks compute; the dashboard is generated from the registry, one variant per backend.)*
- **FR-034 (`NFR-OBS-01`, `D28`)**: *(Ubiquitous)* `worker`, which throttles CPU between requests, MUST get its telemetry out without always-allocated CPU and without fixed idle cost.
- **FR-035 (`Gate v4.5`, `D3`)**: *(Ubiquitous)* The cut-over runbook MUST contain the sidecar, IAM, API and verification steps; the region map MUST list every telemetry signal's storage location and approved exceptions; the release checklist MUST include Gate v4.5 #5.

**Development content mode (`DEV-10`, `D29`, 2026-12-15)**

- **FR-036 (`NFR-OBS-01`, `NFR-SEC-01`, `DEV-10`)**: *(Optional)* Where the content mode is `full`, `api`, `worker` and `render` MUST log complete error details (name, full message, full stack, cause chain and the error's own properties) at every failure log site, log 4xx request rejections and rejected model output, record exception events and status messages on failed request, job and Gemini spans, export every attribute the instrumentations record, and capture GenAI messages (ADK `SPAN_ONLY`; request and response of direct Gemini calls). SQL parameter values stay unrecorded.
- **FR-037 (`NFR-SEC-01`, `DEV-10`)**: *(Ubiquitous)* The content mode MUST be read once, when `@everlast-lm/telemetry` loads, from `EVERLAST_TELEMETRY_CONTENT` (`redacted` or `full`); an absent or unknown value MUST mean `redacted`. No runtime API, endpoint or reload may change it. In mode `redacted` every signal MUST be identical to the behaviour before this amendment (FR-030).
- **FR-038 (`NFR-SEC-01`, `DEV-10`)**: *(Unwanted)* If the content mode is `full`, then credentials (authorization and cookie values, bearer tokens, OAuth codes and tokens, client secrets, API keys, passwords, signed-URL signatures) MUST still be masked in every log field, span attribute and span event.
- **FR-039 (`NFR-OBS-01..04`, `D3`, `D28`)**: *(Ubiquitous)* Full-mode values MUST be capped at 16 KiB per log field and span attribute value, so a log line stays below Cloud Logging's entry limit; metric labels and span-metric dimensions MUST stay content-free in both modes.
- **FR-040 (`DEV-10`, `D29`)**: *(Unwanted)* If an environment other than `dev` sets the content mode `full`, then the infrastructure plan MUST fail. Every process running in `full` MUST log one start-up warning naming `DEV-10`, and its spans MUST carry the resource attribute `everlast.telemetry.content_mode`.
- **FR-041 (`DEV-10`, SRS §5.4)**: *(Ubiquitous)* The deviation MUST be recorded as release-blocking (SRS §5.4 and §5.5, `D29`, runbook), and every code path that differs by mode MUST carry a `DEV-10` marker, so that closing it means: set `dev` to `redacted`, remove the marked full-mode paths and prove FR-030 again.

### Key Entities *(include if feature involves data)*

- **Trace / span** (`NFR-OBS-01`): one request or task and its timed sub-operations; carries IDs, enums, counts, status and code location, never content.
- **Structured log entry** (`NFR-OBS-01`, `NFR-OBS-04`): one JSON line with severity, message, trace fields, source location and (for usage events) event name plus notebook and user IDs.
- **Derived latency metric** (`NFR-OBS-02`, `NFR-OBS-03`): request, error and duration series derived from spans by the collector, with exemplars pointing at spans.
- **SDK counter** (`NFR-OBS-02`, `NFR-OBS-04`): token usage and notebook usage series emitted by the services, without exemplars.
- **Telemetry registry and catalog** (`NFR-OBS-05`): the declared signal definitions, their generated code and the human-readable catalog with queries.

No application database tables, `C-01`..`C-03` schemas or HTTP contracts change.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`NFR-OBS-01`)**: For one chat turn, one source ingestion and one Studio generation, the integration suite finds 100 % of the expected spans connected in one trace each, with code locations on every GenAI and agent span.
- **SC-002 (`NFR-OBS-01`, `NFR-SEC-01`)**: The redaction test finds 0 marker strings in all exported spans, metric attributes and log lines.
- **SC-003 (`NFR-OBS-01`)**: With the collector unreachable, 100 % of the user actions in the integration suite succeed with unchanged responses.
- **SC-004 (`NFR-OBS-02`)**: The host-coverage test classifies 100 % of the Google Cloud hosts used in `apps/` and `packages/`; token usage is recorded for chat, one Studio generator, embeddings and code execution.
- **SC-005 (`NFR-OBS-03`)**: 0 metric attribute values contain a UUID except the notebook and user labels; every registered route reports under its template.
- **SC-006 (`NFR-OBS-04`)**: Each listed usage action produces exactly 1 counter increment and 1 log event with the right labels; the unauthorized case produces 0.
- **SC-007 (`NFR-OBS-05`, `Gate v4.5` #5a)**: Registry check, regeneration drift check and live-check pass in CI on the final commit with 100 % of observed custom signals declared; the three negative cases each fail CI with a named reason.
- **SC-008 (`Gate v4.5` #5b/#5c)**: On `dev`, one grounded chat turn is verified once by hand (`D24`): waterfall with code locations, correlated logs, an exemplar link from the latency chart to the trace, and the token, HTTP, Google Cloud service and notebook usage series; the result is recorded in the validation record.
- **SC-009 (Gate v4.5 #1)**: The local suites of Gates v1.0–v4.0 keep passing with unchanged thresholds, and telemetry tests need no cloud access and add no paid runs.
- **SC-010 (`DEV-10`, FR-036–FR-041)**: The existing suites pass unchanged in mode `redacted`; a full-mode suite finds the complete error message, cause chain and stack for every switched redaction point and 0 unmasked credential markers; `tofu test` proves `full` is rejected for `staging` and `prod` and set on `dev`.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**: The pull request delivers code, tests, registry, generated catalog, infrastructure code and the runbook update, merged into `release/v4.5`. Applying infrastructure to `dev` and the live Gate v4.5 #5 checks are owner-run during the 4.5.5 cut-over, following the 4.5.5 pattern; Gate v4.5 is not passed by this pull request. Deployment stays `dev` only. Cost is usage-based (samples, spans, log volume) and small at hobby scale; the sidecar scales with its service and adds no fixed idle cost (`CC-08`). The technology choices (OpenTelemetry, a collector sidecar, the Telemetry API, OpenTelemetry Weaver) are binding owner decisions (`D28`, ADR-001), not open design questions.
- **Out of Scope / Deferred**: alerting policies, uptime checks and SLOs; BigQuery sinks and Looker Studio; browser telemetry in `apps/web`; span export from `apps/render`; `staging` and `prod`; SDK-side exemplars (upstream `#5147`); currency cost reports; v6 analytics dashboard (`FR-WM-07` Enterprise tier); server-side TTFT metric. `D5`/`DEV-03`, `D8`/`DEV-02` and `D10` items are untouched.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: `C-01`..`C-03` are unchanged; telemetry only observes. Authorization (`FR-WM-04`, `NFR-SEC-02`), explicit scope and snapshots (`C-02`), Studio lifecycle (`C-03`), atomic quota reservation (`FR-WM-07`), publication fencing and `D16` restart sweeps must behave identically with telemetry on, off or failing (FR-031). `NFR-SEC-01` extends to every telemetry signal (FR-030).
- **Review relevance**: R3 (boundaries) applies: telemetry bootstrap, logger, registry-generated code and the Google host classifier must live behind explicit public exports; shared packages (`packages/cloud`, `packages/studio`, `packages/db`) may depend only on the vendor-neutral telemetry API and the generated names, never on apps. R1/R2 apply only insofar as usage events must be emitted by the owning service workflow (not by transport handlers or adapters), so that rejected actions are never counted.
- **Unresolved ownership questions** (resolve in the plan): which module owns the telemetry bootstrap and logger shared by `api`, `worker` and `render` (new shared package vs. per-app composition roots); where usage events are emitted for each action (service-layer owner per use case); how the Gemini wrapper in `packages/cloud` and the agent framework's own spans avoid double counting.
