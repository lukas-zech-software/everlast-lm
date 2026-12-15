/**
 * Public API of `@everlast-lm/telemetry` (CC-09; [021-observability-telemetry] T021). Vendor-neutral: it depends on
 * `@opentelemetry/api` only and never loads the SDK, so shared packages can import it freely. The SDK bootstrap lives
 * behind `@everlast-lm/telemetry/sdk` (composition roots and tests) and `./register` (the `--import` preload).
 */
import { metrics, trace, type Meter, type Tracer } from "@opentelemetry/api";
import { INSTRUMENTATION_SCOPE } from "./scope.ts";

export * from "./generated/names.ts";
export * from "./generated/enums.ts";
export { METRICS, type MetricDefinition } from "./generated/helpers.ts";
export {
  captureCodeLocation,
  currentTraceparent,
  getTelemetryContext,
  runWithFeature,
  runWithTelemetryContext,
  type CodeLocation,
  type TelemetryContext,
  type TelemetryContextInput,
} from "./context.ts";
// DEV-10 (D29): development content mode; remove with the deviation (SRS §5.4).
export {
  describeError,
  FULL_TELEMETRY_CONTENT,
  fullContentCause,
  maskCredentials,
  recordActiveSpanException,
  TELEMETRY_CONTENT_MODE,
  type ErrorDetail,
  type TelemetryContentMode,
} from "./content-mode.ts";
export {
  announceContentMode,
  setLogProject,
  setProcessTraceparent,
  writeLogEntry,
  type LogContext,
  type LogSeverity,
  type WriteLogOptions,
} from "./logger.ts";
export {
  contextFromTraceparent,
  setActiveNotebook,
  withJobSpan,
  type JobSpanInput,
} from "./jobs.ts";
export { INSTRUMENTATION_SCOPE } from "./scope.ts";
export { recordUsage, type UsageInput } from "./usage.ts";
export {
  geminiEmbeddingUsage,
  geminiUsage,
  withGenAiSpan,
  type GenAiOperation,
  type GenAiSpanInput,
  type GenAiUsage,
} from "./genai.ts";
export {
  classifyGoogleRequest,
  type GoogleClassification,
  type GoogleRequest,
} from "./gcp-services.ts";

export function getTracer(): Tracer {
  return trace.getTracer(INSTRUMENTATION_SCOPE);
}

export function getMeter(): Meter {
  return metrics.getMeter(INSTRUMENTATION_SCOPE);
}
