// generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`.
// [021-observability-telemetry] T014 (FR-030, research R8): the only attributes the export filter keeps.

/** Attributes declared on a span group. */
export const SPAN_ATTRIBUTES: ReadonlySet<string> = new Set([
  "code.file.path",
  "code.function.name",
  "code.line.number",
  "db.operation.name",
  "db.system.name",
  "error.type",
  "everlast.feature",
  "everlast.gcp.operation",
  "everlast.job.attempt",
  "everlast.job.kind",
  "everlast.notebook.id",
  "gcp.client.service",
  "gen_ai.agent.name",
  "gen_ai.conversation.id",
  "gen_ai.operation.name",
  "gen_ai.provider.name",
  "gen_ai.request.model",
  "gen_ai.response.finish_reasons",
  "gen_ai.response.model",
  "gen_ai.tool.call.id",
  "gen_ai.tool.name",
  "gen_ai.tool.type",
  "gen_ai.usage.cache_read.input_tokens",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.reasoning.output_tokens",
  "http.request.method",
  "http.response.status_code",
  "http.route",
  "server.address",
  "server.port",
]);

/** Attributes declared on an event group (span events and the usage log line). */
export const EVENT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "everlast.action",
  "everlast.notebook.id",
  "everlast.outcome",
  "everlast.source.media_type",
  "everlast.studio.artifact_type",
  "exception.stacktrace",
  "exception.type",
  "user.id",
]);

/** Exported resource attributes. */
export const RESOURCE_ATTRIBUTES: ReadonlySet<string> = new Set([
  "deployment.environment.name",
  "everlast.telemetry.content_mode",
  "service.name",
  "service.version",
  "telemetry.sdk.language",
  "telemetry.sdk.name",
  "telemetry.sdk.version",
]);
