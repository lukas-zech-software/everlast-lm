import type { Context } from "@opentelemetry/api";
import type { ReadableSpan, Span, SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { getTelemetryContext } from "./context.ts";
import {
  ATTR_CODE_FILE_PATH,
  ATTR_CODE_FUNCTION_NAME,
  ATTR_CODE_LINE_NUMBER,
  ATTR_EVERLAST_FEATURE,
  ATTR_EVERLAST_NOTEBOOK_ID,
  ATTR_GEN_AI_OPERATION_NAME,
  ATTR_GEN_AI_PROVIDER_NAME,
} from "./generated/names.ts";

/**
 * GenAI span processing (FR-004, FR-005, FR-014, D23, research R6/R7; [021-observability-telemetry] T034).
 *
 * ADK and the shared Vertex clients create their spans deep inside library code, so the code location, feature and
 * notebook come from the telemetry context set by the calling service (`runWithTelemetryContext`).
 */

/** Gemini is only ever called through Vertex AI (D23: no developer API keys). */
const VERTEX_PROVIDER = "gcp.vertex_ai";
const GEMINI_DEVELOPER_PROVIDER = "gcp.gemini";

export class CodeLocationSpanProcessor implements SpanProcessor {
  onStart(span: Span): void {
    if (span.attributes[ATTR_GEN_AI_OPERATION_NAME] === undefined) return;
    // ADK guesses the developer API unless `GOOGLE_GENAI_USE_ENTERPRISE` is set; every Everlast call uses Vertex AI.
    if (span.attributes[ATTR_GEN_AI_PROVIDER_NAME] === GEMINI_DEVELOPER_PROVIDER) {
      span.setAttribute(ATTR_GEN_AI_PROVIDER_NAME, VERTEX_PROVIDER);
    }
    const context = getTelemetryContext();
    if (!context) return;
    span.setAttribute(ATTR_EVERLAST_FEATURE, context.feature);
    if (context.notebookId !== undefined) {
      span.setAttribute(ATTR_EVERLAST_NOTEBOOK_ID, context.notebookId);
    }
    const location = context.codeLocation;
    if (!location) return;
    span.setAttribute(ATTR_CODE_FILE_PATH, location.filePath);
    span.setAttribute(ATTR_CODE_LINE_NUMBER, location.lineNumber);
    if (location.functionName !== undefined) {
      span.setAttribute(ATTR_CODE_FUNCTION_NAME, location.functionName);
    }
  }

  onEnd(): void {
    // Nothing to do at span end.
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * Isolates a span processor (FR-031): an exception in any hook is swallowed, so a telemetry bug can never fail the
 * request that created the span. The SDK's own multi-processor calls every hook unguarded.
 */
export class GuardedSpanProcessor implements SpanProcessor {
  readonly #inner: SpanProcessor;

  constructor(inner: SpanProcessor) {
    this.#inner = inner;
  }

  onStart(span: Span, parentContext: Context): void {
    try {
      this.#inner.onStart(span, parentContext);
    } catch {
      // FR-031: ignore.
    }
  }

  onEnd(span: ReadableSpan): void {
    try {
      this.#inner.onEnd(span);
    } catch {
      // FR-031: ignore.
    }
  }

  async forceFlush(): Promise<void> {
    try {
      await this.#inner.forceFlush();
    } catch {
      // FR-031: ignore.
    }
  }

  async shutdown(): Promise<void> {
    try {
      await this.#inner.shutdown();
    } catch {
      // FR-031: ignore.
    }
  }
}
