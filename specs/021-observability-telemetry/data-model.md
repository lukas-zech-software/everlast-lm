# Data Model: Observability & Telemetry (Package 4.5.7)

No application database table, `C-01`..`C-03` schema or HTTP contract changes. The "data" of this package is the set of
telemetry signals, declared in the Weaver registry (`NFR-OBS-05`) and catalogued in
[contracts/telemetry-signals.md](contracts/telemetry-signals.md). This file defines the entities, their attributes,
validation rules and lifecycle.

## Entities

### Telemetry context (`NFR-OBS-02`, `NFR-OBS-04`)

In-process only (its own `AsyncLocalStorage`, independent of the OpenTelemetry context so it also works with telemetry off; never exported as baggage; implementation flow-back from T016). Nested contexts override the feature and inherit notebook and user.

| Field | Type | Rule |
| :- | :- | :- |
| `feature` | enum `everlast.feature` | Required inside GenAI work: `chat`, `code_execution`, `source_guide`, `topic_emoji`, `overview`, `follow_ups`, `report_suggestions`, `quiz_grading`, `notes_assistant`, `ingestion`, and the Studio artifact types `report`, `mindmap`, `data_table`, `flashcards`, `quiz`, `learning_overview`, `slide_deck`, `infographic` (fixed in the registry by T013 and unchanged at T080; OCR, screening and speech are not Gemini calls, and embeddings belong to the feature that embeds) |
| `notebookId` | UUID | Optional; set when the work belongs to one notebook |
| `userId` | internal user ID | Optional; the authenticated user, or the notebook owner for background work |
| `codeLocation` | `{ filePath, lineNumber, functionName }` | Captured at `runWithTelemetryContext` / `withGenAiSpan` call site; repository-relative `.ts` path |

### Span (`NFR-OBS-01`)

| Attribute group | Attributes (allowlisted) | Notes |
| :- | :- | :- |
| HTTP server | `http.request.method`, `http.route`, `http.response.status_code`, `error.type`, `server.port`, `user_agent.original` excluded | `http.route` is a template or `unmatched`; no `url.*` |
| HTTP client (Google) | `http.request.method`, `http.response.status_code`, `server.address` (Google hosts only), `gcp.client.service`, `everlast.gcp.operation`, `error.type` | No `url.full`/`url.path`/`url.query` |
| HTTP client (non-Google) | `http.request.method`, `http.response.status_code`, `error.type` | No host, no URL |
| Database | `db.system.name`, `db.operation.name`, `gcp.client.service = cloudsql`, `error.type` | No `db.query.text`, no parameters |
| GenAI / agent | `gen_ai.provider.name`, `gen_ai.operation.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.response.finish_reasons`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, `gen_ai.usage.reasoning.output_tokens`, `gen_ai.agent.name`, `gen_ai.tool.name`, `gen_ai.tool.call.id`, `gen_ai.conversation.id`, `everlast.feature`, `code.file.path`, `code.line.number`, `code.function.name` | Never `gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments`, `gen_ai.tool.call.result` |
| Job | `everlast.job.kind` (`ingest`, `sync`, `cleanup`, `studio`), `everlast.job.attempt`, `everlast.notebook.id` | Parent = `payload.traceparent` when present and valid |
| Exception event | `exception.type`, `exception.stacktrace` (frames only) | No `exception.message` |
| Resource | `service.name` (`everlast-api`, `everlast-worker`), `service.version` (image tag), `deployment.environment.name`, GCP/Cloud Run attributes added by the collector | — |

**Validation**: the export filter drops every attribute not in the generated allowlist (R8). Span status `ERROR` on
failure; `error.type` = HTTP status, error class name or `timeout`/`aborted`.

**Lifecycle**: created on request/task/job start, ended on response end (SSE: stream end), exported in batches (`api`)
or at task end (`worker`); dropped if the bounded queue is full or the collector is unreachable.

### Derived metric (collector `spanmetrics`; `NFR-OBS-02`, `NFR-OBS-03`)

| Metric | Instrument | Unit | Dimensions |
| :- | :- | :- | :- |
| `traces.span.metrics.calls` | Counter | `{call}` | `service.name`, `span.name`, `span.kind`, `status.code` + R12 dimension list |
| `traces.span.metrics.duration` | Histogram (explicit buckets 5 ms … 120 s) | `s` | same; exemplars (`trace_id`, `span_id`) |

