import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  runWithGuestAiContext,
  type Embedder,
  type GuestAiUsage,
  type ObjectStorage,
} from "@everlast-lm/cloud";
import { recordUsage, runWithTelemetryContext } from "@everlast-lm/telemetry";
import {
  AppError,
  countCodePoints,
  isTurnProvenanceEligible,
  type EndpointResponse,
  type GuestAiReservation,
  type GuestQuotaGate,
  type SourceRevisionPair,
  type UnifiedDocumentChunk,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  clearNotebookChatThread,
  getSnapshotChunksByIds,
  readSnapshotGuides,
  getChatConfigurationRecord,
  listMessageFeedbackSummaries,
  type Database,
  findTurnByRequest,
  getOrCreateThread,
  listSnapshotChunks,
  listThreadMessages,
  loadVisibleChatMessages,
  projectVisibleChatMessages,
  publishTurn,
  retrieveScopedChunks,
  searchNotebookChatMessages,
  type Pool,
  type ScopeSnapshot,
  type StoredMessage,
} from "@everlast-lm/db";
import {
  UnverifiableDraftError,
  type GroundedDraft,
  type GroundedModel,
  type GroundedModelInput,
  type CodeExecutionOptions,
  type HistoryTurn,
  type ResponsePreferences,
  type SandboxRuntimePort,
  type TurnObserver,
} from "../cloud/tokens.ts";
import { ActiveGenerations } from "../common/active-generations.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import { ComputeRuntime, TurnModels } from "./chat.dependencies.ts";
import {
  CHUNK_MARKER_TOKENS,
  classifyQuery,
  fitGuideContext,
  planChatContext,
} from "./context-plan.ts";
import {
  executeAndPublish,
  tryBuildComputeManifest,
  type ComputeResult,
} from "./execution/compute-turn.ts";
import type { ExecutionStatus } from "./execution/controller.ts";
import { evidencePlan, MAX_COMPUTE_CHUNKS } from "./execution/manifest.ts";
import { ModelUnavailableError } from "./model.ts";
import {
  REFUSAL_TOO_LARGE_FOR_COMPLETE_DATA,
  REFUSAL_UNVERIFIED,
  stripBadges,
  verifyDraft,
  type VerificationResult,
} from "./verifier.ts";

/**
 * Grounded chat orchestration (FR-GC-01..03, FR-WM-04, C-02, D13, NFR-EVAL-02/04).
 * Enforces C-02 snapshot capture/verification, provenance-filtered history, buffered D13 verification,
 * single-thread generation_epoch fencing, and atomic turn publication.
 */

export const GENERATION_ERROR_MESSAGE =
  "An error occurred while generating the response. Please try again.";

const HISTORY_TURN_LIMIT = 10;
const CHAT_CAPACITY = { inputLimit: 100_000, outputReserve: 4096, instructionTokens: 500 };

export interface TurnRequest {
  ownerId: string;
  notebookId: string;
  message: string;
  activeSourceIds: string[];
  requestId: string;
  /** Browser locale for the effective output language (FR-UI-02). */
  acceptLanguage?: string | undefined;
}

/**
 * A turn whose scope snapshot and evidence the caller prepared (Note Assistant, FR-NM-04): the same model,
 * verifier, clear-chat fencing, observer and atomic publication as a chat turn, without retrieval or history.
 */
export interface PreparedTurn {
  ownerId: string;
  notebookId: string;
  requestId: string;
  /** The visible question stored in the chat thread. */
  question: string;
  snapshot: ScopeSnapshot;
  chunks: UnifiedDocumentChunk[];
  task?: string | undefined;
  preferences?: ResponsePreferences | undefined;
}

type Thread = Awaited<ReturnType<typeof getOrCreateThread>>;

export type TurnEvent =
  | { type: "status"; phase: "retrieving" | "generating" | "verifying" }
  /** FR-GC-08 FR-004: truthful progress once code is actually submitted; no numbers, code or output. */
  | ExecutionStatus
  | { type: "final"; messages: VisibleChatMessageDto[]; replayed: boolean };

function buildScopeHash(sources: readonly SourceRevisionPair[]): string {
  return createHash("sha256")
    .update(
      sources
        .map((s) => `${s.source_id}:${s.revision}`)
        .sort()
        .join(","),
    )
    .digest("hex");
}

/**
 * Eligible history (FR-GC-01, NFR-EVAL-04): a turn is included only if its complete provenance
 * is a subset of the current snapshot. Question and answer are kept or dropped together.
 */
