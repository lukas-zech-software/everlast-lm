/**
 * Public API of `@everlast-lm/telemetry` (CC-09; [021-observability-telemetry] T021). Vendor-neutral: it depends on
 * `@opentelemetry/api` only and never loads the SDK, so shared packages can import it freely. The SDK bootstrap lives
 * behind `@everlast-lm/telemetry/sdk` (composition roots and tests) and `./register` (the `--import` preload).
 */
import { metrics, trace, type Meter, type Tracer } from "@opentelemetry/api";

export * from "./generated/names.ts";
export * from "./generated/enums.ts";
export { METRICS, type MetricDefinition } from "./generated/helpers.ts";
export {
  captureCodeLocation,
  currentTraceparent,
  getTelemetryContext,
  runWithTelemetryContext,
  type CodeLocation,
  type TelemetryContext,
  type TelemetryContextInput,
} from "./context.ts";

/** Instrumentation scope of the application's own spans and metrics. */
export const INSTRUMENTATION_SCOPE = "@everlast-lm/telemetry";

export function getTracer(): Tracer {
  return trace.getTracer(INSTRUMENTATION_SCOPE);
}

export function getMeter(): Meter {
  return metrics.getMeter(INSTRUMENTATION_SCOPE);
}
