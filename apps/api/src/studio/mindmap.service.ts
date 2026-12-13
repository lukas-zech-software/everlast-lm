import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  AppError,
  CurationError,
  StudioParamsError,
  type EndpointResponse,
  type MindmapDrilldownRequest,
  type MindmapExportRequest,
  type StudioMindmapPayload,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  createDatabase,
  getSnapshotChunksByIds,
  isUuid,
  retrieveScopedChunks,
  touchNotebookContentModified,
  type Database,
  type Pool,
  type ScopeSnapshot,
} from "@everlast-lm/db";
import { ChatService } from "../chat/chat.service.ts";
import type { Embedder } from "@everlast-lm/cloud";
import { EMBEDDER } from "../cloud/tokens.ts";
import { RequestValidationError } from "../common/error-envelope.ts";
import { PG_POOL } from "../database/database.module.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import {
  assertSupportingSourcesSelected,
  drilldownPrompt,
  drilldownTarget,
  supportingCitations,
} from "./drilldown.ts";
import { buildMindmapExportScene } from "./map-export.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";
import { STUDIO_RUNTIME, type StudioCaller } from "./studio.service.ts";

/** Mindmap drilldown and export workflows (FR-ST-09; [019-multimodal-analytics] T043). */

const RETRIEVAL_LIMIT = 8;

@Injectable()
export class MindmapService {
  private readonly database: Database;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    private readonly chat: ChatService,
    private readonly languages: EffectiveLanguageService,
  ) {
    this.database = createDatabase(pool);
  }

  /** The stored tree of an owned, `Completed` mindmap whose captured sources are still current. */
  private async completedMindmap(caller: StudioCaller, artifactId: string) {
    const row = isUuid(artifactId)
      ? await this.runtime.repo.get(caller.notebookId, caller.userId, artifactId)
      : null;
    if (!row) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    if (row.plugin_type !== "mindmap" || row.status !== "Completed" || row.payload_json === null) {
      throw new CurationError("ArtifactNotCompleted", "Only a Completed mindmap supports this");
    }
    await this.runtime.access.verifySnapshot(
      caller.userId,
      caller.notebookId,
      row.source_revisions_snapshot,
    );
    return { title: row.title, payload: row.payload_json as StudioMindmapPayload };
  }

  async exportScene(
    caller: StudioCaller,
    artifactId: string,
    body: MindmapExportRequest,
  ): Promise<EndpointResponse<"exportMindmap">> {
    const { title, payload } = await this.completedMindmap(caller, artifactId);
    try {
      return buildMindmapExportScene(title, payload, body);
    } catch (err) {
      if (!(err instanceof StudioParamsError)) throw err;
      throw new RequestValidationError([{ path: ["expanded_node_ids"], message: err.message }]);
    }
  }

  /** A grounded, verified chat turn about one node, published like any other turn (D13, C-02). */
  async drilldown(
    caller: StudioCaller,
    artifactId: string,
    body: MindmapDrilldownRequest,
  ): Promise<EndpointResponse<"mindmapDrilldown">> {
    const { payload } = await this.completedMindmap(caller, artifactId);
    const target = drilldownTarget(payload, body.node_id);
    const snapshot = await captureScopeSnapshot(
      this.pool,
      caller.userId,
      caller.notebookId,
      body.active_source_ids,
    );
    assertSupportingSourcesSelected(target, snapshot.sources);
    const prompt = drilldownPrompt(target);
    const messages = await this.publish(caller, {
      requestId: body.request_id ?? randomUUID(),
      prompt,
      snapshot,
      cited: supportingCitations(target).map((c) => c.chunk_id),
      outputLanguage: await this.languages.resolve({
        userId: caller.userId,
        notebookId: caller.notebookId,
        jobLanguage: body.output_language,
        acceptLanguage: caller.acceptLanguage,
      }),
    });
    await touchNotebookContentModified(this.database, caller.notebookId);
    return {
      prompt,
      node_id: target.node.id,
      node_label: target.node.label,
      parent_label: target.parent?.label ?? null,
      messages,
    };
  }

  /** The node's cited passages come first, then what retrieval finds for the question. */
  private async evidence(snapshot: ScopeSnapshot, prompt: string, cited: string[]) {
    let queryEmbedding: number[];
    try {
      queryEmbedding = (await this.embedder.embed([prompt], "RETRIEVAL_QUERY"))[0] ?? [];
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

  private async publish(
    caller: StudioCaller,
    turn: {
      requestId: string;
      prompt: string;
      snapshot: ScopeSnapshot;
      cited: string[];
      outputLanguage: string;
    },
  ): Promise<VisibleChatMessageDto[]> {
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
        output_language: turn.outputLanguage,
      },
    });
    let messages: VisibleChatMessageDto[] = [];
    for await (const event of events) {
      if (event.type === "final") messages = event.messages;
    }
    return messages;
  }
}
