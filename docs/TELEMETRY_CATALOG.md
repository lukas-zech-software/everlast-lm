<!-- generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`. -->

# Telemetry catalog

Every signal that Everlast LM exports (`NFR-OBS-05`, FR-026, FR-027; `D28`). The registry in `telemetry/registry`
is the source; `pnpm telemetry:check` validates it, `pnpm telemetry:diff <base-ref>` blocks removals and unit or
instrument changes, and `pnpm telemetry:live-check` compares emitted telemetry against it. Signals carry identifiers,
enumerations, counts and durations only, never content (`NFR-SEC-01`, FR-030).

Storage (`D28` region map):

- Spans and span events: Cloud Trace, observability bucket `_Trace` in `europe-west4`.
- Application log lines (including `everlast.usage`): Cloud Logging bucket `everlast-<env>-logs` in `europe-west4`
  with Log Analytics.
- Metrics: Cloud Monitoring (global; content-free, owner-approved exception in `D28`), through the Telemetry API or,
  with `otel_metrics_backend = "managed_prometheus"`, Managed Service for Prometheus. Both queries are listed per metric.

## Resource

Resource attributes the SDK exports (service identity; NFR-OBS-01). Source: sdk. Set by `startTelemetry` from OTEL_SERVICE_NAME, the image tag and DEPLOYMENT_ENVIRONMENT.

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `deployment.environment.name` | enum | recommended | Name of the [deployment environment](https://wikipedia.org/wiki/Deployment_environment) (aka deployment tier). |
| `everlast.telemetry.content_mode` | enum | conditionally required: In the development content mode `full` (DEV-10, D29). | Telemetry content mode of the process (DEV-10, D29; FR-040). |
| `service.name` | string | required | Logical name of the service. |
| `service.version` | string | recommended | The version string of the service component. |
| `telemetry.sdk.language` | enum | recommended | The language of the telemetry SDK. |
| `telemetry.sdk.name` | string | recommended | The name of the telemetry SDK as defined above. |
| `telemetry.sdk.version` | string | recommended | The version string of the telemetry SDK. |


## Dropped at export

Library attributes that are removed at export and never leave the process (NFR-SEC-01, FR-030). Source: library (`instrumentation-http`, `instrumentation-undici`, `instrumentation-pg`, ADK). They can carry client addresses, user agents, URLs with paths or queries, SQL text, agent descriptions or error messages, so `AllowlistSpanExporter` drops them; only `TELEMETRY_ATTRIBUTE_FILTER=off` in the live-check job lets Weaver see them.

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `client.address` | string | recommended | Client address - domain name if available without reverse DNS lookup; otherwise, IP address or UNIX domain socket name. |
| `db.namespace` | string | recommended | The name of the database, fully qualified within the server address and port. |
| `db.postgresql.idle.timeout.millis` | int | recommended | Idle timeout of the pg pool, set by instrumentation-pg on connect spans. |
| `db.query.text` | string | recommended | The database query being executed. |
| `exception.message` | string | recommended | The exception message. |
| `gcp.vertex.agent.event_id` | string | recommended | ADK event ID on agent spans. |
| `gcp.vertex.agent.invocation_id` | string | recommended | ADK invocation ID on agent spans. |
| `gen_ai.agent.description` | string | recommended | Free-form description of the GenAI agent provided by the application. |
| `http.request.method_original` | string | recommended | Original HTTP method sent by the client in the request line. |
| `network.peer.address` | string | recommended | Peer address of the network connection - IP address or UNIX domain socket name. |
| `network.peer.port` | int | recommended | Peer port number of the network connection. |
| `network.protocol.version` | string | recommended | The actual version of the protocol used for network communication. |
| `url.full` | string | recommended | Absolute URL describing a network resource according to [RFC3986](https://www.rfc-editor.org/rfc/rfc3986). |
| `url.path` | string | recommended | The [URI path](https://www.rfc-editor.org/rfc/rfc3986#section-3.3) component. |
| `url.query` | string | recommended | The [URI query](https://www.rfc-editor.org/rfc/rfc3986#section-3.4) component. |
| `url.scheme` | string | recommended | The [URI scheme](https://www.rfc-editor.org/rfc/rfc3986#section-3.1) component identifying the used protocol. |
| `user_agent.original` | string | recommended | Value of the [HTTP User-Agent](https://www.rfc-editor.org/rfc/rfc9110.html#field.user-agent) header sent by the client. |


## Development content mode only (`DEV-10`)

GenAI content attributes exported only in the development content mode `full` (DEV-10, D29; FR-036). Source: sdk (`withGenAiSpan` for direct Gemini calls) and ADK with `SPAN_ONLY` capture. In mode `redacted` they are neither recorded nor exported; in mode `full` credentials are masked and values are cut at 16 KiB.

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `gen_ai.input.messages` | any | recommended | The chat history provided to the model as an input. |
| `gen_ai.output.messages` | any | recommended | Messages returned by the model where each message represents a specific model response (choice, candidate). |
| `gen_ai.system_instructions` | any | recommended | The system message or instructions provided to the GenAI model separately from the chat history. |
| `gen_ai.tool.call.arguments` | any | recommended | Parameters passed to the tool call. |
| `gen_ai.tool.call.result` | any | recommended | The result returned by the tool call (if any and if execution was successful). |
| `gen_ai.tool.definitions` | any | recommended | The list of tool definitions available to the GenAI agent or model. |


## Spans

### `span.everlast.db.client` (client)

S3: Cloud SQL (PostgreSQL) query inside a request or job; no statement text.

Source: library (`instrumentation-pg`, `requireParentSpan`), classified `gcp.client.service = cloudsql`,
`everlast.gcp.operation = query`. Background polling outside a request or job creates no span.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `db.operation.name` | string | recommended | The name of the operation or command being executed. |
| `db.system.name` | enum | required | The database management system (DBMS) product as identified by the client instrumentation. |
| `error.type` | enum | conditionally required: If the query failed. | Describes a class of error the operation ended with. |
| `everlast.gcp.operation` | enum | required | Bounded operation of a Google Cloud client call (FR-012, research R9). |
| `gcp.client.service` | string | required | Identifies the Google Cloud service for which the official client library is intended. |


### `span.everlast.gcp.client` (client)

S2: outbound call to a Google Cloud API, classified by host and path (FR-012, research R9).

Source: library (`instrumentation-undici`, `instrumentation-http`) plus the classifier in
`packages/telemetry/src/gcp-services.ts`. Each retry attempt is its own span. Calls to the metadata server are
not traced. Google Cloud: Trace Explorer filter `gcp.client.service`; derived metrics M1/M2.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the call failed. | Describes a class of error the operation ended with. |
| `everlast.gcp.operation` | enum | required | Bounded operation of a Google Cloud client call (FR-012, research R9). |
| `gcp.client.service` | string | required | Identifies the Google Cloud service for which the official client library is intended. |
| `http.request.method` | enum | required | HTTP request method. |
| `http.response.status_code` | int | conditionally required: If a response was received. | [HTTP response status code](https://tools.ietf.org/html/rfc7231#section-6). |
| `server.address` | string | recommended | Server domain name if available without reverse DNS lookup; otherwise, IP address or UNIX domain socket name. |
| `server.port` | int | recommended | Server port number. |


### `span.everlast.gen_ai.agent` (internal)

S5: ADK agent run (`invoke_agent …`) and tool call (`execute_tool …`).

Source: library (ADK 2.5.0 built-in telemetry, FR-016); code location stamped from the telemetry context.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `code.file.path` | string | recommended | The source code filename that identifies the code unit as uniquely as possible (preferably an absolute file path). |
| `code.function.name` | string | recommended | The method or function fully-qualified name without arguments. |
| `code.line.number` | int | recommended | The line number in `code.file.path` best representing the operation. |
| `error.type` | enum | conditionally required: If the run failed. | Describes a class of error the operation ended with. |
| `everlast.feature` | enum | recommended | Application feature that made the GenAI call (FR-014). |
| `gen_ai.agent.name` | string | recommended | Human-readable name of the GenAI agent or workflow provided by the application. |
| `gen_ai.conversation.id` | string | opt in | The unique identifier for a conversation (session, thread), used to store and correlate messages within this conversation. |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | recommended | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | opt in | The name of the GenAI model a request is being made to. |
| `gen_ai.tool.call.id` | string | opt in | The tool call identifier supplied by the model or provider. |
| `gen_ai.tool.name` | string | opt in | Name of the tool utilized by the agent. |
| `gen_ai.tool.type` | string | opt in | Type of the tool utilized by the agent. |


### `span.everlast.gen_ai.inference` (client)

S4/S5: Gemini call on Vertex AI (`{operation} {model}`), from `withGenAiSpan` or ADK inference spans.

Source: `withGenAiSpan` (`packages/cloud`, `packages/studio`) and ADK 2.5.0 (content capture forced off). The
code location is stamped from the telemetry context (FR-005). Token attributes feed M3/M4 exactly once.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `code.file.path` | string | recommended | The source code filename that identifies the code unit as uniquely as possible (preferably an absolute file path). |
| `code.function.name` | string | recommended | The method or function fully-qualified name without arguments. |
| `code.line.number` | int | recommended | The line number in `code.file.path` best representing the operation. |
| `error.type` | enum | conditionally required: If the call failed (HTTP status, error class, `timeout` or `aborted`). | Describes a class of error the operation ended with. |
| `everlast.feature` | enum | required | Application feature that made the GenAI call (FR-014). |
| `gen_ai.agent.name` | string | opt in | Human-readable name of the GenAI agent or workflow provided by the application. |
| `gen_ai.conversation.id` | string | opt in | The unique identifier for a conversation (session, thread), used to store and correlate messages within this conversation. |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | required | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | required | The name of the GenAI model a request is being made to. |
| `gen_ai.response.finish_reasons` | string[] | recommended | Array of reasons the model stopped generating tokens, corresponding to each generation received. |
| `gen_ai.response.model` | string | recommended | The name of the model that generated the response. |
| `gen_ai.usage.cache_read.input_tokens` | int | opt in | The number of input tokens served from a provider-managed cache. |
| `gen_ai.usage.input_tokens` | int | recommended | The total number of input (prompt) tokens across all modalities. |
| `gen_ai.usage.output_tokens` | int | recommended | The total number of output (completion) tokens across all modalities. |
| `gen_ai.usage.reasoning.output_tokens` | int | opt in | The number of output tokens used for reasoning (e.g. |


### `span.everlast.http.client` (client)

S2b: outbound call to a non-Google destination (web sources, the local worker); no host and no URL (FR-018).

Source: library (`instrumentation-undici`, `instrumentation-http`).

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the call failed. | Describes a class of error the operation ended with. |
| `http.request.method` | enum | required | HTTP request method. |
| `http.response.status_code` | int | conditionally required: If a response was received. | [HTTP response status code](https://tools.ietf.org/html/rfc7231#section-6). |


### `span.everlast.http.server` (server)

S1: inbound HTTP request of api or worker, named `{method} {route}`.

Source: library (`@opentelemetry/instrumentation-http`, `instrumentation-express`) plus the api route interceptor and
the worker handler. `http.route` is the route template or `unmatched` (FR-021). Health probes are never traced.
Google Cloud: Trace Explorer, filter `service.name` and `http.route`.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the request failed (status 5xx or exception). | Describes a class of error the operation ended with. |
| `http.request.method` | enum | required | HTTP request method. |
| `http.response.status_code` | int | conditionally required: If a response was sent. | [HTTP response status code](https://tools.ietf.org/html/rfc7231#section-6). |
| `http.route` | string | required | The matched route template for the request. |
| `server.port` | int | recommended | Server port number. |


### `span.everlast.job` (consumer)

S6: one outbox job in worker, named `job {kind}`, child of the enqueuing request (FR-003, research R10).

Source: sdk (`apps/worker/src/jobs.ts`); parent = `payload.traceparent` when valid, else a new root.

Stored in: Cloud Trace (`_Trace`, `europe-west4`).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the job failed. | Describes a class of error the operation ended with. |
| `everlast.job.attempt` | int | required | Delivery attempt of the outbox job, starting at 1. |
| `everlast.job.kind` | enum | required | Kind of the outbox job a worker span processes (FR-003). |
| `everlast.notebook.id` | string | recommended | Internal notebook UUID the work belongs to (NFR-OBS-04, D22). |


## Events

### `exception`

Exception recorded on a span; frame lines only, never the message (FR-030, research R8).

Source: library and sdk; `exception.message` is dropped and the stack header removed at export.

Stored in: Cloud Trace, as a span event.

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `exception.stacktrace` | string | recommended | A stacktrace as a string in the natural representation for the language runtime. |
| `exception.type` | string | required | The type of the exception (its fully-qualified class name, if applicable). |


### `everlast.usage`

L1: one structured log line per usage action (FR-024), stored in the EU log bucket.

Source: sdk (`recordUsage`), written as JSON to stdout with trace fields. Log Analytics:
`SELECT JSON_VALUE(json_payload, '$."everlast.notebook.id"') AS notebook, COUNT(*) FROM
`<project>.europe-west4.everlast-<env>-logs._AllLogs` WHERE JSON_VALUE(json_payload, '$.event_name') =
'everlast.usage' GROUP BY notebook`.

Stored in: Cloud Logging `everlast-<env>-logs` (`europe-west4`, Log Analytics).

| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.action` | enum | required | Notebook usage action (FR-022). |
| `everlast.notebook.id` | string | required | Internal notebook UUID the work belongs to (NFR-OBS-04, D22). |
| `everlast.outcome` | enum | required | Outcome of a usage action (FR-022). |
| `everlast.source.media_type` | string | conditionally required: For `source.added` and `source.removed`. | Media type of the added or removed source, from the `C-01` source media-type enum. |
| `everlast.studio.artifact_type` | enum | conditionally required: For `studio.requested` and `studio.finished`. | Studio artifact type of a Studio usage action. |
| `user.id` | string | required | Unique identifier of the user. |


