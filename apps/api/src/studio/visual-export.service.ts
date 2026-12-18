import { Inject, Injectable } from "@nestjs/common";
import {
  CurationError,
  StudioParamsError,
  type InfographicExportRequest,
  type SlideDeckExportRequest,
  type StudioInfographicExportScene,
  type StudioInfographicPayload,
  type StudioPluginType,
  type StudioSlideDeckPayload,
} from "@everlast-lm/contracts";
import { isUuid } from "@everlast-lm/db";
import { RequestValidationError } from "../common/error-envelope.ts";
import { buildInfographicExportScene } from "./infographic-export.ts";
import { exportSlideDeckArtifact, type SlideDeckExportResult } from "./slide-export.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";
import { STUDIO_RUNTIME, type StudioCaller } from "./studio.service.ts";

/** Slide deck and infographic export workflows (FR-ST-16, FR-ST-17; [020-active-learning-cutover] T018, T022). */

@Injectable()
export class VisualExportService {
  constructor(@Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime) {}

  /** An owned, `Completed` artifact of the kind whose captured sources are still current. */
  private async completed(caller: StudioCaller, artifactId: string, kind: StudioPluginType) {
    const row = isUuid(artifactId)
      ? await this.runtime.repo.get(caller.notebookId, caller.userId, artifactId)
      : null;
    if (!row) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    if (row.plugin_type !== kind || row.status !== "Completed" || row.payload_json === null) {
      throw new CurationError("ArtifactNotCompleted", "Only a Completed artifact supports this");
    }
    await this.runtime.access.verifySnapshot(
      caller.userId,
      caller.notebookId,
      row.source_revisions_snapshot,
    );
    return { id: row.id, title: row.title, payload: row.payload_json };
  }

  async slides(
    caller: StudioCaller,
    artifactId: string,
    body: SlideDeckExportRequest,
  ): Promise<SlideDeckExportResult> {
    const row = await this.completed(caller, artifactId, "slide_deck");
    return exportable(() =>
      exportSlideDeckArtifact({
        artifactId: row.id,
        title: row.title,
        payload: row.payload as StudioSlideDeckPayload,
        body,
      }),
    );
  }

  async infographic(
    caller: StudioCaller,
    artifactId: string,
    body: InfographicExportRequest,
  ): Promise<StudioInfographicExportScene> {
    const row = await this.completed(caller, artifactId, "infographic");
    return exportable(() =>
      buildInfographicExportScene({
        artifactId: row.id,
        title: row.title,
        payload: row.payload as StudioInfographicPayload,
        body,
      }),
    );
  }
}

/** A stored payload the exporter refuses is a validation failure, not a server error. */
async function exportable<T>(build: () => T | Promise<T>): Promise<T> {
  try {
    return await build();
  } catch (err) {
    if (!(err instanceof StudioParamsError)) throw err;
    throw new RequestValidationError([{ path: ["format"], message: err.message }]);
  }
}
