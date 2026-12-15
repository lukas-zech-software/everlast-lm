import {
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Counter,
  type Histogram,
  type MeterProvider,
} from "@opentelemetry/api";
import type { ReadableSpan, Span, SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { capJson, FULL_TELEMETRY_CONTENT, recordFullException } from "./content-mode.ts";
import { getTelemetryContext } from "./context.ts";
import { METRICS, type MetricDefinition } from "./generated/helpers.ts";
import type { EverlastTokenKind } from "./generated/enums.ts";
import { INSTRUMENTATION_SCOPE } from "./scope.ts";
import {
  ATTR_CODE_FILE_PATH,
  ATTR_CODE_FUNCTION_NAME,
  ATTR_CODE_LINE_NUMBER,
  ATTR_EVERLAST_FEATURE,
  ATTR_EVERLAST_NOTEBOOK_ID,
  ATTR_EVERLAST_TOKEN_KIND,
  ATTR_GEN_AI_INPUT_MESSAGES,
  ATTR_GEN_AI_OPERATION_NAME,
  ATTR_GEN_AI_OUTPUT_MESSAGES,
  ATTR_GEN_AI_PROVIDER_NAME,
  ATTR_GEN_AI_REQUEST_MODEL,
  ATTR_GEN_AI_RESPONSE_FINISH_REASONS,
  ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS,
  ATTR_GEN_AI_USAGE_INPUT_TOKENS,
  ATTR_GEN_AI_USAGE_OUTPUT_TOKENS,
  ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS,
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

// ---- Direct GenAI calls and token metrics (FR-014–FR-017, research R7; T045) ------------------------------------

export type GenAiOperation = "generate_content" | "count_tokens" | "embed_content";

export interface GenAiSpanInput {
  readonly operation: GenAiOperation;
  readonly model: string;
  /** DEV-10 R3: the request, recorded as `gen_ai.input.messages` in the development content mode only (D29). */
  readonly input?: unknown;
}

/** DEV-10 R3: response candidates (or text) as `gen_ai.output.messages`; embeddings have none. */
function outputMessages(response: unknown): string | undefined {
  const r = response as { candidates?: unknown; text?: unknown } | null;
  if (r && Array.isArray(r.candidates)) {
    return capJson(
      r.candidates.map((candidate) => {
        const c = candidate as {
          content?: { role?: unknown; parts?: unknown };
          finishReason?: unknown;
        };
        return { role: c.content?.role, parts: c.content?.parts, finish_reason: c.finishReason };
      }),
    );
  }
  if (r && typeof r.text === "string")
    return capJson([{ role: "model", parts: [{ text: r.text }] }]);
  return undefined;
}

/** Token counts and finish reasons of one response, in GenAI semconv terms. */
export interface GenAiUsage {
  readonly inputTokens?: number | undefined;
  readonly outputTokens?: number | undefined;
  readonly cacheReadInputTokens?: number | undefined;
  readonly reasoningOutputTokens?: number | undefined;
  readonly finishReasons?: readonly string[] | undefined;
}

const USAGE_ATTRIBUTES = {
  inputTokens: ATTR_GEN_AI_USAGE_INPUT_TOKENS,
  outputTokens: ATTR_GEN_AI_USAGE_OUTPUT_TOKENS,
  cacheReadInputTokens: ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS,
  reasoningOutputTokens: ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS,
} as const;

const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;

const sum = (a: number | undefined, b: number | undefined): number | undefined =>
  a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0);

interface GeminiResponseShape {
  usageMetadata?: {
    promptTokenCount?: unknown;
    toolUsePromptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    thoughtsTokenCount?: unknown;
    cachedContentTokenCount?: unknown;
  };
  candidates?: ReadonlyArray<{ finishReason?: unknown }>;
}

/**
 * Usage of a `generateContent` response. Matches ADK 2.5 (`TokenUsage`): input counts prompt plus tool-use prompt
 * tokens (cached ones included), output counts candidate plus reasoning tokens; finish reasons are lowercased.
 */
export function geminiUsage(response: unknown): GenAiUsage | undefined {
  if (typeof response !== "object" || response === null) return undefined;
  const { usageMetadata: usage, candidates } = response as GeminiResponseShape;
  const finishReasons = (candidates ?? [])
    .map((candidate) => candidate.finishReason)
    .filter((reason): reason is string => typeof reason === "string")
    .map((reason) => reason.toLowerCase());
  return {
    inputTokens: sum(count(usage?.promptTokenCount), count(usage?.toolUsePromptTokenCount)),
    outputTokens: sum(count(usage?.candidatesTokenCount), count(usage?.thoughtsTokenCount)),
    cacheReadInputTokens: count(usage?.cachedContentTokenCount),
    reasoningOutputTokens: count(usage?.thoughtsTokenCount),
    ...(finishReasons.length > 0 ? { finishReasons } : {}),
  };
}

/** Usage of an `embedContent` response: Vertex AI reports tokens per embedding in `statistics.tokenCount`. */
export function geminiEmbeddingUsage(response: unknown): GenAiUsage | undefined {
  if (typeof response !== "object" || response === null) return undefined;
  const embeddings = (
    response as { embeddings?: ReadonlyArray<{ statistics?: { tokenCount?: unknown } }> }
  ).embeddings;
  let total: number | undefined;
  for (const embedding of embeddings ?? [])
    total = sum(total, count(embedding.statistics?.tokenCount));
  return { inputTokens: total };
}

/** `error.type` for a failed call: the HTTP status when the SDK error has one, else the error class (FR-017). */
function genAiErrorType(error: unknown): string {
  const status = (error as { status?: unknown; code?: unknown } | null)?.status;
  if (typeof status === "number" && Number.isInteger(status)) return String(status);
  return error instanceof Error ? error.name : "_OTHER";
}

function usageAttributes(usage: GenAiUsage | undefined): Attributes {
  if (!usage) return {};
  const attributes: Attributes = {};
  for (const [key, name] of Object.entries(USAGE_ATTRIBUTES)) {
    const value = count(usage[key as keyof typeof USAGE_ATTRIBUTES]);
    if (value !== undefined) attributes[name] = value;
  }
  if (usage.finishReasons && usage.finishReasons.length > 0) {
    attributes[ATTR_GEN_AI_RESPONSE_FINISH_REASONS] = [...usage.finishReasons];
  }
  return attributes;
}

/**
 * Runs one direct `@google/genai` call in a CLIENT span `{operation} {model}` (FR-014). The span carries provider,
 * operation and model; feature, notebook and code location come from the telemetry context
 * (`CodeLocationSpanProcessor`); token usage and finish reasons come from the response; `GenAiTokenSpanProcessor`
 * turns them into metrics at span end. Errors set status ERROR and `error.type` and are rethrown unchanged; no
 * prompt, response or error text is recorded (NFR-SEC-01).
 */
export function withGenAiSpan<T>(
  input: GenAiSpanInput,
  fn: () => Promise<T>,
  extractUsage?: (response: T) => GenAiUsage | undefined,
): Promise<T> {
  const tracer = trace.getTracer(INSTRUMENTATION_SCOPE);
  return tracer.startActiveSpan(
    `${input.operation} ${input.model}`,
    {
      kind: SpanKind.CLIENT,
      attributes: {
        [ATTR_GEN_AI_OPERATION_NAME]: input.operation,
        [ATTR_GEN_AI_PROVIDER_NAME]: VERTEX_PROVIDER,
        [ATTR_GEN_AI_REQUEST_MODEL]: input.model,
      },
    },
    async (span) => {
      // DEV-10 R3: request content in the development content mode (D29); remove with the deviation.
      const request =
        FULL_TELEMETRY_CONTENT && input.input !== undefined ? capJson(input.input) : undefined;
      if (request !== undefined) span.setAttribute(ATTR_GEN_AI_INPUT_MESSAGES, request);
      try {
        const response = await fn();
        try {
          span.setAttributes(usageAttributes(extractUsage?.(response)));
          // DEV-10 R3: response content in the development content mode (D29).
          const output = FULL_TELEMETRY_CONTENT ? outputMessages(response) : undefined;
          if (output !== undefined) span.setAttribute(ATTR_GEN_AI_OUTPUT_MESSAGES, output);
        } catch {
          // FR-031: a malformed response never fails the call.
        }
        return response;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute("error.type", genAiErrorType(error));
        // DEV-10 R3: exception event and status message in the development content mode (D29).
        recordFullException(span, error);
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

const ERROR_STATUS: number = SpanStatusCode.ERROR;

/** Copies the named span attributes that are set onto `into`. */
function pickAttributes(
  span: ReadableSpan,
  into: Attributes,
  names: readonly string[],
): Attributes {
  for (const name of names) {
    const value = span.attributes[name];
    if (value !== undefined) into[name] = value;
  }
  return into;
}

const INFERENCE_OPERATIONS = new Set(["generate_content", "chat", "text_completion"]);
const EMBEDDING_OPERATIONS = new Set(["embed_content", "embeddings"]);
/** GenAI semconv token-usage buckets. */
const TOKEN_BUCKETS = [
  1, 4, 16, 64, 256, 1024, 4096, 16384, 65536, 262144, 1048576, 4194304, 16777216, 67108864,
];

const TOKEN_KINDS: ReadonlyArray<[EverlastTokenKind, string]> = [
  ["input", USAGE_ATTRIBUTES.inputTokens],
  ["output", USAGE_ATTRIBUTES.outputTokens],
  ["cache_read_input", USAGE_ATTRIBUTES.cacheReadInputTokens],
  ["reasoning_output", USAGE_ATTRIBUTES.reasoningOutputTokens],
];

interface TokenInstruments {
  readonly inferenceInput: Histogram;
  readonly inferenceOutput: Histogram;
  readonly embeddingsInput: Histogram;
  readonly usage: Counter;
}

function createInstruments(provider: MeterProvider): TokenInstruments {
  const meter = provider.getMeter(INSTRUMENTATION_SCOPE);
  const histogram = (definition: MetricDefinition) =>
    meter.createHistogram(definition.name, {
      unit: definition.unit,
      description: definition.description,
      advice: { explicitBucketBoundaries: TOKEN_BUCKETS },
    });
  return {
    inferenceInput: histogram(METRICS.genAiClientInferenceOperationInputTokens),
    inferenceOutput: histogram(METRICS.genAiClientInferenceOperationOutputTokens),
    embeddingsInput: histogram(METRICS.genAiClientEmbeddingsOperationInputTokens),
    usage: meter.createCounter(METRICS.everlastGenaiTokenUsage.name, {
      unit: METRICS.everlastGenaiTokenUsage.unit,
      description: METRICS.everlastGenaiTokenUsage.description,
    }),
  };
}

/**
 * Records token metrics M3 (histograms) and M4 (`everlast.genai.token.usage`) once per inference or embeddings span,
 * at span end, from its `gen_ai.usage.*` attributes (FR-015, FR-016, research R7). Agent and workflow spans are never
 * counted, so ADK's inference spans and `withGenAiSpan` spans cannot double count. The user is taken from the
 * telemetry context at span start; it never becomes a span attribute.
 */
export class GenAiTokenSpanProcessor implements SpanProcessor {
  readonly #instruments: TokenInstruments;
  readonly #users = new WeakMap<object, string>();

  constructor(meterProvider: MeterProvider) {
    this.#instruments = createInstruments(meterProvider);
  }

  onStart(span: Span): void {
    const userId = getTelemetryContext()?.userId;
    if (userId !== undefined && span.attributes[ATTR_GEN_AI_OPERATION_NAME] !== undefined) {
      this.#users.set(span, userId);
    }
  }

  onEnd(span: ReadableSpan): void {
    const operation = span.attributes[ATTR_GEN_AI_OPERATION_NAME];
    if (typeof operation !== "string") return;
    const embeddings = EMBEDDING_OPERATIONS.has(operation);
    if (!embeddings && !INFERENCE_OPERATIONS.has(operation)) return;
    const status: number = span.status.code;
    if (status === ERROR_STATUS) return;

    const base = pickAttributes(span, { [ATTR_GEN_AI_OPERATION_NAME]: operation }, [
      ATTR_GEN_AI_PROVIDER_NAME,
      ATTR_GEN_AI_REQUEST_MODEL,
      ATTR_EVERLAST_FEATURE,
    ]);
    this.#recordHistograms(span, base, embeddings);

    const attribution = pickAttributes(span, { ...base }, [ATTR_EVERLAST_NOTEBOOK_ID]);
    const userId = this.#users.get(span);
    if (userId !== undefined) attribution["user.id"] = userId;
    for (const [kind, name] of embeddings ? TOKEN_KINDS.slice(0, 1) : TOKEN_KINDS) {
      const value = count(span.attributes[name]);
      if (value !== undefined) {
        this.#instruments.usage.add(value, { ...attribution, [ATTR_EVERLAST_TOKEN_KIND]: kind });
      }
    }
  }

  #recordHistograms(span: ReadableSpan, base: Attributes, embeddings: boolean): void {
    const input = count(span.attributes[USAGE_ATTRIBUTES.inputTokens]);
    if (embeddings) {
      if (input !== undefined) this.#instruments.embeddingsInput.record(input, base);
      return;
    }
    if (input !== undefined) this.#instruments.inferenceInput.record(input, base);
    const output = count(span.attributes[USAGE_ATTRIBUTES.outputTokens]);
    if (output !== undefined) this.#instruments.inferenceOutput.record(output, base);
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