## Metrics

### Recorded by the SDK

#### `gen_ai.client.embeddings.operation.input_tokens`

M3c: input tokens per successful embeddings operation (semconv-genai v0.1.0). Histogram, unit `{token}`.

Source: sdk (`GenAiTokenSpanProcessor`). Query by `everlast.feature` (ingestion, notes assistant).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.client.embeddings.operation.input_tokens` through the Telemetry API or `gen_ai_client_embeddings_operation_input_tokens` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "everlast.feature") (rate({"gen_ai.client.embeddings.operation.input_tokens_bucket"}[5m])))`; totals: `sum by ("everlast.feature") (increase({"gen_ai.client.embeddings.operation.input_tokens_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, everlast_feature) (rate(gen_ai_client_embeddings_operation_input_tokens_bucket[5m])))`; totals: `sum by (everlast_feature) (increase(gen_ai_client_embeddings_operation_input_tokens_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.feature` | enum | required | Application feature that made the GenAI call (FR-014). |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | required | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | required | The name of the GenAI model a request is being made to. |


#### `gen_ai.client.inference.operation.input_tokens`

M3a: input tokens per successful Gemini inference operation (semconv-genai v0.1.0). Histogram, unit `{token}`.

Source: sdk (`GenAiTokenSpanProcessor`). Recorded once per span with usage metadata; failed calls record no
point (FR-017). Query by `gen_ai.request.model` and `everlast.feature`.

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.client.inference.operation.input_tokens` through the Telemetry API or `gen_ai_client_inference_operation_input_tokens` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.request.model", "everlast.feature") (rate({"gen_ai.client.inference.operation.input_tokens_bucket"}[5m])))`; totals: `sum by ("gen_ai.request.model", "everlast.feature") (increase({"gen_ai.client.inference.operation.input_tokens_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_request_model, everlast_feature) (rate(gen_ai_client_inference_operation_input_tokens_bucket[5m])))`; totals: `sum by (gen_ai_request_model, everlast_feature) (increase(gen_ai_client_inference_operation_input_tokens_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.feature` | enum | required | Application feature that made the GenAI call (FR-014). |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | required | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | required | The name of the GenAI model a request is being made to. |


