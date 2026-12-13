import { randomUUID } from "node:crypto";
import { Gemini, InMemoryRunner, LlmAgent, isFinalResponse } from "@google/adk";
import { resolveEnterpriseGeminiConfig, type EnterpriseGeminiConfig } from "@everlast-lm/cloud";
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

class SingleAttemptGemini extends Gemini {
  private readonly httpOptions: AdkModelConfig["httpOptions"];

  constructor(config: AdkModelConfig) {
    super({
      model: config.model,
      vertexai: true,
      project: config.project,
      location: config.location,
    });
    this.httpOptions = config.httpOptions;
  }

  protected override getHttpOptions(): AdkHttpOptions {
    return { ...super.getHttpOptions(), ...this.httpOptions, retryOptions: { attempts: 1 } };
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
    this.timeoutMs = config.timeoutMs ?? 60_000;
    this.llm = new SingleAttemptGemini(config);
    const generationConfig: AdkGenerateContentConfig = {
      temperature: 0,
      candidateCount: 1,
      ...(config.thinkingConfig && { thinkingConfig: toAdkThinkingConfig(config.thinkingConfig) }),
    };
    const agent = new LlmAgent({
      name: "grounded_chat",
      beforeModelCallback: ({ context, request }) => {
        if (context.state.get("operational_probe") !== true) return undefined;
        const calls = Number(context.state.get("operational_model_calls") ?? 0);
        if (calls >= 1) throw new ModelUnavailableError("Operational model RPC budget exceeded");
        context.state.set("operational_model_calls", calls + 1);
        const bytes = Buffer.byteLength(
          JSON.stringify({ contents: request.contents, config: request.config }),
        );
        if (bytes > 100_000) {
          throw new ModelUnavailableError("Operational complete model byte budget exceeded");
        }
        request.config = {
          ...request.config,
          maxOutputTokens: 512,
          httpOptions: { ...request.config?.httpOptions, retryOptions: { attempts: 1 } },
        };
        return undefined;
      },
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

  async correctCode(input: CodeCorrectionInput): Promise<string> {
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
        throw new ModelUnavailableError(`Model error ${event.errorCode}`);
      }
      if (isFinalResponse(event)) {
        text = (event.content?.parts ?? []).map((p) => p.text ?? "").join("");
      }
    }
    return text;
  }

  async generate(input: GroundedModelInput): Promise<GroundedDraft> {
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
          operational_probe: input.operationalProbe ?? false,
          response_length: input.preferences?.response_length ?? "default",
          operational_model_calls: 0,
        },
      });
      sessionId = session.id;
      const payload = buildUserPayload(input.question, input.chunks, input.history, {
        task: input.task,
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
