import { randomUUID } from "node:crypto";
import { Gemini, InMemoryRunner, LlmAgent, isFinalResponse } from "@google/adk";
import { resolveEnterpriseGeminiConfig, type EnterpriseGeminiConfig } from "@everlast-lm/cloud";
import type { SourceGuide, UnifiedDocumentChunk } from "@everlast-lm/contracts";
import { groundedDraftResponseSchema, GroundedDraftSchema, type GroundedDraft } from "./draft.ts";
import {
  buildCorrectionPayload,
  buildUserPayload,
  CODE_CORRECTION_INSTRUCTION,
  groundingInstruction,
  preferenceLines,
  type HistoryTurn,
  type ResponsePreferences,
} from "./prompt.ts";

/**
 * Grounded reasoning model boundary (FR-GC-01, FR-GC-02, NFR-SEC-01, D2).
 * Production: ADK for TypeScript `LlmAgent` on Gemini Flash via the D23 EU multi-region endpoint with
 * keyless ADC (enterprise endpoint, contractual no-training). Developer API keys are never used.
 */

export interface GroundedModelInput {
  /** Trusted private setup only; never copied from public request DTOs. */
  operationalProbe?: boolean | undefined;
  question: string;
  chunks: UnifiedDocumentChunk[];
  history: HistoryTurn[];
  signal?: AbortSignal | undefined;
  preferences?: ResponsePreferences | undefined;
  guides?: SourceGuide[] | undefined;
}

/** Input of the single permitted correction after a first-attempt Python exception (FR-GC-08 FR-006). */
export interface CodeCorrectionInput {
  question: string;
  intent: string;
  values: Array<{ label: string; value: string; unit: string | null; chunk_id: string }>;
  failedCode: string;
  stderr: string;
  signal?: AbortSignal | undefined;
}

export interface GroundedModel {
  readonly id: string;
  generate: (input: GroundedModelInput) => Promise<GroundedDraft>;
  /**
   * FR-GC-08: corrected program for the one automatic retry. It cannot change inputs, limits or the retry count —
   * the deterministic controller owns those. Absent → no correction retry is possible.
   */
  correctCode?: (input: CodeCorrectionInput) => Promise<string>;
}

const CODE_CORRECTION_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: { code: { type: "STRING" } },
  required: ["code"],
} as const;

/** The model returned output that does not match the structured draft schema (treated as unverifiable). */
export class UnverifiableDraftError extends Error {
  constructor(message = "Model output did not match the grounded draft schema") {
    super(message);
    this.name = "UnverifiableDraftError";
  }
}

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
  // @google/adk bundles its own @google/genai enum copy; runtime values are identical string literals.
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

class SingleAttemptGemini extends Gemini {
  constructor(config: AdkModelConfig) {
    super({
      model: config.model,
      vertexai: true,
      project: config.project,
      location: config.location,
    });
    this.httpOptions = config.httpOptions;
  }

  private readonly httpOptions: AdkModelConfig["httpOptions"];

