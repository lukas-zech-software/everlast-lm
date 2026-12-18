import { Inject, Injectable } from "@nestjs/common";
import {
  CurationError,
  StudioParamsError,
  type DataTableExportRequest,
  type StudioDataTablePayload,
} from "@everlast-lm/contracts";
import { isUuid } from "@everlast-lm/db";
import { RequestValidationError } from "../common/error-envelope.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";
import { STUDIO_RUNTIME, type StudioCaller } from "./studio.service.ts";
import { exportDataTableArtifact } from "./table-export.ts";

/** Data table export workflow (FR-ST-18; [019-multimodal-analytics] T053): live access, then serialization. */
@Injectable()
export class TableService {
  constructor(@Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime) {}

  async export(
    caller: StudioCaller,
    artifactId: string,
    body: DataTableExportRequest,
  ): ReturnType<typeof exportDataTableArtifact> {
    const row = isUuid(artifactId)
      ? await this.runtime.repo.get(caller.notebookId, caller.userId, artifactId)
      : null;
    if (!row) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    if (
      row.plugin_type !== "data_table" ||
      row.status !== "Completed" ||
      row.payload_json === null
    ) {
      throw new CurationError("ArtifactNotCompleted", "Only a Completed data table supports this");
    }
    await this.runtime.access.verifySnapshot(
      caller.userId,
      caller.notebookId,
      row.source_revisions_snapshot,
    );
    try {
      return await exportDataTableArtifact({
        artifactId: row.id,
        payload: row.payload_json as StudioDataTablePayload,
        body,
      });
    } catch (err) {
      if (!(err instanceof StudioParamsError)) throw err;
      throw new RequestValidationError([{ path: ["ordered_row_ids"], message: err.message }]);
    }
  }
}
