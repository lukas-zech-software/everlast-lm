# Contract: Telemetry signals (`NFR-OBS-01..05`)

The binding source after implementation is the Weaver registry (`telemetry/registry/`) and the generated
`docs/TELEMETRY_CATALOG.md`. This contract is the target the registry must encode; changes after merge follow the
registry diff rules (FR-029). Attribute details: [data-model.md](../data-model.md).

## Naming

- Custom namespace: `everlast.*`. Upstream conventions keep their names (`http.*`, `db.*`, `gen_ai.*`, `code.*`,
  `gcp.client.service`, `user.id`, `error.type`).
- Upstream registries: `semantic-conventions` `v1.45.0` (`model/`), `semantic-conventions-genai` `v0.1.0`.
- Instrumentation scope: the single `@everlast-lm/telemetry` scope (`INSTRUMENTATION_SCOPE`) for helpers, the token recorder and usage (implementation flow-back, T045/T058).

## Signals

| ID | Kind | Name | Instrument / unit | Source | Required attributes | Google Cloud query (Telemetry API naming) |
| :- | :- | :- | :- | :- | :- | :- |
| S1 | span | HTTP server `{method} {route}` | — | library (`http`, `express`, `nestjs-core`); the SDK names unmatched requests `unmatched`, and `apps/worker` sets its drain route with `setHttpRoute` (no API route interceptor; flow-back T052/T053) | `http.request.method`, `http.route`, `http.response.status_code` | Trace Explorer: `service.name`, `http.route` |
| S2 | span | HTTP client (Google) | — | library (`undici`, `http`) + classifier | `gcp.client.service`, `everlast.gcp.operation`, `http.response.status_code` | Trace Explorer filter `gcp.client.service` |
| S3 | span | Cloud SQL query | — | library (`pg`) | `db.system.name`, `db.operation.name`, `gcp.client.service = cloudsql` | — |
| S4 | span | GenAI call `{operation} {model}` | — | `withGenAiSpan` (`packages/cloud`, `packages/studio`) | `gen_ai.provider.name`, `gen_ai.operation.name`, `gen_ai.request.model`, `everlast.feature`, `code.*` | — |
| S5 | span | ADK `invoke_agent …`, `execute_tool …`, inference | — | library (ADK 2.5.0, content capture off) + code location stamped from telemetry context | as emitted by ADK, allowlisted | — |
| S6 | span | Job `job {kind}` | — | `apps/worker` jobs | `everlast.job.kind` | — |
| M1 | metric | `traces.span.metrics.calls` | Counter `{call}` | collector `spanmetrics` | dimensions per R12 | `sum by ("http.route") (rate({"traces.span.metrics.calls", "span.kind"="SPAN_KIND_SERVER"}[5m]))` |
| M2 | metric | `traces.span.metrics.duration` | Histogram `s`, exemplars | collector `spanmetrics` | dimensions per R12 | `histogram_quantile(0.95, sum by (le, "gen_ai.request.model") (rate({"traces.span.metrics.duration_bucket", "gen_ai.provider.name"="gcp.vertex_ai"}[5m])))` |
| M3 | metric | `gen_ai.client.inference.operation.input_tokens`, `…output_tokens`, `gen_ai.client.embeddings.operation.input_tokens` (semconv-genai v0.1.0) | Histogram `{token}` | SDK (`GenAiTokenSpanProcessor`) | `gen_ai.provider.name`, `gen_ai.operation.name`, `gen_ai.request.model`, `everlast.feature` | `sum by ("gen_ai.request.model") (increase({"gen_ai.client.inference.operation.input_tokens_sum"}[1d]))` |
| M4 | metric | `everlast.genai.token.usage` | Counter `{token}` | SDK (`GenAiTokenSpanProcessor`) | `gen_ai.request.model`, `everlast.feature`, `everlast.token.kind` | `sum by ("everlast.notebook.id") (increase({"everlast.genai.token.usage"}[1d]))` |
| M5 | metric | `everlast.notebook.actions` | Counter `{action}` | SDK (`recordUsage`) | `everlast.notebook.id`, `user.id`, `everlast.action`, `everlast.outcome` | `sum by ("everlast.notebook.id", "everlast.action") (increase({"everlast.notebook.actions"}[1d]))` |
| L1 | log event | `everlast.usage` | — | `recordUsage` | see [log-entry.schema.json](log-entry.schema.json) | Log Analytics: `SELECT JSON_VALUE(json_payload, '$."everlast.notebook.id"') AS notebook, COUNT(*) FROM \`<project>.<location>.everlast-dev-logs._AllLogs\` WHERE JSON_VALUE(json_payload, '$.event_name') = 'everlast.usage' GROUP BY notebook` |
| L2 | log | application log lines | — | `writeLogEntry` (all services) | `severity`, `message`, trace fields when a span is active | Logs Explorer: `trace="projects/<project>/traces/<id>"` |

Library-emitted ADK metrics (`gen_ai.invoke_agent.duration`, `gen_ai.execute_tool.duration`, …) are declared as
accepted library signals so live-check passes; dashboards do not depend on them.

The PromQL above follows the Telemetry API naming (dots kept, no suffixes). With
`otel_metrics_backend = "managed_prometheus"`, the catalog template renders the exporter naming
(`traces_span_metrics_duration_seconds_bucket`, `everlast_notebook_actions_total`, …) — R2.

## Forbidden content (FR-030)

Never present on any signal: `url.full`, `url.path`, `url.query`, `db.query.text`, `db.query.parameter.*`,
`gen_ai.input.messages`, `gen_ai.output.messages`, `gen_ai.system_instructions`, `gen_ai.tool.call.arguments`,
`gen_ai.tool.call.result`, `exception.message`, `http.request.header.*`, `http.response.header.*`,
`user.email`, `user.name`, `user.full_name`, `enduser.*`, notebook/source titles, file or object names.