  protected override getHttpOptions(): AdkHttpOptions {
    return { ...super.getHttpOptions(), ...this.httpOptions, retryOptions: { attempts: 1 } };
  }
}
export class AdkGroundedModel implements GroundedModel {
  readonly id: string;
  private readonly runner: InMemoryRunner;
  private readonly correctionRunner: InMemoryRunner;
  readonly llm: Gemini;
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
        if (
          Buffer.byteLength(
            JSON.stringify({ contents: request.contents, config: request.config }),
          ) > 100000
        )
          throw new ModelUnavailableError("Operational complete model byte budget exceeded");
        request.config = {
          ...request.config,
          maxOutputTokens: 512,
          httpOptions: { ...request.config?.httpOptions, retryOptions: { attempts: 1 } },
        };
        return undefined;
      },
      description: "Answers strictly from scoped source chunks with chunk-level citations.",
      model: this.llm,
      instruction: (context) => {
        const base = groundingInstruction({ codeExecution: config.codeExecution ?? false });
        // Only the trusted, request-local enum changes system-level form; source/custom text stays data.
        return context.state.get("response_length") === "shorter"
          ? `${base}\n${preferenceLines({ response_length: "shorter" }).join(" ")}`
          : base;
      },
      outputSchema: groundedDraftResponseSchema({ codeExecution: config.codeExecution ?? false }),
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
    const text = await this.run(
      this.correctionRunner,
      "everlast-code-correction",
      buildCorrectionPayload(input),
      input.signal,
    );
    try {
      const parsed = JSON.parse(text) as { code?: unknown };
      if (
        typeof parsed.code !== "string" ||
        parsed.code.length === 0 ||
        parsed.code.length > 20_000
      )
        throw new UnverifiableDraftError("Correction did not return code");
      return parsed.code;
    } catch (err) {
      throw err instanceof UnverifiableDraftError
        ? err
        : new UnverifiableDraftError("Correction output was not JSON");
    }
  }

  private async run(
    runner: InMemoryRunner,
    appName: string,
    payload: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ModelUnavailableError("Model request timed out")),
      this.timeoutMs,
    );
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    const userId = "chat";
    let sessionId: string | undefined;
    try {
      const session = await runner.sessionService.createSession({
        appName,
        userId,
        sessionId: randomUUID(),
      });
      sessionId = session.id;
      let text = "";
      for await (const event of runner.runAsync({
        userId,
        sessionId: session.id,
        newMessage: { role: "user", parts: [{ text: payload }] },
        abortSignal: controller.signal,
      })) {
        if (event.errorCode) throw new ModelUnavailableError(`Model error ${event.errorCode}`);
        if (isFinalResponse(event))
          text = (event.content?.parts ?? []).map((p) => p.text ?? "").join("");
      }
      return text;
    } catch (err) {
      if (signal?.aborted) throw signal.reason ?? err;
      throw err instanceof ModelUnavailableError
        ? err
        : new ModelUnavailableError((err as Error).message, { cause: err });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      // Grill F21: free the in-memory session on every outcome, not only on success.
      if (sessionId)
        await runner.sessionService
          .deleteSession({ appName, userId, sessionId })
          .catch(() => undefined);
    }
  }

  async generate(input: GroundedModelInput): Promise<GroundedDraft> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new ModelUnavailableError("Model request timed out")),
      this.timeoutMs,
    );
    const onAbort = () => controller.abort(input.signal?.reason);
    input.signal?.addEventListener("abort", onAbort, { once: true });
    const userId = "chat";
    let sessionId: string | undefined;
    try {
      const session = await this.runner.sessionService.createSession({
        appName: "everlast-chat",
        userId,
        sessionId: randomUUID(),
        state: {
          response_length: input.preferences?.response_length ?? "default",
          operational_probe: input.operationalProbe ?? false,
          operational_model_calls: 0,
        },
      });
      sessionId = session.id;
      let text = "";
      for await (const event of this.runner.runAsync({
        userId,
        sessionId: session.id,
        newMessage: {
          role: "user",
          parts: [
            {
              text: buildUserPayload(
                input.question,
                input.chunks,
                input.history,
                input.preferences,
                input.guides,
              ),
            },
          ],
        },
        abortSignal: controller.signal,
      })) {
        if (event.errorCode) throw new ModelUnavailableError(`Model error ${event.errorCode}`);
        if (isFinalResponse(event)) {
          text = (event.content?.parts ?? []).map((p) => p.text ?? "").join("");
        }
      }
      return GroundedDraftSchema.parse(JSON.parse(text));
    } catch (err) {
      if (input.signal?.aborted) throw input.signal.reason ?? err;
      if (err instanceof SyntaxError || (err as Error).name === "ZodError")
        throw new UnverifiableDraftError();
      throw err instanceof ModelUnavailableError
        ? err
        : new ModelUnavailableError((err as Error).message, { cause: err });
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onAbort);
      // Grill F21: free the in-memory session on every outcome, not only on success.
      if (sessionId)
        await this.runner.sessionService
          .deleteSession({ appName: "everlast-chat", userId, sessionId })
          .catch(() => undefined);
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
