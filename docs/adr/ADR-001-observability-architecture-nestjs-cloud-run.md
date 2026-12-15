# ADR-001: Idiomatic Observability Architecture for NestJS & GenAI on Google Cloud Run

* **Status:** Accepted (2026-12-14, project owner) — recorded as [`D28`](../solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14); see [Adoption record](#adoption-record-2026-12-14)

* **Date:** 2026-12-14

* **Scope:** NestJS API, `@google/genai`, `@google/adk`, Google Cloud Run, Google Cloud Observability

* **Tags:** `observability`, `opentelemetry`, `nestjs`, `cloud-run`, `genai`, `governance`

## 1. Context and Problem Statement

The NestJS API runs on Google Cloud Run and orchestrates Generative AI workflows using `@google/genai` (Vertex AI / Gemini API) and `@google/adk` (Agent Development Kit). Currently, the application relies on NestJS's default `ConsoleLogger({ json: true, colors: false })` writing JSON to `stdout`, which Cloud Run forwards to Cloud Logging.

We need a production-grade, idiomatic observability capability to capture application and GenAI KPIs (such as token consumption, model latency, agent execution waterfalls, finish reasons, and feature-level usage) for operational dashboards, debugging, and business reporting.

Relying solely on the default NestJS JSON logger presents four architectural limitations:

1. **Unfit for Numerical Aggregations:** Deriving KPIs (e.g., $p95$/$p99$ latency histograms, token burn rates) exclusively from Log-Based Metrics is brittle and inefficient compared to native time-series metrics.

2. **Lack of Distributed Tracing:** Agentic workloads using `@google/adk` execute multi-step graphs (HTTP request $\rightarrow$ agent loop $\rightarrow$ tool calls $\rightarrow$ multiple Gemini invocations). Flat log entries cannot represent parent-child latency waterfalls.

3. **Incomplete GCP Log Mapping:** NestJS's default JSON logger does not emit Google Cloud Logging's reserved fields (`severity`, `logging.googleapis.com/trace`, `logging.googleapis.com/spanId`, `logging.googleapis.com/sourceLocation`), preventing accurate severity filtering and automatic trace-to-log correlation.

4. **Telemetry Drift & Undocumented Schemas:** Without formal schema governance, manually maintained documentation falls out of sync with emitted telemetry, leaving report builders unsure of what data exists, where it is stored in GCP, or which exact line of code produced it.

## 2. Decision Drivers

* **Idiomatic & Cloud-Native:** Showcase modern Google Cloud observability best practices rather than shortcuts, suitable for a professional portfolio project.

* **Vendor-Neutral Instrumentation:** Use open standards (OpenTelemetry and `gen_ai.*` Semantic Conventions) in application code to avoid proprietary SDK lock-in.

* **Three-Pillar Correlation:** Enable seamless click-through in Google Cloud Console across Metrics $\rightarrow$ Traces $\rightarrow$ Structured Logs, accounting for current OpenTelemetry JS SDK limitations.

* **Low Runtime Overhead:** Offload telemetry batching, retries, and GCP authentication from the Node.js event loop.

* **Observability-by-Design:** Enforce a single source of truth for telemetry schemas, automated documentation, CI validation, and exact code-level traceability.

* **Least-Privilege Security:** Scope Cloud Run IAM permissions strictly to required telemetry ingestion roles.

## 3. Considered Options

| Option | Description | Verdict | 
| ----- | ----- | ----- | 
| **Option 1: Logs-Only + Log-Based Metrics** | Continue using NestJS `ConsoleLogger` and configure GCP Log-Based Metrics to extract KPIs from JSON payloads. | **Rejected.** Lacks distributed tracing for `@google/adk`, poor ergonomics for histograms/percentiles, and missing native GCP log metadata. | 
| **Option 2: Direct-to-GCP OTel Exporters in Node.js** | Embed `@google-cloud/opentelemetry-cloud-trace-exporter` and monitoring exporters directly in the NestJS process. | **Rejected.** Couples application code to GCP-specific exporters, increases Node.js memory/CPU overhead for batching and IAM token refresh, and complicates local development. | 
| **Option 3: Hybrid OTel Sidecar + Correlated Stdout + OTel Weaver** | Instrument NestJS with standard OTel OTLP exporters talking to an **OTel Collector Sidecar** on Cloud Run (using `spanmetrics` for exemplar-backed latency histograms), emit GCP-formatted trace-correlated JSON logs to `stdout`, and govern schemas via **OpenTelemetry Weaver**. | **Selected.** Decouples export from Node.js, uses Google's native OTLP Telemetry API, works around the OTel JS SDK exemplar gap, achieves full three-pillar correlation, and prevents documentation drift. | 

## 4. Decision Outcome & High-Level Architecture

We adopt **Option 3: Hybrid OpenTelemetry Sidecar + Trace-Correlated Structured Logging + Schema-First Governance (Observability-by-Design)**.

### Architectural Overview

1. **Traces & Collector-Derived Latency Metrics (with Exemplars):** NestJS emits distributed spans via `@opentelemetry/sdk-node` over OTLP/HTTP (`127.0.0.1:4318`) to an **OpenTelemetry Collector Sidecar** on Cloud Run. Because the OpenTelemetry JS SDK does not yet export metric exemplars (`open-telemetry/opentelemetry-js#5147`), the Collector's **`spanmetrics` connector** derives Request, Error, and Duration (R.E.D.) latency histograms with **Exemplars enabled** directly from incoming spans, while forwarding both traces and metrics to Google Cloud's unified **Telemetry API (`telemetry.googleapis.com`)**.

2. **SDK-Emitted Business Counters:** Non-duration GenAI KPIs—specifically **Token Usage** (`gen_ai.client.token.usage`)—are emitted directly from NestJS via the OTel Metrics SDK (since `spanmetrics` only aggregates span counts and durations, not arbitrary numeric span attributes).

3. **Structured Logs:** Written synchronously to `stdout` in Google Cloud Logging's structured JSON format, automatically enriched with the active OpenTelemetry `traceId`, `spanId`, and `sourceLocation`. Cloud Run's built-in logging agent ships these directly to **Cloud Logging** (and optionally **Log Analytics / BigQuery** for SQL reporting).

4. **Schema & Documentation Governance:** Managed via an **OpenTelemetry Weaver** YAML registry inside the repository, which generates type-safe NestJS telemetry helpers, renders an up-to-date Markdown Telemetry Catalog, and validates live OTLP output during CI.

```mermaid
flowchart TB
    subgraph DevCI ["Design & CI Governance (Observability-by-Design)"]
        Reg["telemetry/registry/*.yaml<br/>(Single Source of Truth)"]
        Reg -- "weaver generate" --> GenTS["src/telemetry/generated.ts<br/>(Typed Helpers & Constants)"]
        Reg -- "weaver generate" --> Catalog["docs/TELEMETRY_CATALOG.md<br/>(KPI & GCP Query Catalog)"]
        Reg -- "weaver live-check / diff" --> CI["CI Pipeline Gate"]
    end

    subgraph CR ["Google Cloud Run Service"]
        subgraph App ["NestJS Container (Node.js + --enable-source-maps)"]
            Ctrl["Controllers / Interceptors"]
            AI["GenAI & ADK Services<br/>(@google/genai & @google/adk)"]
            OTel["OpenTelemetry JS SDK<br/>(Spans + Token Counters)"]
            Logger["GCP Structured Logger<br/>(stdout JSON + Trace ID + sourceLocation)"]
            Ctrl --> AI
            GenTS -. "Imported by" .-> AI
            AI --> OTel
            AI --> Logger
        end
        subgraph Sidecar ["OTel Collector Sidecar"]
            OTLPIn["OTLP Receiver<br/>(127.0.0.1:4318)"]
            SpanM["spanmetrics Connector<br/>(Derives Latency Histograms + Exemplars)"]
            OTLPOut["OTLP/HTTP Exporter<br/>(googleclientauth)"]
            OTLPIn -- "Traces" --> OTLPOut
            OTLPIn -- "Traces" --> SpanM
            SpanM -- "R.E.D. Metrics + Exemplars" --> OTLPOut
            OTLPIn -- "SDK Token Metrics" --> OTLPOut
        end
        OTel -- "OTLP/HTTP (127.0.0.1:4318)" --> OTLPIn
    end

    subgraph GCP ["Google Cloud Observability"]
        TAPI["Telemetry API<br/>(telemetry.googleapis.com)"]
        CMon["Cloud Monitoring<br/>(PromQL Dashboards + Exemplars)"]
        CTrace["Cloud Trace<br/>(Waterfalls + code.* attrs)"]
        CLog["Cloud Logging<br/>(Logs Explorer & Log Analytics)"]
    end

    OTLPOut -- "OTLP + IAM Auth" --> TAPI
    TAPI --> CMon
    TAPI --> CTrace
    Logger -- "Cloud Run Built-in Agent" --> CLog
    CMon -. "Exemplar trace_id (Duration Histograms)" .-> CTrace
    CTrace -. "Correlated trace_id" .-> CLog

```

## 5. Detailed NestJS Integration

### 5.1 Pre-Bootstrap SDK Initialization (`src/instrumentation.ts`)

OpenTelemetry must monkey-patch HTTP and core Node.js modules **before** NestJS or any third-party libraries are imported.

* **Runtime Startup:** Start Node.js with source maps enabled so stack/location helpers resolve to `.ts` lines rather than compiled `dist/*.js`:

  ```bash
  node --enable-source-maps -r ./dist/instrumentation.js dist/main.js
  ```

* **SDK Configuration:** Initialize `@opentelemetry/sdk-node` with:

  * **Exporters:** `OTLPTraceExporter` and `OTLPMetricExporter` targeting `OTEL_EXPORTER_OTLP_ENDPOINT` (defaulting to `http://127.0.0.1:4318`).

  * **Auto-Instrumentations:** `@opentelemetry/auto-instrumentations-node` (enabling HTTP, Express/Fastify, and NestJS instrumentation while disabling noisy `fs` instrumentation).

  * **Exemplar Constraint (`opentelemetry-js#5147`):** Do **not** rely on JS SDK exemplar filters—`@opentelemetry/sdk-metrics` does not yet serialize and export exemplars over OTLP. Exemplar attachment for latency histograms is delegated to the Collector's `spanmetrics` connector (see Section 6.1). Once `#5147` reaches GA, SDK-level exemplars can be enabled for custom counters as well.

  * **Graceful Shutdown:** Hook `SIGTERM` (sent by Cloud Run during scale-down) to call `sdk.shutdown()`, flushing buffered spans and metrics before the container terminates.

### 5.2 NestJS `TelemetryModule` & GenAI Instrumentation Layer

Create a global NestJS module (`src/telemetry/telemetry.module.ts`) that encapsulates all custom telemetry emission:

* **Generated Helpers (`src/telemetry/generated.ts`):** Produced by OpenTelemetry Weaver from the YAML registry. Exposes strongly typed methods (e.g., `recordGenAiTokenUsage(...)`) bound to a dedicated Instrumentation Scope (`meter.name = "nestjs-api.genai"`).

* **Service Wrapper / Decorator Pattern:** Wrap calls to `@google/genai` and `@google/adk` in a dedicated `GenAiTelemetryService` (or NestJS method decorator/wrapper) that:

  1. Opens a child span (e.g., `gen_ai.chat` or `adk.agent.run`) using `tracer.startActiveSpan(...)`.

  2. Attaches OpenTelemetry GenAI Semantic Convention attributes to the span (which `spanmetrics` will selectively promote to metric dimensions):

     * `gen_ai.system`: `"gcp.vertex_ai"` or `"gcp.gemini"`

     * `gen_ai.request.model`: e.g., `"gemini-2.5-flash"`

     * `gen_ai.response.finish_reasons`: e.g., `["STOP"]`

     * `app.feature.name`: Custom business context (e.g., `"document-summary"`).

  3. Attaches code-level traceability attributes to the span: `code.file.path`, `code.line.number`, and `code.function.name`. *(Note: These are intentionally excluded from `spanmetrics.dimensions` so they remain on the trace without polluting metric cardinality.)*

  4. Extracts `usageMetadata` (`promptTokenCount`, `candidatesTokenCount`) upon response and records:

     * `gen_ai.client.token.usage` (SDK Counter, unit `{token}`, labeled by `gen_ai.request.model`, `gen_ai.token.type`: `input` | `output`, and `app.feature.name`).

     * *Latency Histograms:* Avoid emitting a duplicate SDK duration histogram for operations already covered by `spanmetrics`; rely on the Collector-derived `traces.span.metrics.duration` histogram so dashboards have exemplar links.

  5. Records exceptions via `span.recordException(err)` and sets `SpanStatusCode.ERROR` on failure before ending the span in a `finally` block.

### 5.3 GCP-Compliant Trace-Correlated Logger

Replace `ConsoleLogger({ json: true, colors: false })` with a custom NestJS `LoggerService` (backed by `pino` / `nestjs-pino` or a lightweight custom JSON serializer) configured as the application logger via `app.useLogger(...)`.

Every log entry written to `stdout` must include:

* `severity`: Mapped from NestJS levels (`log` $\rightarrow$ `INFO`, `warn` $\rightarrow$ `WARNING`, `error` $\rightarrow$ `ERROR`, `debug` $\rightarrow$ `DEBUG`).

* `message`: Human-readable summary.

* **Active OTel Trace Context** (read via `trace.getSpan(context.active())`):

  * `logging.googleapis.com/trace`: `projects/${GCP_PROJECT_ID}/traces/${spanContext.traceId}`

  * `logging.googleapis.com/spanId`: `${spanContext.spanId}`

  * `logging.googleapis.com/trace_sampled`: Boolean derived from `spanContext.traceFlags`.

* **Exact Code Origin:**

  * `logging.googleapis.com/sourceLocation`: `{ "file": "src/...", "line": "84", "function": "..." }`.

* **Structured Business Payload:** Flat key-value metadata (e.g., `event_name`, `app.feature.name`, `finishReason`) for Log Analytics SQL queries.

## 6. Detailed Google Cloud Services Integration

### 6.1 Cloud Run Multi-Container Sidecar Deployment & Collector Configuration

Deploy the NestJS API as a multi-container Cloud Run service (defined via `service.yaml` or Terraform):

1. **Ingress Container (`nestjs-api`):**

   * Exposes the HTTP API port (e.g., `8080`).

   * Sets `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318`.

   * Declares a startup dependency (`dependsOn: ["otel-collector"]`) so the sidecar is ready before the API accepts traffic.

2. **Sidecar Container (`otel-collector`) — Image Selection Prerequisite:**

   * The `spanmetrics` connector is part of `opentelemetry-collector-contrib`. The Google-Built OpenTelemetry Collector (`otelcol-google`) ships a curated subset of contrib components, so you must verify whether `spanmetrics` is compiled into your target tag before deploying:

     ```bash
     docker run --rm \
       us-docker.pkg.dev/cloud-ops-agents-artifacts/google-cloud-opentelemetry-collector/otelcol-google:latest \
       components | grep spanmetrics
     ```

   * **Decision Rule:**

     * **If `spanmetrics` is present in `otelcol-google`:** Use `otelcol-google` directly.

     * **If `spanmetrics` is absent in `otelcol-google`:** Use `otel/opentelemetry-collector-contrib` (or a slim custom binary built with the OpenTelemetry Collector Builder `ocb` containing only `otlpreceiver`, `memorylimiterprocessor`, `batchprocessor`, `resourcedetectionprocessor`, `spanmetricsconnector`, `googleclientauthextension`, and `otlphttpexporter`). Both include `googleclientauth` and export natively to `https://telemetry.googleapis.com`.

     * **Fallback (No `spanmetrics`):** If sticking strictly to `otelcol-google` without `spanmetrics`, emit `gen_ai.client.operation.duration` from the NestJS SDK and defer chart-to-trace exemplars until `opentelemetry-js#5147` ships.

3. **Collector Pipeline Configuration (`otel-config.yaml`):**
   Mount `otel-config.yaml` into the sidecar (e.g., via Cloud Run Secret Manager volume mount):

   ```yaml
   extensions:
     googleclientauth: {}

   receivers:
     otlp:
       protocols:
         http:
           endpoint: 127.0.0.1:4318
         grpc:
           endpoint: 127.0.0.1:4317

   processors:
     memory_limiter:
       check_interval: 1s
       limit_mib: 128
       spike_limit_mib: 32
     resourcedetection:
       detectors: [gcp]
       timeout: 2s
     batch:
       send_batch_size: 256
       timeout: 5s

   connectors:
     spanmetrics:
       namespace: traces.span.metrics
       histogram:
         explicit:
           # Buckets tuned for LLM & multi-step @google/adk agent latencies
           buckets: [100ms, 250ms, 500ms, 1s, 2.5s, 5s, 10s, 20s, 30s, 60s]
       dimensions:
         - name: gen_ai.system
         - name: gen_ai.request.model
         - name: app.feature.name
       # Never include code.file.path or code.line.number in dimensions!
       # They stay on the trace span and are reached via the exemplar below.
       exemplars:
         enabled: true
         max_per_data_point: 5
       metrics_flush_interval: 30s
       aggregation_cardinality_limit: 500

   exporters:
     otlphttp:
       encoding: proto
       endpoint: https://telemetry.googleapis.com
       auth:
         authenticator: googleclientauth

   service:
     extensions: [googleclientauth]
     pipelines:
       traces:
         receivers: [otlp]
         processors: [memory_limiter, resourcedetection, batch]
         exporters: [otlphttp, spanmetrics]
       metrics:
         receivers: [otlp, spanmetrics]
         processors: [memory_limiter, resourcedetection, batch]
         exporters: [otlphttp]
   ```

### 6.2 Least-Privilege IAM Configuration

Assign a dedicated User-Managed Service Account to the Cloud Run service with strictly scoped roles:

* `roles/telemetry.writer` — Allows the sidecar collector to write traces and metrics to `telemetry.googleapis.com`.

* `roles/logging.logWriter` — Allows Cloud Run to write structured `stdout` logs to Cloud Logging.

* `roles/serviceusage.serviceUsageConsumer` — Required for calling Google Cloud APIs (`telemetry.googleapis.com`, Vertex AI).

* `roles/secretmanager.secretAccessor` — Required if `otel-config.yaml` is mounted from Secret Manager.

### 6.3 Backend Routing, Storage & Reporting

Enable the `telemetry.googleapis.com`, `monitoring.googleapis.com`, `cloudtrace.googleapis.com`, and `logging.googleapis.com` APIs in the GCP project.

| Signal | GCP Service | Query / Consumption Pattern | 
| ----- | ----- | ----- | 
| **Latency Metrics (Exemplar-backed)** | **Cloud Monitoring** (Managed Service for Prometheus) | **PromQL:** `histogram_quantile(0.95, sum by (le, gen_ai_request_model) (rate(traces_span_metrics_duration_milliseconds_bucket{span_name="gen_ai.chat"}[5m])))`. Clickable Exemplar dots link directly to Cloud Trace. | 
| **Token Usage Metrics (SDK Counter)** | **Cloud Monitoring** (Managed Service for Prometheus) | **PromQL:** `sum by (gen_ai_request_model, gen_ai_token_type) (rate(gen_ai_client_token_usage_tokens_total[5m]))`. | 
| **Traces** | **Cloud Trace** (Trace Explorer) | Inspect end-to-end `@google/adk` agent waterfalls, tool execution durations, and `code.*` attributes. | 
| **Logs** | **Cloud Logging** (Logs Explorer) | Instant correlation from Trace Explorer via `logging.googleapis.com/trace`; filter by `severity` and `sourceLocation`. | 
| **Business Reports** | **Cloud Logging Log Analytics** / **BigQuery Sink** | Run SQL queries over structured JSON log events (or connect BigQuery to **Looker Studio**) for 30/90-day usage and cost reports. | 

## 7. Telemetry Governance, Documentation & Code Traceability

To prevent telemetry drift and guarantee report builders always know what data is available and where it originates, we adopt **OpenTelemetry Weaver** (`otel/weaver`):

1. **Telemetry Registry (`telemetry/registry/*.yaml`):**
   Every custom metric, span, and structured log event is declared in YAML alongside its description, unit, stability level, required attributes, and GCP retrieval query annotation.

2. **Code & Catalog Generation (`weaver registry generate`):**

   * Generates `src/telemetry/generated.ts` so developers never hand-type metric or attribute strings.

   * Generates `docs/TELEMETRY_CATALOG.md`, providing report builders with an always-accurate catalog and GCP PromQL/SQL retrieval matrix.

3. **CI/CD Quality Gates:**

   * `weaver registry diff`: Runs on Pull Requests to flag breaking schema changes (e.g., renaming a metric or altering a unit) before dashboards break.

   * `weaver registry live-check`: Runs during integration tests, inspecting live OTLP traffic emitted by the NestJS API against the YAML registry. Fails CI if undocumented attributes are emitted or required KPIs are missing, and outputs a telemetry coverage report.

4. **Pillar-Specific Code-Line Traceability Rules:**

   * **Traces (Spans):** Include `code.file.path`, `code.line.number`, and `code.function.name`.

   * **Structured Logs:** Populate `logging.googleapis.com/sourceLocation`.

   * **Metrics:** **Never** attach file paths or line numbers as metric labels (to prevent high-cardinality explosion and broken historical series). Instead:

     * **Latency Histograms (`spanmetrics`):** Trace back to exact code lines via **Exemplars** (Cloud Monitoring chart $\rightarrow$ Exemplar dot $\rightarrow$ Cloud Trace span $\rightarrow$ `code.line.number`).

     * **Token Counters (JS SDK):** Trace back to code via centralized Weaver-generated helper methods and Instrumentation Scope (`meter.name = "nestjs-api.genai"`) until `opentelemetry-js#5147` adds native SDK exemplar export.

## 8. Consequences

### Positive

* **End-to-End Debugging Today:** Engineers can move seamlessly from a latency spike on a Cloud Monitoring dashboard $\rightarrow$ Collector-generated Exemplar $\rightarrow$ Cloud Trace `@google/adk` waterfall $\rightarrow$ correlated Cloud Logging JSON entries $\rightarrow$ exact TypeScript file and line number—without waiting on `opentelemetry-js#5147`.

* **Zero Documentation Drift:** Code instrumentation and the report-builder data catalog are compiled from the same YAML contract and verified in CI.

* **Clean Separation of Concerns:** NestJS remains focused on business logic and emits vendor-neutral OTLP; the Cloud Run sidecar handles GCP authentication, batching, retries, and span-to-metric derivation.

* **High Portfolio Value:** Demonstrates staff-level cloud architecture (multi-container Cloud Run, OTel GenAI semantic conventions, Collector connectors, least-privilege IAM, and Weaver governance).

### Negative & Mitigations

* **Collector Image Maintenance (if `otelcol-google` lacks `spanmetrics`):** Using `otelcol-contrib` increases container image size/memory footprint compared to `otelcol-google`, while building a custom binary via `ocb` adds a lightweight build step in CI.

  * *Mitigation:* Check `otelcol-google components` first; if absent, build a minimal custom sidecar image via `ocb` with only the 7 required components to keep Cloud Run memory and cold-start overhead low.

* **Split Metric Sources & No Exemplars on Token Counters Yet:** Latency histograms come from `spanmetrics` (with exemplars), while token counters come from the JS SDK (without exemplars until `#5147` lands).

  * *Mitigation:* Document both metric sources explicitly in `docs/TELEMETRY_CATALOG.md`, enforce `aggregation_cardinality_limit: 500` on `spanmetrics`, and adopt native JS SDK exemplars once `#5147` reaches GA.

* **Sidecar Resource Overhead:** Running a sidecar container adds ~64–128 MiB of memory and minor cold-start latency on Cloud Run.

  * *Mitigation:* Configure `memory_limiter` in the collector, allocate a modest CPU/memory limit to the sidecar, and use `dependsOn` health probes to ensure clean startup.

* **Node.js Source Map Requirement:** Resolving TypeScript line numbers requires shipping source maps and enabling `--enable-source-maps`.

  * *Mitigation:* Enable `--enable-source-maps` in the Dockerfile `CMD` and verify minimal runtime impact during load testing.

## 9. Verification & Acceptance Criteria

The implementation of this ADR is considered complete when the following checks pass:

1. [ ] **Collector Component Check:** Confirmed `spanmetrics` is available in the chosen sidecar image (`otelcol-google`, `otelcol-contrib`, or custom `ocb` image) and starts cleanly with `otel-config.yaml`.

2. [ ] **Local & CI Validation:** `weaver registry live-check` passes against the NestJS integration test suite with 100% schema compliance.

3. [ ] **Catalog Generation:** `docs/TELEMETRY_CATALOG.md` is auto-generated and accurately lists `traces.span.metrics.*` (Collector-derived), `gen_ai.client.token.usage` (SDK counter), spans, log events, and GCP query snippets.

4. [ ] **Cloud Run Sidecar Health:** The NestJS container and `otel-collector` sidecar deploy cleanly on Cloud Run using the least-privilege service account.

5. [ ] **Three-Pillar Verification in GCP:**

   * A test request to a Gemini/ADK endpoint produces a complete waterfall in **Cloud Trace** showing `code.file.path` and `code.line.number`.

   * Clicking **View Logs** on that trace opens correlated entries in **Logs Explorer** with accurate `severity` and `sourceLocation`.

   * **Cloud Monitoring** displays `traces_span_metrics_duration_milliseconds_bucket` with clickable **Exemplars** linking back to the Cloud Trace span, alongside `gen_ai_client_token_usage_tokens_total`.

---

## Adoption record (2026-12-14)

The body above is the owner-supplied ADR (revision with the collector `spanmetrics` connector), kept as written apart
from restoring the `mermaid` fence. This record holds the repository-specific decisions and corrections. Where it
differs from the body, this record and [`D28`](../solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14) win.
Corrections found later flow into `D28` and the package card, not into the body.

**Traceability.** `NFR-OBS-01..05` (SRS §4.4), [Package 4.5.7](../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md),
Gate v4.5 #5, `NFR-SEC-01`, `D3`, `D23`, `D24`, `D26`, Constitution VI and Platform Constraints, `CC-07`, `CC-08`.

### Owner decisions (2026-12-14)

1. **Release and gate.** The ADR is implemented as package 4.5.7 of release v4.5 and is **part of Gate v4.5** (check #5).
   The `dev` cut-over, the Gate v4.5 live evaluation and the merge of `release/v4.5` into `main` run after 4.5.7 has merged
   into `release/v4.5`.
2. **Scope beyond the ADR body.** Metrics cover every interaction with a Google Cloud service (Vertex AI Gemini above all,
   also embeddings, Agent Engine code execution, Model Armor, Cloud Storage, Cloud Tasks, Cloud Run Jobs, Identity Platform,
   Secret Manager, Google Drive, the OAuth token endpoint and Cloud SQL), inbound HTTP performance, and notebook usage.
   Every Gemini call goes through Vertex AI; the Gemini Developer API stays forbidden (`NFR-SEC-01`, `D23`).
3. **Notebook usage metrics carry `notebook` and `user` labels.** This departs from the body's general cardinality caution on
   purpose. The bound is: admin-created accounts only (`D22`), owner-only use until v6 and at most 100 notebooks per user
   (`FR-WM-07`). Labels hold internal IDs only, never emails, titles or file names. File paths and line numbers stay off
   every metric, as the body requires.
4. **Residency.** Telemetry storage is pinned to the EU wherever Google Cloud allows it (observability-bucket default
   storage location, log bucket location). Where a signal cannot be pinned, the owner approves a recorded exception for
   **content-free telemetry only**, listed in the region map. Telemetry never carries prompts, source or chunk text, model
   output, note text, notebook titles, file names, email addresses, credentials or signed URLs (`NFR-SEC-01`).
5. **APIs and cost.** The owner approves enabling `telemetry.googleapis.com` (plus `monitoring` and `cloudtrace` if the plan
   shows they are needed) for `dev`. The sidecar scales with its service (minimum 0 instances), so it adds no fixed idle
   cost (`CC-08`). Optional BigQuery sinks and Looker Studio reports are out of scope.

### Corrections to the body (verified 2026-12-14)

| Body says | Verified fact | Source | Consequence |
| :- | :- | :- | :- |
| `gen_ai.system` (§5.2, collector `dimensions`) | Deprecated; replaced by `gen_ai.provider.name` (value `gcp.vertex_ai`). The GenAI conventions moved to `open-telemetry/semantic-conventions-genai`. | opentelemetry.io semconv registry (deprecated GenAI attributes) | Use `gen_ai.provider.name` everywhere; pin the semconv version in the Weaver registry. |
| `gen_ai.client.token.usage` is a Counter | Semantic conventions define it as a **Histogram** (unit `{token}`), labelled by `gen_ai.token.type`. | opentelemetry.io semconv | The plan decides between the semconv histogram and a separate counter; Weaver records the choice. |
| Collector config lists `googleclientauth`, `otlp`, `memory_limiter`, `resourcedetection`, `batch`, `otlphttp` | Google's Cloud Run recipe also requires the `health_check` extension (startup and liveness probes on port `13133`) and the `run.googleapis.com/container-dependencies` ordering; it pins an image tag and exports over OTLP gRPC to `telemetry.googleapis.com:443`. | Google Cloud docs "Deploy the Google-Built OpenTelemetry Collector on Cloud Run" | Add `health_check`; pin an image digest or tag, never `:latest`; the plan picks OTLP gRPC or HTTP and verifies it. |
| `otelcol-google` may lack `spanmetrics` | `otelcol-google:0.166.0` ships `spanmetrics`, `health_check`, `googleclientauth`, `otlphttp`, `googlemanagedprometheus` and the `env` config provider. | `docker run … components` (2026-12-14) | Use `otelcol-google` directly, pinned by digest (§6.1 decision rule, first branch). |
| Exemplars from `spanmetrics` reach Cloud Monitoring | Managed Service for Prometheus stores histogram exemplars; the Telemetry API metrics reference does not mention them; the `googlemanagedprometheus` exporter states exemplar support but is no longer Google's recommended path. | Google Cloud docs (MSP exemplars, Telemetry API `v1.metrics`, `setup-otel`); exporter README | Default to the Telemetry API with a deploy-time switch to the exporter; the cut-over check decides (research R2). |
| `roles/telemetry.writer`, `roles/serviceusage.serviceUsageConsumer` | Both exist (GA). `roles/telemetry.writer` contains `telemetry.traces.write`, `monitoring.timeSeries.create` and `logging.logEntries.create`. | `gcloud iam roles describe` (2026-12-14) | Grant `roles/telemetry.writer` to the `api` and `worker` service accounts. The plan checks whether `serviceUsageConsumer` and `logging.logWriter` are needed or already covered. |
| CPU allocation not discussed | `api` keeps CPU allocated (`cpu_idle = false`, `D16`); `worker` and `web` throttle CPU outside requests (`cpu_idle = true`), sidecars included; health-check probes outside requests need instance-based billing. | `infra/modules/compute/main.tf`; Cloud Run container contract and billing docs | `worker` flushes synchronously at the end of each task through a pipeline without batching; its sidecar gets a startup probe only (research R3). |
| One NestJS service | The repository also runs `apps/worker` (plain Node service), `apps/render` (Cloud Run job on an isolated network with no egress) and `apps/web` (Next.js). | `infra/modules/compute/main.tf`, `D26` | OTel export applies to `api` and `worker`. `render` writes structured logs only. `web` is out of scope beyond Cloud Run's built-in request metrics. |

### Implementation (2026-12-15)

Package 4.5.7 implemented the decision as recorded in
[`D28`](../solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14) (see its
implementation record). Departures from the body: start-up uses `node --import` with
`packages/telemetry/src/register.ts` instead of an `instrumentation.ts` import; token usage uses the semconv-genai
v0.1.0 histograms plus an Everlast counter instead of a `gen_ai.client.token.usage` counter; the NestJS
`TelemetryModule` only flushes telemetry on shutdown and there is no GenAI wrapper layer or route interceptor, because
the HTTP and ADK instrumentations create the spans and a span processor records the tokens; the collector
splits SDK and derived metrics into two pipelines. Exemplar delivery is verified at the `dev` cut-over (Gate v4.5 #5c).

