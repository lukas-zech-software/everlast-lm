import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable } from "@nestjs/common";
import { AppError, type VisibleChatMessageDto } from "@everlast-lm/contracts";
import {
  getSnapshotChunksByIds,
  retrieveScopedChunks,
  type Pool,
  type ScopeSnapshot,
} from "@everlast-lm/db";
import type { Embedder } from "@everlast-lm/cloud";
import { ChatService } from "../chat/chat.service.ts";
import { EMBEDDER } from "../cloud/tokens.ts";
import { PG_POOL } from "../database/database.module.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import type { StudioCaller } from "./studio.service.ts";

/**
 * A grounded, verified chat turn started from a Studio artifact (mindmap drilldown, learning-item Explain),
 * published like any other turn (FR-GC-01/02, D13, C-02; [020-active-learning-cutover] T007). Callers check
 * the supporting sources before building the prompt.
 */

const RETRIEVAL_LIMIT = 8;

export interface StudioTurn {
  requestId: string;
  prompt: string;
  snapshot: ScopeSnapshot;
  /** Chunks the artifact item cites; they lead the evidence. */
  cited: string[];
  outputLanguage?: string | undefined;
}

@Injectable()
export class GroundedTurnService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    private readonly chat: ChatService,
    private readonly languages: EffectiveLanguageService,
  ) {}

  async publish(caller: StudioCaller, turn: StudioTurn): Promise<VisibleChatMessageDto[]> {
    await this.chat.assertGuestQuotaAvailable(caller.userId, "chat");
    const outputLanguage = await this.languages.resolve({
      userId: caller.userId,
      notebookId: caller.notebookId,
      jobLanguage: turn.outputLanguage,
      acceptLanguage: caller.acceptLanguage,
    });
    const events = this.chat.runPreparedTurn({
      ownerId: caller.userId,
      notebookId: caller.notebookId,
      requestId: turn.requestId,
      question: turn.prompt,
      snapshot: turn.snapshot,
      chunks: await this.evidence(turn.snapshot, turn.prompt, turn.cited),
      preferences: {
        style: "default",
        response_length: "default",
        output_language: outputLanguage,
      },
    });
    let messages: VisibleChatMessageDto[] = [];
    for await (const event of events) {
      if (event.type === "final") messages = event.messages;
    }
    return messages;
  }

  /** The item's cited passages come first, then what retrieval finds for the question. */
  private async evidence(snapshot: ScopeSnapshot, prompt: string, cited: string[]) {
    let queryEmbedding: number[];
    try {
      queryEmbedding =
        (
          await runWithTelemetryContext(
            { feature: "chat", notebookId: snapshot.notebook_id, userId: snapshot.owner_id },
            () => this.embedder.embed([prompt], "RETRIEVAL_QUERY"),
          )
        )[0] ?? [];
    } catch (err) {
      throw new AppError("RetryableFailure", 503, "The answer is temporarily unavailable.", {
        cause: err,
      });
    }
    const [supporting, retrieved] = await Promise.all([
      getSnapshotChunksByIds(this.pool, snapshot, [...new Set(cited)]),
      retrieveScopedChunks(this.pool, snapshot, {
        queryText: prompt,
        queryEmbedding,
        limit: RETRIEVAL_LIMIT,
      }),
    ]);
    return [...new Map([...supporting, ...retrieved].map((c) => [c.chunk_id, c])).values()];
  }
}
