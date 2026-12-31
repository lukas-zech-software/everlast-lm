import { randomUUID } from "node:crypto";
import {
  Gemini,
  InMemoryRunner,
  LlmAgent,
  isFinalResponse,
  type LlmRequest,
  type LlmResponse,
} from "@google/adk";
import {
  capMaxOutputTokens,
  meterGuestCall,
  resolveEnterpriseGeminiConfig,
  toStandardJsonSchema,
  type EnterpriseGeminiConfig,
} from "@everlast-lm/cloud";
import {
  FULL_TELEMETRY_CONTENT,
  geminiUsage,
  getTelemetryContext,
  maskCredentials,
  runWithTelemetryContext,
  withGenAiSpan,
  writeLogEntry,
} from "@everlast-lm/telemetry";
import {
  UnverifiableDraftError,
  type CodeCorrectionInput,
  type GroundedModel,
  type GroundedModelInput,
  type ResponsePreferences,
} from "../cloud/tokens.ts";
import { groundedDraftResponseSchema, GroundedDraftSchema, type GroundedDraft } from "./draft.ts";
import {
  buildCorrectionPayload,
  buildUserPayload,
  CODE_CORRECTION_INSTRUCTION,
  groundingInstruction,
  lengthInstruction,
} from "./prompt.ts";

/**
 * Grounded reasoning model boundary (FR-GC-01, FR-GC-02, NFR-SEC-01, D23).
 * Production: ADK `LlmAgent` on Gemini Flash via the D23 EU multi-region endpoint with keyless ADC
 * (contractual no-training; developer API keys are never used).
 */

export class ModelUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModelUnavailableError";
  }
}

type AdkLlmAgentConfig = ConstructorParameters<typeof LlmAgent>[0];
type AdkGenerateContentConfig = NonNullable<AdkLlmAgentConfig["generateContentConfig"]>;
type AdkHttpOptions = NonNullable<AdkGenerateContentConfig["httpOptions"]>;
type AdkSchema = NonNullable<AdkLlmAgentConfig["outputSchema"]>;
type AdkThinkingLevel = NonNullable<
  NonNullable<AdkGenerateContentConfig["thinkingConfig"]>["thinkingLevel"]
>;

const SUPPORTED_THINKING_LEVELS: ReadonlySet<`${AdkThinkingLevel}`> = new Set([
  "THINKING_LEVEL_UNSPECIFIED",
  "MINIMAL",
  "LOW",
  "MEDIUM",
  "HIGH",
]);

function toAdkThinkingConfig(
  thinkingConfig: NonNullable<AdkModelConfig["thinkingConfig"]>,
): NonNullable<AdkGenerateContentConfig["thinkingConfig"]> {
  const level: `${AdkThinkingLevel}` = thinkingConfig.thinkingLevel;
  if (!SUPPORTED_THINKING_LEVELS.has(level)) {
    throw new Error(`Unsupported ADK thinking level: ${thinkingConfig.thinkingLevel}`);
  }
  return { thinkingLevel: level as unknown as AdkThinkingLevel };
}

export interface AdkModelConfig {
  project: string;
  location: string;
  model: string;
  httpOptions?: EnterpriseGeminiConfig<"flash">["clientOptions"]["httpOptions"];
  thinkingConfig?: EnterpriseGeminiConfig<"flash">["thinkingConfig"];
  timeoutMs?: number;
  /** FR-GC-08: offer compute/clarify only when a sandbox runtime is configured (default false). */
  codeExecution?: boolean;
}

const CODE_CORRECTION_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: { code: { type: "STRING" } },
  required: ["code"],
} as const;

/** Matches Studio's `gemini-3.8-flash` EU transport margin (`docs/gate-v4-live-evaluation.md`). */
export const DEFAULT_GROUNDED_MODEL_TIMEOUT_MS = 120_000;

const ERROR_BODY_LIMIT = FULL_TELEMETRY_CONTENT ? 16_384 : 2_000;

function logHttpFailure(model: string, response: Response, rawBody: string): void {
  const masked = maskCredentials(rawBody);
  const errorBody = typeof masked === "string" ? masked.slice(0, ERROR_BODY_LIMIT) : "";
  writeLogEntry("WARNING", "Vertex AI grounded chat HTTP error", {
    model,
    upstream_status: response.status,
    server_timing: response.headers.get("server-timing"),
    retry_after: response.headers.get("retry-after"),
    error_body: errorBody,
  });
}

class SingleAttemptGemini extends Gemini {
  private readonly httpOptions: AdkModelConfig["httpOptions"];
  private readonly timeoutMs: number;

  constructor(config: AdkModelConfig, timeoutMs: number) {
    super({
      model: config.model,
      vertexai: true,
      project: config.project,
      location: config.location,
    });
    this.httpOptions = config.httpOptions;
    this.timeoutMs = timeoutMs;
  }