Cardinality ≤ 500 series per metric (overflow series beyond).

### SDK metric (`NFR-OBS-02`, `NFR-OBS-04`)

| Metric | Instrument | Unit | Attributes |
| :- | :- | :- | :- |
| `gen_ai.client.inference.operation.input_tokens`, `gen_ai.client.inference.operation.output_tokens`, `gen_ai.client.embeddings.operation.input_tokens` (semconv-genai v0.1.0; replaces the deprecated `gen_ai.client.token.usage`/`gen_ai.token.type`) | Histogram | `{token}` | `gen_ai.provider.name`, `gen_ai.operation.name`, `gen_ai.request.model`, `everlast.feature` |
| `everlast.genai.token.usage` | Counter | `{token}` | `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.operation.name`, `everlast.feature`, `everlast.token.kind` (`input`/`output`/`cache_read_input`/`reasoning_output`), optional `everlast.notebook.id`, `user.id` |
| `everlast.notebook.actions` | Counter | `{action}` | `everlast.notebook.id`, `user.id`, `everlast.action`, `everlast.outcome`, optional `everlast.source.media_type`, `everlast.studio.artifact_type` |

### Usage action (`NFR-OBS-04`)

| `everlast.action` | Emitted by (owner) | `everlast.outcome` | Extra attribute |
| :- | :- | :- | :- |
| `notebook.created` | `NotebooksService` create | `none` | — |
| `notebook.opened` | `NotebooksService.opened` (`POST …/opened`, sent once per open) | `none` | — |
| `notebook.deleted` | notebook deletion service | `none` | — |
| `source.added` | `SourcesService` (upload, URL, Drive), `NoteSourceService` (note→source) | `none` | `everlast.source.media_type` |
| `source.removed` | `SourcesService` delete | `none` | `everlast.source.media_type` |
| `chat.turn` | `ChatService` turn completion | `answered` / `refused` / `failed` | — |
| `note.saved` | `NotesService` create/save | `none` | — |
| `studio.requested` | `StudioService` create job (incl. retry) | `none` | `everlast.studio.artifact_type` |
| `studio.finished` | `packages/studio` runner terminal transition | `completed` / `failed` / `cancelled` | `everlast.studio.artifact_type` |

**Rules**: emit after the owning transaction committed; never for rejected authorization or validation; a failure to
record is swallowed (FR-025). Each emission writes one counter increment and one usage log event.

### Structured log entry (`NFR-OBS-01`, `NFR-OBS-04`)

Schema: [contracts/log-entry.schema.json](contracts/log-entry.schema.json). Required: `severity`, `message`. With an
active span: `logging.googleapis.com/trace`, `logging.googleapis.com/spanId`, `logging.googleapis.com/trace_sampled`.
Always (when resolvable): `logging.googleapis.com/sourceLocation` `{file, line, function}`. Usage events add
`event_name` (`everlast.usage`), `everlast.action`, `everlast.notebook.id`, `user.id`, `everlast.outcome` and the extra
attributes. Context values are strings, numbers, booleans or null only (IDs, enums, counts).

**Severity mapping (FR-007)**: `verbose`/`debug` → `DEBUG`, `log` → `INFO`, `warn` → `WARNING`, `error` → `ERROR`,
`fatal` → `CRITICAL`.

### Job payload trace field (`NFR-OBS-01`, R10)

`payload.traceparent?: string` — W3C `traceparent` (`00-<32 hex>-<16 hex>-<2 hex>`); invalid values are ignored
(new trace). Job payloads are `Record<string, string>` (`packages/db/src/jobs.ts`), so the field is a flat string key,
set by the single enqueue function when a span is active and ignored by job logic.

### Telemetry registry (`NFR-OBS-05`)

Weaver groups per signal: `id`, `type` (`attribute_group`, `span`, `metric`, `event`), `brief`, `note` (source:
`sdk` / `collector` / `library`, Google Cloud query example), `stability`, `unit`, `instrument`, attributes with
`requirement_level`. Upstream references to semantic-conventions `v1.45.0` and semantic-conventions-genai `v0.1.0`.
Generated artefacts: `packages/telemetry/src/generated/{names,enums,helpers,allowlist}.ts`, `docs/TELEMETRY_CATALOG.md`.
