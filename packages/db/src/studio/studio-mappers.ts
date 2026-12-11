import type { StudioArtifactDto, StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import type { StudioArtifactRecord, StudioArtifactSummary } from "../studio-artifacts.ts";

/**
 * Typed Studio artifact mappers (FR-PL-03, C-03; [018-curation-text-studio] T052): repository records → the HTTP
 * DTOs of `packages/contracts/src/studio.ts`. `owner_id` never leaves the backend; the list DTO carries no payload,
 * and the detail DTO carries it exactly as stored (present only once `Completed`, D13).
 */

export function toStudioArtifactSummaryDto(
  row: StudioArtifactSummary | StudioArtifactRecord,
): StudioArtifactSummaryDto {
  return {
    id: row.id,
    notebook_id: row.notebook_id,
    plugin_type: row.plugin_type,
    subtype: row.subtype,
    status: row.status,
    title: row.title,
    output_language: row.output_language,
    progress: row.progress,
    failure: row.failure,
    attempt: row.attempt,
    retry_of: row.retry_of,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toStudioArtifactDto(row: StudioArtifactRecord): StudioArtifactDto {
  return {
    ...toStudioArtifactSummaryDto(row),
    params_json: row.params_json,
    payload_json: row.payload_json,
    source_revisions_snapshot: row.source_revisions_snapshot,
  };
}