  protected override getHttpOptions(): AdkHttpOptions {
    const baseOptions = { ...super.getHttpOptions(), ...this.httpOptions };
    const delegateFetch = baseOptions.fetch ?? globalThis.fetch;
    const model = this.model;
    const loggingFetch: typeof globalThis.fetch = async (input, init) => {
      const response = await delegateFetch(input, init);
      if (!response.ok) {
        const rawBody = await response
          .clone()
          .text()
          .catch(() => "");
        logHttpFailure(model, response, rawBody);
      }
      return response;
    };
    return {
      ...baseOptions,
      timeout: this.timeoutMs,
      fetch: loggingFetch,
      retryOptions: { attempts: 1 },
    };
  }

  override async *generateContentAsync(
    llmRequest: LlmRequest,
    stream = false,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<LlmResponse, void> {
    const capped = capMaxOutputTokens(llmRequest.config?.maxOutputTokens);
    const baseConfig = llmRequest.config ?? {};
    const { responseSchema, ...restConfig } = baseConfig;
    const useJsonSchema =
      responseSchema !== undefined && baseConfig.responseJsonSchema === undefined;
    const effectiveRequest: LlmRequest = {
      ...llmRequest,
      config: {
        ...(useJsonSchema ? restConfig : baseConfig),
        ...(useJsonSchema ? { responseJsonSchema: toStandardJsonSchema(responseSchema) } : {}),
        ...(capped === undefined ? {} : { maxOutputTokens: capped }),
      },
    };
    // Answers are buffered anyway (D13), so the whole call can be metered at once (FR-GA-05).
    const responses = super.generateContentAsync(effectiveRequest, stream, abortSignal);
    yield* await meterGuestCall(
      {
        request: { contents: effectiveRequest.contents, config: effectiveRequest.config },
        maxOutputTokens: capped,
        countInput: () => this.countInput(effectiveRequest),
        usage: (all) => geminiUsage([...all].reverse().find((r) => r.usageMetadata) ?? {}),
      },
      async () => {
        const all: LlmResponse[] = [];
        for await (const response of responses) all.push(response);
        return all;
      },
    );
  }

  /** Google counts instructions and contents; the answer schema is added in bytes. */
  private async countInput({ contents, config }: LlmRequest): Promise<number> {
    const { totalTokens } = await withGenAiSpan(
      { operation: "count_tokens", model: this.model },
      () =>
        this.apiClient.models.countTokens({
          model: this.model,
          contents,
          config: config?.systemInstruction ? { systemInstruction: config.systemInstruction } : {},
        }),
    );
    if (totalTokens === undefined) throw new Error("Qualified token count unavailable");
    return (
      totalTokens +
      Buffer.byteLength(JSON.stringify(config?.responseJsonSchema ?? config?.responseSchema ?? {}))
    );
  }
}

function mapAdkError(err: unknown, callerSignal?: AbortSignal): never {
  if (callerSignal?.aborted) {
    throw callerSignal.reason ?? err;
  }
  if (err instanceof SyntaxError || (err as Error).name === "ZodError") {
    throw new UnverifiableDraftError();
  }
  if (err instanceof ModelUnavailableError) {
    throw err;
  }
  const message = err instanceof Error ? err.message : String(err);
  throw new ModelUnavailableError(message, { cause: err });
}

export class AdkGroundedModel implements GroundedModel {
  readonly id: string;
  readonly llm: Gemini;
  private readonly runner: InMemoryRunner;
  private readonly correctionRunner: InMemoryRunner;
  private readonly timeoutMs: number;

  constructor(config: AdkModelConfig) {
    this.id = `vertex:${config.location}:${config.model}`;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_GROUNDED_MODEL_TIMEOUT_MS;
    this.llm = new SingleAttemptGemini(config, this.timeoutMs);
    const generationConfig: AdkGenerateContentConfig = {
      temperature: 0,
      candidateCount: 1,
      ...(config.thinkingConfig && { thinkingConfig: toAdkThinkingConfig(config.thinkingConfig) }),
    };
    const agent = new LlmAgent({
      name: "grounded_chat",
      description: "Answers strictly from scoped source chunks with chunk-level citations.",
      model: this.llm,
      // FR-GC-07, NFR-SEC-02: only the validated, request-local length enum changes system-level form.
      instruction: (context) => {
        const length = lengthInstruction(
          context.state.get<ResponsePreferences["response_length"]>("response_length"),
        );
        const base = groundingInstruction({ codeExecution: config.codeExecution ?? false });
        return length ? `${base}\n${length}` : base;
      },
      outputSchema: groundedDraftResponseSchema({
        codeExecution: config.codeExecution ?? false,
      }) as AdkSchema,
      includeContents: "none",
      disallowTransferToParent: true,
      disallowTransferToPeers: true,
      generateContentConfig: { ...generationConfig },
    });
    this.runner = new InMemoryRunner({ agent, appName: "everlast-chat" });
    // FR-GC-08: separate single-purpose agent for the one code correction; no tools, no transfer, no state.
    const corrector = new LlmAgent({
      name: "code_correction",
      description: "Fixes a failed sandbox program without changing its inputs or task.",
      model: this.llm,
      instruction: CODE_CORRECTION_INSTRUCTION,
      outputSchema: CODE_CORRECTION_RESPONSE_SCHEMA as unknown as AdkSchema,
      includeContents: "none",
      disallowTransferToParent: true,
      disallowTransferToPeers: true,
      generateContentConfig: { ...generationConfig },
    });
    this.correctionRunner = new InMemoryRunner({
      agent: corrector,
      appName: "everlast-code-correction",
    });
  }