#### `gen_ai.client.inference.operation.output_tokens`

M3b: output tokens per successful Gemini inference operation (semconv-genai v0.1.0). Histogram, unit `{token}`.

Source: sdk (`GenAiTokenSpanProcessor`). Query by `gen_ai.request.model` and `everlast.feature`.

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.client.inference.operation.output_tokens` through the Telemetry API or `gen_ai_client_inference_operation_output_tokens` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.request.model", "everlast.feature") (rate({"gen_ai.client.inference.operation.output_tokens_bucket"}[5m])))`; totals: `sum by ("gen_ai.request.model", "everlast.feature") (increase({"gen_ai.client.inference.operation.output_tokens_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_request_model, everlast_feature) (rate(gen_ai_client_inference_operation_output_tokens_bucket[5m])))`; totals: `sum by (gen_ai_request_model, everlast_feature) (increase(gen_ai_client_inference_operation_output_tokens_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.feature` | enum | required | Application feature that made the GenAI call (FR-014). |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | required | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | required | The name of the GenAI model a request is being made to. |


#### `everlast.genai.token.usage`

M4: Gemini tokens by model, feature, token kind and (for notebook work) notebook and user (FR-015, FR-023). Counter, unit `{token}`.

Source: sdk (`GenAiTokenSpanProcessor`, the single token recorder). Query by `everlast.notebook.id` and
`everlast.token.kind`, or by `gen_ai.request.model` and `everlast.feature` (dashboard "Gemini tokens").

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `everlast.genai.token.usage` through the Telemetry API or `everlast_genai_token_usage_total` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `sum by ("everlast.notebook.id", "everlast.token.kind") (increase({"everlast.genai.token.usage"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `sum by (everlast_notebook_id, everlast_token_kind) (increase(everlast_genai_token_usage_total[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.feature` | enum | required | Application feature that made the GenAI call (FR-014). |
| `everlast.notebook.id` | string | conditionally required: If the call ran for a notebook. | Internal notebook UUID the work belongs to (NFR-OBS-04, D22). |
| `everlast.token.kind` | enum | required | Token kind of the project token counter (FR-015, FR-023). |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | required | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | required | The name of the GenAI model a request is being made to. |
| `user.id` | string | conditionally required: If the call ran for a notebook (the notebook owner for background work). | Unique identifier of the user. |


#### `everlast.notebook.actions`

M5: notebook usage actions per notebook and user (FR-022). Counter, unit `{action}`.

Source: sdk (`recordUsage`, called by the owning service after commit). Query by `everlast.notebook.id` and
`everlast.action` (dashboard "Notebook usage").

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `everlast.notebook.actions` through the Telemetry API or `everlast_notebook_actions_total` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `sum by ("everlast.notebook.id", "everlast.action") (increase({"everlast.notebook.actions"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `sum by (everlast_notebook_id, everlast_action) (increase(everlast_notebook_actions_total[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `everlast.action` | enum | required | Notebook usage action (FR-022). |
| `everlast.notebook.id` | string | required | Internal notebook UUID the work belongs to (NFR-OBS-04, D22). |
| `everlast.outcome` | enum | required | Outcome of a usage action (FR-022). |
| `everlast.source.media_type` | string | conditionally required: For `source.added` and `source.removed`. | Media type of the added or removed source, from the `C-01` source media-type enum. |
| `everlast.studio.artifact_type` | enum | conditionally required: For `studio.requested` and `studio.finished`. | Studio artifact type of a Studio usage action. |
| `user.id` | string | required | Unique identifier of the user. |


### Derived by the collector (spanmetrics)

#### `traces.span.metrics.calls`

M1: span count per service, span name, kind, status and the R12 dimensions (FR-013, FR-020). Counter, unit `{call}`.

Source: collector (`spanmetrics`, dimensions also `span.name`, `span.kind`, `status.code`; at most 500 series).
Query by `http.route` for server spans, `gcp.client.service` for Google calls (dashboard "HTTP", "Google Cloud").

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `traces.span.metrics.calls` through the Telemetry API or `traces_span_metrics_calls_total` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `sum by ("http.route", "http.response.status_code") (increase({"traces.span.metrics.calls"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `sum by (http_route, http_response_status_code) (increase(traces_span_metrics_calls_total[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | opt in | Describes a class of error the operation ended with. |
| `everlast.feature` | enum | opt in | Application feature that made the GenAI call (FR-014). |
| `everlast.gcp.operation` | enum | opt in | Bounded operation of a Google Cloud client call (FR-012, research R9). |
| `gcp.client.service` | string | opt in | Identifies the Google Cloud service for which the official client library is intended. |
| `gen_ai.operation.name` | enum | opt in | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | opt in | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | opt in | The name of the GenAI model a request is being made to. |
| `http.request.method` | enum | opt in | HTTP request method. |
| `http.response.status_code` | int | opt in | [HTTP response status code](https://tools.ietf.org/html/rfc7231#section-6). |
| `http.route` | string | opt in | The matched route template for the request. |


#### `traces.span.metrics.duration`

M2: span duration histogram (5 ms … 120 s) with exemplars linking to the span (FR-013, FR-020). Histogram, unit `s`.

Source: collector (`spanmetrics`). Query the 95th percentile by `gen_ai.request.model` for Gemini spans, by
`http.route` for server spans; exemplars open the trace (Gate v4.5 #5c).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `traces.span.metrics.duration` through the Telemetry API or `traces_span_metrics_duration_seconds` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.request.model") (rate({"traces.span.metrics.duration_bucket"}[5m])))`; totals: `sum by ("gen_ai.request.model") (increase({"traces.span.metrics.duration_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_request_model) (rate(traces_span_metrics_duration_seconds_bucket[5m])))`; totals: `sum by (gen_ai_request_model) (increase(traces_span_metrics_duration_seconds_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | opt in | Describes a class of error the operation ended with. |
| `everlast.feature` | enum | opt in | Application feature that made the GenAI call (FR-014). |
| `everlast.gcp.operation` | enum | opt in | Bounded operation of a Google Cloud client call (FR-012, research R9). |
| `gcp.client.service` | string | opt in | Identifies the Google Cloud service for which the official client library is intended. |
| `gen_ai.operation.name` | enum | opt in | The name of the operation being performed. |
| `gen_ai.provider.name` | enum | opt in | The Generative AI provider as identified by the client or server instrumentation. |
| `gen_ai.request.model` | string | opt in | The name of the GenAI model a request is being made to. |
| `http.request.method` | enum | opt in | HTTP request method. |
| `http.response.status_code` | int | opt in | [HTTP response status code](https://tools.ietf.org/html/rfc7231#section-6). |
| `http.route` | string | opt in | The matched route template for the request. |


### Accepted library metrics

#### `gen_ai.execute_tool.duration`

Library (ADK 2.5.0): duration of a tool call. Histogram, unit `s`.

Source: library (ADK built-in telemetry).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.execute_tool.duration` through the Telemetry API or `gen_ai_execute_tool_duration_seconds` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.tool.name") (rate({"gen_ai.execute_tool.duration_bucket"}[5m])))`; totals: `sum by ("gen_ai.tool.name") (increase({"gen_ai.execute_tool.duration_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_tool_name) (rate(gen_ai_execute_tool_duration_seconds_bucket[5m])))`; totals: `sum by (gen_ai_tool_name) (increase(gen_ai_execute_tool_duration_seconds_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the tool call failed. | Describes a class of error the operation ended with. |
| `gen_ai.agent.name` | string | required | Human-readable name of the GenAI agent or workflow provided by the application. |
| `gen_ai.tool.name` | string | required | Name of the tool utilized by the agent. |
| `gen_ai.tool.type` | string | required | Type of the tool utilized by the agent. |


#### `gen_ai.invoke_agent.duration`

Library (ADK 2.5.0): duration of an agent invocation. Histogram, unit `s`.

Source: library (ADK built-in telemetry).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.invoke_agent.duration` through the Telemetry API or `gen_ai_invoke_agent_duration_seconds` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.agent.name") (rate({"gen_ai.invoke_agent.duration_bucket"}[5m])))`; totals: `sum by ("gen_ai.agent.name") (increase({"gen_ai.invoke_agent.duration_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_agent_name) (rate(gen_ai_invoke_agent_duration_seconds_bucket[5m])))`; totals: `sum by (gen_ai_agent_name) (increase(gen_ai_invoke_agent_duration_seconds_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the invocation failed. | Describes a class of error the operation ended with. |
| `gen_ai.agent.name` | string | required | Human-readable name of the GenAI agent or workflow provided by the application. |


#### `gen_ai.invoke_agent.inference_calls`

Library (ADK 2.5.0): model calls per agent invocation. Histogram, unit `1`.

Source: library (ADK built-in telemetry).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.invoke_agent.inference_calls` through the Telemetry API or `gen_ai_invoke_agent_inference_calls` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.agent.name") (rate({"gen_ai.invoke_agent.inference_calls_bucket"}[5m])))`; totals: `sum by ("gen_ai.agent.name") (increase({"gen_ai.invoke_agent.inference_calls_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_agent_name) (rate(gen_ai_invoke_agent_inference_calls_bucket[5m])))`; totals: `sum by (gen_ai_agent_name) (increase(gen_ai_invoke_agent_inference_calls_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `gen_ai.agent.name` | string | required | Human-readable name of the GenAI agent or workflow provided by the application. |


#### `gen_ai.invoke_agent.tool_calls`

Library (ADK 2.5.0): tool calls per agent invocation. Histogram, unit `1`.

Source: library (ADK built-in telemetry).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.invoke_agent.tool_calls` through the Telemetry API or `gen_ai_invoke_agent_tool_calls` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.agent.name") (rate({"gen_ai.invoke_agent.tool_calls_bucket"}[5m])))`; totals: `sum by ("gen_ai.agent.name") (increase({"gen_ai.invoke_agent.tool_calls_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_agent_name) (rate(gen_ai_invoke_agent_tool_calls_bucket[5m])))`; totals: `sum by (gen_ai_agent_name) (increase(gen_ai_invoke_agent_tool_calls_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `gen_ai.agent.name` | string | required | Human-readable name of the GenAI agent or workflow provided by the application. |


#### `gen_ai.invoke_workflow.duration`

Library (ADK 2.5.0): duration of one workflow invocation. Histogram, unit `s`.

Source: library (ADK built-in telemetry, recorded unconditionally).

Stored in: Cloud Monitoring (global; content-free, owner-approved `D28` exception), as `gen_ai.invoke_workflow.duration` through the Telemetry API or `gen_ai_invoke_workflow_duration_seconds` in Managed Service for Prometheus.

Queries:

- Telemetry API (`telemetry_api`, default): `histogram_quantile(0.95, sum by (le, "gen_ai.workflow.name") (rate({"gen_ai.invoke_workflow.duration_bucket"}[5m])))`; totals: `sum by ("gen_ai.workflow.name") (increase({"gen_ai.invoke_workflow.duration_sum"}[1d]))`
- Managed Service for Prometheus (`managed_prometheus`): `histogram_quantile(0.95, sum by (le, gen_ai_workflow_name) (rate(gen_ai_invoke_workflow_duration_seconds_bucket[5m])))`; totals: `sum by (gen_ai_workflow_name) (increase(gen_ai_invoke_workflow_duration_seconds_sum[1d]))`


| Attribute | Type | Requirement | Description |
| :- | :- | :- | :- |
| `error.type` | enum | conditionally required: If the workflow failed. | Describes a class of error the operation ended with. |
| `gen_ai.operation.name` | enum | required | The name of the operation being performed. |
| `gen_ai.workflow.name` | string | conditionally required: If the workflow is named. | Name of the ADK workflow (the root agent) that ran. |
| `gen_ai.workflow.nested` | boolean | conditionally required: If the workflow ran inside another workflow. | True when the workflow ran inside another workflow. |


## Custom attributes

### `everlast.action`

Notebook usage action (FR-022).
Values: `notebook.created`, `notebook.opened`, `notebook.deleted`, `source.added`, `source.removed`, `chat.turn`, `note.saved`, `studio.requested`, `studio.finished`.

### `everlast.feature`

Application feature that made the GenAI call (FR-014). Set by `runWithTelemetryContext` at every GenAI call site; Studio features equal the artifact type.
Values: `chat`, `code_execution`, `source_guide`, `topic_emoji`, `overview`, `follow_ups`, `report_suggestions`, `quiz_grading`, `notes_assistant`, `ingestion`, `report`, `mindmap`, `data_table`, `flashcards`, `quiz`, `learning_overview`, `slide_deck`, `infographic`.

### `everlast.gcp.operation`

Bounded operation of a Google Cloud client call (FR-012, research R9).
Values: `generate_content`, `count_tokens`, `embed_content`, `sandbox_create`, `sandbox_execute`, `sandbox_delete`, `sanitize_user_prompt`, `sanitize_model_response`, `process`, `recognize`, `batch_recognize`, `upload`, `download`, `delete`, `get_metadata`, `sign_blob`, `create_task`, `run_job`, `get_operation`, `accounts_lookup`, `accounts_update`, `config`, `public_keys`, `access_version`, `add_version`, `create_secret`, `files_get`, `files_export`, `token`, `query`, `get_instance`, `patch_instance`, `other`.

### `everlast.job.attempt`

Delivery attempt of the outbox job, starting at 1.
Type: int.

### `everlast.job.kind`

Kind of the outbox job a worker span processes (FR-003).
Values: `ingest`, `sync`, `cleanup`, `studio`.

### `everlast.notebook.id`

Internal notebook UUID the work belongs to (NFR-OBS-04, D22). The only notebook label; a bare ID that resolves to no content once the notebook is deleted.
Type: string.

### `everlast.outcome`

Outcome of a usage action (FR-022).
Values: `none`, `answered`, `refused`, `failed`, `completed`, `cancelled`.

### `everlast.source.media_type`

Media type of the added or removed source, from the `C-01` source media-type enum.
Type: string.

### `everlast.studio.artifact_type`

Studio artifact type of a Studio usage action.
Values: `report`, `mindmap`, `data_table`, `flashcards`, `quiz`, `learning_overview`, `slide_deck`, `infographic`.

### `everlast.telemetry.content_mode`

Telemetry content mode of the process (DEV-10, D29; FR-040). Read once from EVERLAST_TELEMETRY_CONTENT at start-up; set as a resource attribute in mode `full` only.
Values: `redacted`, `full`.

### `everlast.token.kind`

Token kind of the project token counter (FR-015, FR-023).
Values: `input`, `output`, `cache_read_input`, `reasoning_output`.

