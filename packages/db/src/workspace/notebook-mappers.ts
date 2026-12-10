import type { Selectable } from "kysely";
import {
  DeletionStatusSchema,
  MAX_SOURCE_BYTES,
  MAX_SOURCE_WORDS,
  type NotebookDeletion,
  type NotebookDto,
  type NotebookQuota,
} from "@everlast-lm/contracts";
import type { CleanupOperations, Notebooks } from "../generated/db.ts";

/**
 * Typed mappers (FR-PL-03 FR-028): the only place where generated table types become contract types. Renaming a
 * column or a contract field fails type-checking here (proofs P1 and P5, specs/016 contracts/type-proofs.md).
 */

/** Database timestamps leave the backend as ISO 8601 UTC strings. */
export function formatTimestamp(value: Date): string {
  return value.toISOString();
}

export type NotebookRow = Pick<Selectable<Notebooks>, "id" | "title" | "created_at" | "updated_at">;

export function toNotebookDto(row: NotebookRow): NotebookDto {
  return {
    id: row.id,
    title: row.title,
    created_at: formatTimestamp(row.created_at),
    updated_at: formatTimestamp(row.updated_at),
  };
}

export function toNotebookDeletion(
  row: Pick<Selectable<CleanupOperations>, "id" | "status">,
): NotebookDeletion {
  return { deletion_id: row.id, status: DeletionStatusSchema.parse(row.status) };
}

export interface NotebookQuotaCounts {
  notebooks_used: number | string | bigint;
  sources_used: number | string | bigint;
}

export interface NotebookQuotaLimits {
  notebookLimit: number;
  sourceLimit: number;
}

export function toNotebookQuota(
  counts: NotebookQuotaCounts,
  limits: NotebookQuotaLimits,
): NotebookQuota {
  return {
    notebooks_used: Number(counts.notebooks_used),
    notebook_limit: limits.notebookLimit,
    sources_used: Number(counts.sources_used),
    source_limit: limits.sourceLimit,
    max_source_bytes: MAX_SOURCE_BYTES,
    max_source_words: MAX_SOURCE_WORDS,
  };
}