  /**
   * The one bounded code correction (FR-GC-08). ADK's agent and inference spans carry this call site and the
   * `code_execution` feature (FR-004, FR-014); notebook and user come from the caller's telemetry context.
   */
  correctCode(input: CodeCorrectionInput): Promise<string> {
    return runWithTelemetryContext({ feature: "code_execution" }, () => this.runCorrection(input));
  }

  private async runCorrection(input: CodeCorrectionInput): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ModelUnavailableError("Model request timed out")),
      this.timeoutMs,
    );
    const onAbort = () => controller.abort(input.signal?.reason);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    let sessionId: string | undefined;
    try {
      const session = await this.correctionRunner.sessionService.createSession({
        appName: "everlast-code-correction",
        userId: "chat",
        sessionId: randomUUID(),
      });
      sessionId = session.id;
      const text = await this.collectText(
        this.correctionRunner,
        sessionId,
        buildCorrectionPayload(input),
        controller.signal,
      );
      let parsed: { code?: unknown };
      try {
        parsed = JSON.parse(text) as { code?: unknown };
      } catch {
        throw new UnverifiableDraftError("Correction output was not JSON");
      }
      if (
        typeof parsed.code !== "string" ||
        parsed.code.length === 0 ||
        parsed.code.length > 20_000
      ) {
        throw new UnverifiableDraftError("Correction did not return code");
      }
      return parsed.code;
    } catch (err) {
      if (err instanceof UnverifiableDraftError) throw err;
      return mapAdkError(err, input.signal);
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onAbort);
      if (sessionId) {
        await this.correctionRunner.sessionService
          .deleteSession({ appName: "everlast-code-correction", userId: "chat", sessionId })
          .catch(() => undefined);
      }
    }
  }

  private async collectText(
    runner: InMemoryRunner,
    sessionId: string,
    payload: string,
    abortSignal: AbortSignal,
  ): Promise<string> {
    let text = "";
    for await (const event of runner.runAsync({
      userId: "chat",
      sessionId,
      newMessage: { role: "user", parts: [{ text: payload }] },
      abortSignal,
    })) {
      if (event.errorCode) {
        if (event.errorCode === "INVOCATION_ABORTED" && abortSignal.aborted) {
          throw abortSignal.reason ?? new ModelUnavailableError(`Model error ${event.errorCode}`);
        }
        throw new ModelUnavailableError(`Model error ${event.errorCode}`);
      }
      if (isFinalResponse(event)) {
        text = (event.content?.parts ?? []).map((p) => p.text ?? "").join("");
      }
    }
    return text;
  }

  /** One grounded draft (FR-GC-01); spans carry this call site and the caller's feature, `chat` by default (FR-004). */
  generate(input: GroundedModelInput): Promise<GroundedDraft> {
    return runWithTelemetryContext({ feature: getTelemetryContext()?.feature ?? "chat" }, () =>
      this.runGeneration(input),
    );
  }

  private async runGeneration(input: GroundedModelInput): Promise<GroundedDraft> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ModelUnavailableError("Model request timed out")),
      this.timeoutMs,
    );
    const onAbort = () => controller.abort(input.signal?.reason);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    let sessionId: string | undefined;
    try {
      const session = await this.runner.sessionService.createSession({
        appName: "everlast-chat",
        userId: "chat",
        sessionId: randomUUID(),
        state: {
          response_length: input.preferences?.response_length ?? "default",
        },
      });
      sessionId = session.id;
      const payload = buildUserPayload(input.question, input.chunks, input.history, {
        task: input.task,
        guides: input.guides,
        preferences: input.preferences,
      });
      const text = await this.collectText(this.runner, sessionId, payload, controller.signal);
      return GroundedDraftSchema.parse(JSON.parse(text));
    } catch (err) {
      return mapAdkError(err, input.signal);
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onAbort);
      if (sessionId) {
        await this.runner.sessionService
          .deleteSession({ appName: "everlast-chat", userId: "chat", sessionId })
          .catch(() => undefined);
      }
    }
  }
}

export function createGroundedModelFromEnv(env: NodeJS.ProcessEnv = process.env): GroundedModel {
  const { clientOptions, model, thinkingConfig } = resolveEnterpriseGeminiConfig("flash", env);
  return new AdkGroundedModel({
    ...clientOptions,
    model,
    thinkingConfig,
    codeExecution: env.CODE_EXECUTION_ENABLED === "true",
  });
}
