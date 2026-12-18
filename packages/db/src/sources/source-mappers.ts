import type { Selectable } from "kysely";
import {
  SourceMediaTypeSchema,
  SourceProgressSchema,
  SourceStatusSchema,
  type SourceDto,
} from "@everlast-lm/contracts";
import type { Sources } from "../generated/db.ts";
import type { SourceRecord } from "../quota.ts";
import type { SourceOperationRecord } from "../source-sync.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Typed source mappers (FR-PL-03, FR-SI-01, FR-WM-07): converts Kysely `Sources` rows (and legacy `SourceRecord`)
 * to `SourceDto`. Renaming a `Sources` column in `generated/db.ts` fails type-checking here (proof P6).
 */

export type KyselySourceRow = Pick<
  Selectable<Sources>,
  | "id"
  | "notebook_id"
  | "title"
  | "media_type"
  | "status"
  | "declared_bytes"
  | "actual_bytes"
  | "word_count"
  | "active_revision"
  | "failure_code"
  | "failure_message"
  | "link_kind"
  | "external_url"
  | "canonical_url"
  | "progress"
  | "last_synced_at"
  | "created_at"
  | "updated_at"
>;

export function toSourceDto(
  record: KyselySourceRow | SourceRecord,
  activeOperation?: Pick<SourceOperationRecord, "id" | "kind" | "state"> | null,
): SourceDto {
  const createdAt =
    record.created_at instanceof Date ? formatTimestamp(record.created_at) : record.created_at;
  const updatedAt =
    record.updated_at instanceof Date ? formatTimestamp(record.updated_at) : record.updated_at;
  const lastSyncedAt =
    record.last_synced_at instanceof Date
      ? formatTimestamp(record.last_synced_at)
      : record.last_synced_at;
  const byteSize = Number(record.actual_bytes ?? record.declared_bytes);

  return {
    id: record.id,
    notebook_id: record.notebook_id,
    title: record.title,
    media_type: SourceMediaTypeSchema.parse(record.media_type),
    status: SourceStatusSchema.parse(record.status),
    byte_size: byteSize,
    word_count: record.word_count,
    revision: record.active_revision,
    error: record.failure_code
      ? { code: record.failure_code, message: record.failure_message ?? "" }
      : null,
    created_at: createdAt,
    updated_at: updatedAt,
    link_kind: record.link_kind === null ? null : (record.link_kind as "web" | "video" | "drive"),
    external_url: record.external_url,
    canonical_url: record.canonical_url,
    progress: record.progress === null ? null : SourceProgressSchema.parse(record.progress),
    last_synced_at: lastSyncedAt,
    sync:
      activeOperation?.kind === "sync"
        ? {
            operation_id: activeOperation.id,
            state: activeOperation.state,
          }
        : null,
  };
}