export function selectEligibleHistory(
  messages: StoredMessage[],
  snapshot: SourceRevisionPair[],
  limit = HISTORY_TURN_LIMIT,
): HistoryTurn[] {
  const turns = new Map<string, { question?: StoredMessage; answer?: StoredMessage }>();
  for (const m of messages) {
    const entry = turns.get(m.turn_id) ?? {};
    if (m.role === "user") entry.question = m;
    else entry.answer = m;
    turns.set(m.turn_id, entry);
  }
  const eligible: HistoryTurn[] = [];
  for (const { question, answer } of turns.values()) {
    if (!question || !answer) continue;
    if (
      !isTurnProvenanceEligible(question.provenance, snapshot) ||
      !isTurnProvenanceEligible(answer.provenance, snapshot)
    ) {
      continue;
    }
    eligible.push({ question: question.content, answer: stripBadges(answer.content) });
  }
  return eligible.slice(-limit);
}

interface GeneratedTurn {
  modelInput: GroundedModelInput | null;
  draft: GroundedDraft | null;
  result: VerificationResult;
  /** The chunks actually supplied to the model: the only citation universe of this answer. */
  chunks: UnifiedDocumentChunk[];
}

type PublishedAnswer = Parameters<typeof publishTurn>[1]["answer"];

function toPublishedAnswer(result: VerificationResult): PublishedAnswer {
  if (result.kind === "answer") return result;
  if (result.kind === "clarification") {
    return { kind: "clarification", content: result.content, citations: [] };
  }
  // A compute draft that was never executed (prepared turns) is not publishable.
  return {
    kind: "refusal",
    content: result.kind === "refusal" ? result.content : REFUSAL_UNVERIFIED,
    citations: [],
  };
}

/**
 * `chat.turn` usage (FR-022, NFR-OBS-04; [021-observability-telemetry] T059): one event per turn this call published
 * (`answered`, or `refused` for a refusal) or that failed after admission (`failed`). A `requestId` replay, a rejected
 * request and a cancelled generation add nothing. Recorded after publication committed, before the final event leaves.
 */
async function* withTurnUsage(
  request: Pick<TurnRequest, "notebookId" | "ownerId">,
  events: AsyncGenerator<TurnEvent>,
): AsyncGenerator<TurnEvent> {
  const record = (outcome: "answered" | "refused" | "failed") => {
    recordUsage({
      action: "chat.turn",
      notebookId: request.notebookId,
      userId: request.ownerId,
      outcome,
    });
  };
  try {
    for await (const event of events) {
      if (event.type === "final" && !event.replayed) {
        const answer = [...event.messages].reverse().find((m) => m.role === "assistant");
        record(answer?.kind === "refusal" ? "refused" : "answered");
      }
      yield event;
    }
  } catch (err) {
    if (!(err instanceof AppError && err.code === "GenerationCancelled")) record("failed");
    throw err;
  }
}

@Injectable()
export class ChatService {
  private readonly embedder: Embedder;
  private readonly model: GroundedModel;
  private readonly observer: TurnObserver;
  private readonly sandbox: SandboxRuntimePort | null;
  private readonly codeExecution: CodeExecutionOptions;
  private readonly storage: ObjectStorage;

