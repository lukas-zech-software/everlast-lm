import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  CurationError,
  StudioParamsError,
  type EndpointResponse,
  type MindmapDrilldownRequest,
  type MindmapExportRequest,
  type StudioMindmapPayload,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  createDatabase,
  isUuid,
  touchNotebookContentModified,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import { RequestValidationError } from "../common/error-envelope.ts";
import { PG_POOL } from "../database/database.module.ts";
import {
  assertSupportingSourcesSelected,
  drilldownPrompt,
  drilldownTarget,
  supportingCitations,
} from "./drilldown.ts";
import { GroundedTurnService } from "./grounded-turn.service.ts";
import { buildMindmapExportScene } from "./map-export.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";
import { STUDIO_RUNTIME, type StudioCaller } from "./studio.service.ts";

/** Mindmap drilldown and export workflows (FR-ST-09; [019-multimodal-analytics] T043). */

@Injectable()
export class MindmapService {
  private readonly database: Database;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime,
    private readonly turns: GroundedTurnService,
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
    const messages = await this.turns.publish(caller, {
      requestId: body.request_id ?? randomUUID(),
      prompt,
      snapshot,
      cited: supportingCitations(target).map((c) => c.chunk_id),
      outputLanguage: body.output_language,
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
}
