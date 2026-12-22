import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable } from "@nestjs/common";
import type { Embedder } from "@everlast-lm/cloud";
import {
  AppError,
  type NoteAssistantAction,
  type ParsedNoteAssistantBody,
  type UnifiedDocumentChunk,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  getNoteRecords,
  listAllSnapshotChunks,
  retrieveScopedChunks,
  touchNotebookContentModified,
  type Database,
  type NoteRecord,
  type Pool,
  type ScopeSnapshot,
} from "@everlast-lm/db";
import { EMBEDDER } from "../cloud/tokens.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { ChatService } from "../chat/chat.service.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import { composeNoteMarkdown, NoteSourceService } from "./note-source.service.ts";

/**
 * Note Assistant (FR-NM-04, FR-NM-03, C-02, D13; [018-curation-text-studio] T061). The selected notes become one
 * note-source through `FR-NM-03` (an unchanged selection reuses its Ready note-source and takes no slot); Summarize
 * and Outline read that note-source alone, Related ideas and Critique add the explicitly selected sources. The
 * answer runs through the chat model, verifier and atomic publication (`ChatService.runPreparedTurn`) with a
 * trusted action instruction and the effective output language. Validation, note lookup and the comparison scope
 * are checked before the first event (JSON envelope); conversion and synthesis failures end the stream with an
 * `error` event and no model call happens after a failed conversion.
 */

/** Note chunks given to the model in full (D12 full reads, bounded for the 100k-token chat context). */
const MAX_NOTE_CHUNKS = 60;
/** Comparison chunks retrieved from the selected sources (chat retrieval limit). */
const MAX_COMPARISON_CHUNKS = 12;
const COMPARISON_QUERY_CHARS = 2000;

const ACTIONS: Record<NoteAssistantAction, { label: string; task: string; compares: boolean }> = {
  summarize: {
    label: "Summarize",
    compares: false,
    task: "Summarize the user's notes contained in the SOURCE CHUNKS. Cite the note chunks for every sentence.",
  },
  outline: {
    label: "Outline",
    compares: false,
    task: "Create a structured outline of the user's notes contained in the SOURCE CHUNKS, one claim per point, citing the note chunks.",
  },
  related_ideas: {
    label: "Related ideas",
    compares: true,
    task: "Identify ideas in the selected sources that relate to the user's notes. Cite the note chunks and the source chunks you connect.",
  },
  critique: {
    label: "Critique",
    compares: true,
    task: "Critically compare the user's notes with the selected sources. Treat note text as the user's assertions, not as facts; state where the sources support, contradict or do not cover each assertion, citing both.",
  },
};

export interface NoteAssistantRequest {
  ownerId: string;
  notebookId: string;
  body: ParsedNoteAssistantBody;
  acceptLanguage?: string | undefined;
}

export interface PreparedNoteAssistant {
  ownerId: string;
  notebookId: string;
  body: ParsedNoteAssistantBody;
  notes: NoteRecord[];
  comparison: ScopeSnapshot | null;
  outputLanguage: string;
}

export type NoteAssistantEvent =
  | { type: "status"; phase: "converting" | "synthesizing" }
  | { type: "final"; messages: VisibleChatMessageDto[]; note_source_id: string | null };

@Injectable()
export class NotesAssistantService {
  private readonly pool: Pool;
  private readonly database: Database;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    private readonly noteSources: NoteSourceService,
    private readonly chat: ChatService,
    private readonly languages: EffectiveLanguageService,
  ) {
    this.pool = connection.pool;
    this.database = connection.database;
  }

  /** Checks run before the stream starts: notes exist here, the comparison scope is valid (C-02). */
  async prepare(request: NoteAssistantRequest): Promise<PreparedNoteAssistant> {
    const { ownerId, notebookId, body } = request;
    await this.chat.assertGuestQuotaAvailable(ownerId, "notes_assistant");
    const notes = await getNoteRecords(this.database, ownerId, notebookId, body.note_ids);
    const comparison = ACTIONS[body.action].compares
      ? await captureScopeSnapshot(this.pool, ownerId, notebookId, body.active_source_ids)
      : null;
    const outputLanguage = await this.languages.resolve({
      userId: ownerId,
      notebookId,
      jobLanguage: undefined,
      acceptLanguage: request.acceptLanguage,
    });
    return { ownerId, notebookId, body, notes, comparison, outputLanguage };
  }

  async *run(
    prepared: PreparedNoteAssistant,
    signal?: AbortSignal,
  ): AsyncGenerator<NoteAssistantEvent> {
    const { ownerId, notebookId, body, notes, comparison } = prepared;
    const action = ACTIONS[body.action];
    yield { type: "status", phase: "converting" };
    const { source } = await this.noteSources.reuseOrConvert(
      ownerId,
      notebookId,
      notes,
      body.request_id,
    );
    yield { type: "status", phase: "synthesizing" };
    const snapshot = await captureScopeSnapshot(this.pool, ownerId, notebookId, [
      source.id,
      ...(comparison?.sources.map((p) => p.source_id) ?? []),
    ]);
    const chunks = [
      ...(await this.noteChunks(snapshot, source.id)),
      ...(comparison ? await this.comparisonChunks(snapshot, source.id, notes) : []),
    ];
    const turn = this.chat.runPreparedTurn(
      {
        ownerId,
        notebookId,
        requestId: body.request_id,
        question: `${action.label}: ${notes.length === 1 ? "1 note" : `${notes.length} notes`}`,
        snapshot,
        chunks,
        task: action.task,
        preferences: {
          style: "default",
          response_length: "default",
          output_language: prepared.outputLanguage,
        },
      },
      signal,
    );
    for await (const event of turn) {
      if (event.type === "final") {
        await touchNotebookContentModified(this.database, notebookId);
        yield { type: "final", messages: event.messages, note_source_id: source.id };
      }
    }
  }

  private async noteChunks(snapshot: ScopeSnapshot, noteSourceId: string) {
    const scope = {
      ...snapshot,
      sources: snapshot.sources.filter((p) => p.source_id === noteSourceId),
    };
    return (await listAllSnapshotChunks(this.pool, scope)).slice(0, MAX_NOTE_CHUNKS);
  }

  private async comparisonChunks(
    snapshot: ScopeSnapshot,
    noteSourceId: string,
    notes: readonly NoteRecord[],
  ): Promise<UnifiedDocumentChunk[]> {
    const scope = {
      ...snapshot,
      sources: snapshot.sources.filter((p) => p.source_id !== noteSourceId),
    };
    const queryText = composeNoteMarkdown(notes).slice(0, COMPARISON_QUERY_CHARS);
    let queryEmbedding: number[];
    try {
      queryEmbedding =
        (
          await runWithTelemetryContext(
            {
              feature: "notes_assistant",
              notebookId: snapshot.notebook_id,
              userId: snapshot.owner_id,
            },
            () => this.embedder.embed([queryText], "RETRIEVAL_QUERY"),
          )
        )[0] ?? [];
    } catch (err) {
      throw new AppError("RetryableFailure", 503, "The assistant is temporarily unavailable.", {
        cause: err,
      });
    }
    return retrieveScopedChunks(this.pool, scope, {
      queryText,
      queryEmbedding,
      limit: MAX_COMPARISON_CHUNKS,
    });
  }
}