  private readonly pool: Pool;
  private readonly database: Database;
  private readonly guestQuota: GuestQuotaGate | undefined;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    private readonly languages: EffectiveLanguageService,
    private readonly generations: ActiveGenerations,
    models: TurnModels,
    compute: ComputeRuntime,
  ) {
    this.pool = connection.pool;
    this.database = connection.database;
    this.embedder = models.embedder;
    this.model = models.model;
    this.observer = models.observer;
    this.guestQuota = models.guestQuota;
    this.sandbox = compute.sandbox;
    this.codeExecution = compute.options;
    this.storage = compute.storage;
  }

  /** FR-GC-07, FR-UI-02: the caller's stored configuration and effective output language for one turn. */
  private async preferencesFor(request: TurnRequest): Promise<ResponsePreferences> {
    const [config, language] = await Promise.all([
      getChatConfigurationRecord(this.database, request.ownerId, request.notebookId),
      this.languages.resolve({
        userId: request.ownerId,
        notebookId: request.notebookId,
        jobLanguage: undefined,
        acceptLanguage: request.acceptLanguage,
      }),
    ]);
    return {
      style: config.style,
      ...(config.custom_instructions === null
        ? {}
        : { custom_instructions: config.custom_instructions }),
      response_length: config.response_length,
      output_language: language,
    };
  }

  async getHistory(
    ownerId: string,
    notebookId: string,
  ): Promise<EndpointResponse<"getChatHistory">> {
    const messages = await loadVisibleChatMessages(this.pool, ownerId, notebookId);
    const feedback = await listMessageFeedbackSummaries(
      this.database,
      ownerId,
      notebookId,
      messages.filter((m) => m.role === "assistant").map((m) => m.id),
    );
    return {
      messages: messages.map((m) =>
        m.role === "assistant" ? { ...m, feedback: feedback.get(m.id) ?? null } : m,
      ),
    };
  }

  async clearHistory(
    ownerId: string,
    notebookId: string,
  ): Promise<EndpointResponse<"clearChatHistory">> {
    const thread = await getOrCreateThread(this.pool, ownerId, notebookId);
    this.generations.abortThread(thread.id);
    return clearNotebookChatThread(this.pool, ownerId, notebookId);
  }

  async searchHistory(
    ownerId: string,
    notebookId: string,
    query: string,
  ): Promise<EndpointResponse<"searchChatHistory">> {
    const results = await searchNotebookChatMessages(this.pool, ownerId, notebookId, query);
    return { results };
  }

  /** Fail-fast pre-check before sibling services invoke `embedder.embed` prior to `runPreparedTurn` (FR-GA-05). */
  async assertGuestQuotaAvailable(userId: string, feature: string): Promise<void> {
    if (!this.guestQuota) return;
    const probe = await this.guestQuota.reserveAiCall({
      userId,
      feature,
      mode: "interactive",
    });
    if (probe && probe !== "exhausted") {
      await this.guestQuota.releaseAiCall(probe.reservationId).catch(() => undefined);
    }
  }

  private async invokeModel(
    input: GroundedModelInput,
    signal: AbortSignal,
    scope: { notebookId: string; ownerId: string },
    usageAcc?: GuestAiUsage,
  ): Promise<GroundedDraft | null> {
    try {
      // FR-014/FR-015: attribute the model's spans and tokens; a trusted task is a Note Assistant action (FR-NM-04).
      const ran = await runWithGuestAiContext({ maxOutputTokens: input.maxOutputTokens }, () =>
        runWithTelemetryContext(
          {
            feature: input.task === undefined ? "chat" : "notes_assistant",
            notebookId: scope.notebookId,
            userId: scope.ownerId,
          },
          () => this.model.generate(input),
        ),
      );
      if (usageAcc) {
        usageAcc.inputTokens += ran.usage.inputTokens;
        usageAcc.outputTokens += ran.usage.outputTokens;
      }
      return ran.result;
    } catch (err) {
      if (signal.aborted) {
        throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
      }
      if (err instanceof UnverifiableDraftError) {
        return null;
      }
      if (err instanceof ModelUnavailableError) {
        throw new AppError("RetryableFailure", 503, GENERATION_ERROR_MESSAGE, { cause: err });
      }
      throw err;
    }
  }

  /** Query embedding (C-02 retrieval); a rate limit or outage of the embedder is a retryable dependency failure. */
  private async embedQuery(
    message: string,
    signal: AbortSignal,
    usageAcc?: GuestAiUsage,
  ): Promise<number[] | undefined> {
    try {
      const ran = await runWithGuestAiContext({}, () =>
        this.embedder.embed([message], "RETRIEVAL_QUERY", { signal }),
      );
      if (usageAcc) {
        usageAcc.inputTokens += ran.usage.inputTokens;
        usageAcc.outputTokens += ran.usage.outputTokens;
      }
      return ran.result[0];
    } catch (err) {
      if (signal.aborted) {
        throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
      }
      throw new AppError("RetryableFailure", 503, GENERATION_ERROR_MESSAGE, { cause: err });
    }
  }

  private verify(draft: GroundedDraft | null, chunks: UnifiedDocumentChunk[]): VerificationResult {
    return draft
      ? verifyDraft(draft, chunks)
      : { kind: "refusal", content: REFUSAL_UNVERIFIED, reason: "unverifiable" };
  }

  private async *generateVerifiedTurn(params: {
    request: TurnRequest;
    snapshot: ScopeSnapshot;
    chunks: UnifiedDocumentChunk[];
    history: HistoryTurn[];
    signal: AbortSignal;
    computable: boolean;
    task?: string | undefined;
    preferences?: ResponsePreferences | undefined;
    maxOutputTokens?: number | undefined;
    usageAcc?: GuestAiUsage | undefined;
  }): AsyncGenerator<TurnEvent, GeneratedTurn> {
    const language = params.preferences?.output_language;
    const guideCandidates =
      params.computable && language && classifyQuery(params.request.message) === "broad"
        ? await readSnapshotGuides(this.pool, this.database, params.snapshot, language)
        : [];
    // Give each guide an original citable chunk without loading its entire source.
    const guideEvidence = await getSnapshotChunksByIds(
      this.pool,
      params.snapshot,
      guideCandidates.flatMap((guide) => guide.supporting_chunk_ids.slice(0, 1)),
    );
    const historyTokens = Math.min(1000, 100 * params.history.length);
    const { chunks, guides, guideTokens } = fitGuideContext(
      params.chunks,
      guideCandidates,
      guideEvidence,
      CHAT_CAPACITY.inputLimit -
        CHAT_CAPACITY.outputReserve -
        CHAT_CAPACITY.instructionTokens -
        historyTokens,
    );
    if (chunks.length === 0) {
      return {
        modelInput: null,
        draft: null,
        result: verifyDraft({ status: "not_in_sources", sentences: [] }, []),
        chunks,
      };
    }

    yield { type: "status", phase: "generating" };
    planChatContext({
      requestId: params.request.requestId,
      scopeManifestHash: buildScopeHash(params.snapshot.sources),
      question: params.request.message,
      model: this.model.id,
      modelVersion: "1",
      ...CHAT_CAPACITY,
      historyTokens,
      guideTokens,
      requiredGuideIds: guides.map((guide) => guide.source_id),
      chunkMarkerTokens: CHUNK_MARKER_TOKENS * chunks.length,
      evidenceTokens: chunks.reduce((acc, c) => acc + c.token_count, 0),
      detailChunkIds: chunks.map((c) => c.chunk_id),
    });

    const modelInput: GroundedModelInput = {
      question: params.request.message,
      chunks,
      history: params.history,
      signal: params.signal,
      ...(guides.length > 0 ? { guides } : {}),
      ...(params.task === undefined ? {} : { task: params.task }),
      ...(params.preferences === undefined ? {} : { preferences: params.preferences }),
      ...(params.maxOutputTokens === undefined ? {} : { maxOutputTokens: params.maxOutputTokens }),
    };
    const draft = await this.invokeModel(
      modelInput,
      params.signal,
      params.request,
      params.usageAcc,
    );
    yield { type: "status", phase: "verifying" };
    const result = this.verify(draft, chunks);
    const generated = { modelInput, draft, result, chunks };
    if (result.kind !== "compute" || !params.computable) return generated;
    return yield* this.expandComputeEvidence(
      params.snapshot,
      generated,
      params.signal,
      params.usageAcc,
    );
  }

  /** FR-GC-08: never pretend a computation; whole-table calculations need the complete scoped snapshot. */
  private async *expandComputeEvidence(
    snapshot: ScopeSnapshot,
    generated: GeneratedTurn & { modelInput: GroundedModelInput },
    signal: AbortSignal,
    usageAcc?: GuestAiUsage,
  ): AsyncGenerator<TurnEvent, GeneratedTurn> {
    if (!this.sandbox) {
      throw new AppError(
        "RetryableFailure",
        503,
        "Code execution is not available right now. Please try again later.",
      );
    }
    const complete = await listSnapshotChunks(this.pool, snapshot, MAX_COMPUTE_CHUNKS + 1);
    const supplied = new Set(generated.chunks.map((c) => c.chunk_id));
    const plan = evidencePlan({
      retrieved: complete.filter((c) => supplied.has(c.chunk_id)).length,
      snapshotTotal: complete.length,
    });
    if (plan.kind === "insufficient") {
      return {
        ...generated,
        result: {
          kind: "refusal",
          content: REFUSAL_TOO_LARGE_FOR_COMPLETE_DATA,
          reason: "insufficient_evidence",
        },
      };
    }
    if (plan.kind === "complete") return generated;
    yield { type: "status", phase: "generating" };
    const modelInput: GroundedModelInput = { ...generated.modelInput, chunks: complete };
    const draft = await this.invokeModel(
      modelInput,
      signal,
      {
        notebookId: snapshot.notebook_id,
        ownerId: snapshot.owner_id,
      },
      usageAcc,
    );
    yield { type: "status", phase: "verifying" };
    return { modelInput, draft, result: this.verify(draft, complete), chunks: complete };
  }
  async *runTurn(request: TurnRequest, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
    if (signal?.aborted) {
      throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
    }

    const guestLimits = await this.guestQuota?.getLimitsForUser(request.ownerId);
    if (guestLimits && countCodePoints(request.message.trim()) > guestLimits.maxPromptChars) {
      throw new AppError(
        "GuestPromptTooLong",
        422,
        `Prompt exceeds the demo limit of ${guestLimits.maxPromptChars} characters.`,
        { details: { max_prompt_chars: guestLimits.maxPromptChars } },
      );
    }

    const snapshot = await captureScopeSnapshot(
      this.pool,
      request.ownerId,
      request.notebookId,
      request.activeSourceIds,
    );
    const thread = await getOrCreateThread(this.pool, request.ownerId, request.notebookId);
    const replay = await findTurnByRequest(this.pool, thread.id, request.requestId);
    if (replay.length > 0) {
      yield {
        type: "final",
        messages: await projectVisibleChatMessages(this.pool, request.notebookId, replay),
        replayed: true,
      };
      return;
    }

    let reservation: GuestAiReservation | null = null;
    if (this.guestQuota) {
      const reserved = await this.guestQuota.reserveAiCall({
        userId: request.ownerId,
        feature: "chat",
        mode: "interactive",
      });
      if (reserved && reserved !== "exhausted") reservation = reserved;
    }

    const usageAcc: GuestAiUsage = { inputTokens: 0, outputTokens: 0 };
    let settled = false;
    const { controller, cleanup } = this.generations.register(
      request.notebookId,
      thread.id,
      signal,
    );
    try {
      yield* withTurnUsage(
        request,
        this.answerTurn(request, snapshot, thread, controller.signal, {
          maxOutputTokens: reservation?.maxOutputTokens,
          usageAcc,
        }),
      );
      if (reservation && this.guestQuota) {
        await this.guestQuota.settleAiCall({
          reservationId: reservation.reservationId,
          inputTokens: usageAcc.inputTokens,
          outputTokens: usageAcc.outputTokens,
        });
        settled = true;
      }
    } catch (err) {
      if (reservation && !settled && this.guestQuota) {
        await this.guestQuota.releaseAiCall(reservation.reservationId).catch(() => undefined);
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  private async *answerTurn(
    request: TurnRequest,
    snapshot: ScopeSnapshot,
    thread: Thread,
    signal: AbortSignal,
    guestOptions?: { maxOutputTokens?: number | undefined; usageAcc?: GuestAiUsage | undefined },
  ): AsyncGenerator<TurnEvent> {
    const maxOutputTokens = guestOptions?.maxOutputTokens;
    const usageAcc = guestOptions?.usageAcc;
    yield { type: "status", phase: "retrieving" };
    const queryEmbedding = await runWithTelemetryContext(
      { feature: "chat", notebookId: snapshot.notebook_id, userId: snapshot.owner_id },
      () => this.embedQuery(request.message, signal, usageAcc),
    );
    const chunks = await retrieveScopedChunks(this.pool, snapshot, {
      queryText: request.message,
      queryEmbedding: queryEmbedding ?? [],
      ...(this.codeExecution.retrievalLimit ? { limit: this.codeExecution.retrievalLimit } : {}),
    });
    const history = selectEligibleHistory(
      await listThreadMessages(this.pool, thread.id),
      snapshot.sources,
    );

    yield* this.completeTurn({
      request,
      thread,
      snapshot,
      chunks,
      history,
      signal,
      computable: true,
      preferences: await this.preferencesFor(request),
      maxOutputTokens,
      usageAcc,
    });
  }

  /** FR-NM-04: runs a prepared turn; a `requestId` replay returns the published turn without a model call. */
  async *runPreparedTurn(turn: PreparedTurn, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
    if (signal?.aborted) {
      throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
    }
    const thread = await getOrCreateThread(this.pool, turn.ownerId, turn.notebookId);
    const replay = await findTurnByRequest(this.pool, thread.id, turn.requestId);
    if (replay.length > 0) {
      yield {
        type: "final",
        messages: await projectVisibleChatMessages(this.pool, turn.notebookId, replay),
        replayed: true,
      };
      return;
    }
    let reservation: GuestAiReservation | null = null;
    if (this.guestQuota) {
      const reserved = await this.guestQuota.reserveAiCall({
        userId: turn.ownerId,
        feature: "notes_assistant",
        mode: "interactive",
      });
      if (reserved && reserved !== "exhausted") reservation = reserved;
    }
    const usageAcc: GuestAiUsage = { inputTokens: 0, outputTokens: 0 };
    let settled = false;
    const { controller, cleanup } = this.generations.register(turn.notebookId, thread.id, signal);
    const request: TurnRequest = {
      ownerId: turn.ownerId,
      notebookId: turn.notebookId,
      message: turn.question,
      activeSourceIds: turn.snapshot.sources.map((p) => p.source_id),
      requestId: turn.requestId,
    };
    try {
      yield* withTurnUsage(
        request,
        this.completeTurn({
          request,
          thread,
          snapshot: turn.snapshot,
          chunks: turn.chunks,
          history: [],
          signal: controller.signal,
          computable: false,
          task: turn.task,
          preferences: turn.preferences,
          maxOutputTokens: reservation?.maxOutputTokens,
          usageAcc,
        }),
      );
      if (reservation && this.guestQuota) {
        await this.guestQuota.settleAiCall({
          reservationId: reservation.reservationId,
          inputTokens: usageAcc.inputTokens,
          outputTokens: usageAcc.outputTokens,
        });
        settled = true;
      }
    } catch (err) {
      if (reservation && !settled && this.guestQuota) {
        await this.guestQuota.releaseAiCall(reservation.reservationId).catch(() => undefined);
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  /** Model → verifier → observer → atomic publication (D13, C-02) shared by chat and prepared turns. */
  private async *completeTurn(params: {
    request: TurnRequest;
    thread: Thread;
    snapshot: ScopeSnapshot;
    chunks: UnifiedDocumentChunk[];
    history: HistoryTurn[];
    signal: AbortSignal;
    computable: boolean;
    task?: string | undefined;
    preferences?: ResponsePreferences | undefined;
    maxOutputTokens?: number | undefined;
    usageAcc?: GuestAiUsage | undefined;
  }): AsyncGenerator<TurnEvent> {
    const { request, snapshot } = params;
    const generated = yield* this.generateVerifiedTurn(params);

    this.observer({
      requestId: request.requestId,
      notebookId: request.notebookId,
      snapshot: snapshot.sources,
      retrieved: generated.chunks.map((c) => ({
        chunk_id: c.chunk_id,
        source_id: c.source_id,
        revision: c.revision,
        text: c.text,
      })),
      modelInput: generated.modelInput,
      draft: generated.draft,
      result: generated.result,
    });

    if (params.signal.aborted) {
      throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
    }

    let { result } = generated;
    if (result.kind === "compute" && params.computable && this.sandbox) {
      const built = tryBuildComputeManifest(snapshot, generated.chunks, result);
      if ("manifest" in built) {
        yield* this.compute(params, this.sandbox, result, built.manifest, generated.chunks);
        return;
      }
      result = built.refusal;
    }

    const stored = await publishTurn(this.pool, {
      thread: params.thread,
      snapshot,
      requestId: request.requestId,
      question: request.message,
      answer: toPublishedAnswer(result),
    });

    yield {
      type: "final",
      messages: await projectVisibleChatMessages(this.pool, request.notebookId, stored),
      replayed: false,
    };
  }

  private compute(
    params: {
      request: TurnRequest;
      thread: Thread;
      snapshot: ScopeSnapshot;
      signal: AbortSignal;
      maxOutputTokens?: number | undefined;
      usageAcc?: GuestAiUsage | undefined;
    },
    runtime: SandboxRuntimePort,
    compute: ComputeResult,
    manifest: Parameters<typeof executeAndPublish>[0]["manifest"],
    chunks: UnifiedDocumentChunk[],
  ): AsyncGenerator<TurnEvent> {
    const { deadlineMs, leaseMs } = this.codeExecution;
    return executeAndPublish({
      execution: {
        pool: this.pool,
        runtime,
        storage: this.storage,
        ...(deadlineMs ? { deadlineMs } : {}),
        ...(leaseMs ? { leaseMs } : {}),
      },
      model: this.model,
      thread: params.thread,
      snapshot: params.snapshot,
      requestId: params.request.requestId,
      question: params.request.message,
      compute,
      manifest,
      chunks,
      signal: params.signal,
      maxOutputTokens: params.maxOutputTokens,
      usageAcc: params.usageAcc,
    });
  }
}
