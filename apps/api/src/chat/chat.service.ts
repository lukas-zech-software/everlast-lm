import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Embedder } from "@everlast-lm/cloud";
import {
  AppError,
  isTurnProvenanceEligible,
  type EndpointResponse,
  type SourceRevisionPair,
  type UnifiedDocumentChunk,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  clearNotebookChatThread,
  createDatabase,
  getChatConfigurationRecord,
  listMessageFeedbackSummaries,
  type Database,
  findTurnByRequest,
  getOrCreateThread,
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
  EMBEDDER,
  GROUNDED_MODEL,
  TURN_OBSERVER,
  UnverifiableDraftError,
  type GroundedDraft,
  type GroundedModel,
  type GroundedModelInput,
  type HistoryTurn,
  type ResponsePreferences,
  type TurnObserver,
} from "../cloud/tokens.ts";
import { PG_POOL } from "../database/database.module.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import { planChatContext } from "./context-plan.ts";
import { ModelUnavailableError } from "./model.ts";
import {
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

@Injectable()
export class ChatService {
  private readonly active = new Map<string, Set<AbortController>>();

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(GROUNDED_MODEL) private readonly model: GroundedModel,
    @Inject(TURN_OBSERVER) private readonly observer: TurnObserver,
    private readonly languages: EffectiveLanguageService,
  ) {
    this.database = createDatabase(pool);
  }

  private readonly database: Database;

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

  abortThread(threadId: string): void {
    for (const controller of this.active.get(threadId) ?? []) {
      controller.abort(new AppError("GenerationCancelled", 409, "Chat cleared"));
    }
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
    this.abortThread(thread.id);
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

  private registerActiveTurn(
    threadId: string,
    signal?: AbortSignal,
  ): { controller: AbortController; cleanup: () => void } {
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    const set = this.active.get(threadId) ?? new Set<AbortController>();
    set.add(controller);
    this.active.set(threadId, set);

    return {
      controller,
      cleanup: () => {
        signal?.removeEventListener("abort", onAbort);
        set.delete(controller);
        if (set.size === 0) {
          this.active.delete(threadId);
        }
      },
    };
  }

  private async invokeModel(
    input: GroundedModelInput,
    signal: AbortSignal,
  ): Promise<GroundedDraft | null> {
    try {
      return await this.model.generate(input);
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
  private async embedQuery(message: string, signal: AbortSignal): Promise<number[] | undefined> {
    try {
      const [embedding] = await this.embedder.embed([message], "RETRIEVAL_QUERY", { signal });
      return embedding;
    } catch (err) {
      if (signal.aborted) {
        throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
      }
      throw new AppError("RetryableFailure", 503, GENERATION_ERROR_MESSAGE, { cause: err });
    }
  }

  private async *generateVerifiedTurn(params: {
    request: TurnRequest;
    snapshotSources: SourceRevisionPair[];
    chunks: UnifiedDocumentChunk[];
    history: HistoryTurn[];
    signal: AbortSignal;
    task?: string | undefined;
    preferences?: ResponsePreferences | undefined;
  }): AsyncGenerator<
    TurnEvent,
    {
      modelInput: GroundedModelInput | null;
      draft: GroundedDraft | null;
      result: VerificationResult;
    }
  > {
    if (params.chunks.length === 0) {
      return {
        modelInput: null,
        draft: null,
        result: verifyDraft({ status: "not_in_sources", sentences: [] }, []),
      };
    }

    yield { type: "status", phase: "generating" };
    planChatContext({
      requestId: params.request.requestId,
      scopeManifestHash: buildScopeHash(params.snapshotSources),
      question: params.request.message,
      model: this.model.id,
      modelVersion: "1",
      inputLimit: 100_000,
      outputReserve: 4096,
      instructionTokens: 500,
      historyTokens: Math.min(1000, 100 * params.history.length),
      guideTokens: 0,
      chunkMarkerTokens: 50 * params.chunks.length,
      evidenceTokens: params.chunks.reduce((acc, c) => acc + c.token_count, 0),
      detailChunkIds: params.chunks.map((c) => c.chunk_id),
    });

    const modelInput: GroundedModelInput = {
      question: params.request.message,
      chunks: params.chunks,
      history: params.history,
      signal: params.signal,
      ...(params.task === undefined ? {} : { task: params.task }),
      ...(params.preferences === undefined ? {} : { preferences: params.preferences }),
    };
    const draft = await this.invokeModel(modelInput, params.signal);
    yield { type: "status", phase: "verifying" };
    const result = draft
      ? verifyDraft(draft, params.chunks)
      : ({ kind: "refusal", content: REFUSAL_UNVERIFIED, reason: "unverifiable" } as const);

    return { modelInput, draft, result };
  }

  async *runTurn(request: TurnRequest, signal?: AbortSignal): AsyncGenerator<TurnEvent> {
    if (signal?.aborted) {
      throw new AppError("GenerationCancelled", 409, "Generation was cancelled");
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

    const { controller, cleanup } = this.registerActiveTurn(thread.id, signal);
    try {
      yield { type: "status", phase: "retrieving" };
      const queryEmbedding = await this.embedQuery(request.message, controller.signal);
      const chunks = await retrieveScopedChunks(this.pool, snapshot, {
        queryText: request.message,
        queryEmbedding: queryEmbedding ?? [],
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
        signal: controller.signal,
        preferences: await this.preferencesFor(request),
      });
    } finally {
      cleanup();
    }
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
    const { controller, cleanup } = this.registerActiveTurn(thread.id, signal);
    try {
      yield* this.completeTurn({
        request: {
          ownerId: turn.ownerId,
          notebookId: turn.notebookId,
          message: turn.question,
          activeSourceIds: turn.snapshot.sources.map((p) => p.source_id),
          requestId: turn.requestId,
        },
        thread,
        snapshot: turn.snapshot,
        chunks: turn.chunks,
        history: [],
        signal: controller.signal,
        task: turn.task,
        preferences: turn.preferences,
      });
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
    task?: string | undefined;
    preferences?: ResponsePreferences | undefined;
  }): AsyncGenerator<TurnEvent> {
    const { request, snapshot, chunks } = params;
    const generated = yield* this.generateVerifiedTurn({
      request,
      snapshotSources: snapshot.sources,
      chunks,
      history: params.history,
      signal: params.signal,
      task: params.task,
      preferences: params.preferences,
    });

    this.observer({
      requestId: request.requestId,
      notebookId: request.notebookId,
      snapshot: snapshot.sources,
      retrieved: chunks.map((c) => ({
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

    const answer =
      generated.result.kind === "answer"
        ? generated.result
        : { kind: "refusal" as const, content: generated.result.content, citations: [] };

    const stored = await publishTurn(this.pool, {
      thread: params.thread,
      snapshot,
      requestId: request.requestId,
      question: request.message,
      answer,
    });

    yield {
      type: "final",
      messages: await projectVisibleChatMessages(this.pool, request.notebookId, stored),
      replayed: false,
    };
  }
}
