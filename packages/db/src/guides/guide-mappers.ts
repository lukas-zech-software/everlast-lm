import type { Selectable } from "kysely";
import {
  SourceGuideDtoSchema,
  SourceGuideStatusSchema,
  type SourceGuideDto,
  type SourceGuideStatus,
} from "@everlast-lm/contracts";
import type { SourceGuides } from "../generated/db.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Typed Source Guide mappers (FR-SI-02, FR-PL-03; [018-curation-text-studio] T041, type proof P8): the only place
 * where `source_guides` rows become guide records and API DTOs.
 */

export type SourceGuideRow = Selectable<SourceGuides>;

export const SOURCE_GUIDE_COLUMNS = [
  "notebook_id",
  "source_id",
  "revision",
  "output_language",
  "status",
  "summary_md",
  "key_topics",
  "supporting_chunk_ids",
  "source_word_count",
  "ready_at",
  "generated_at",
  "failure_code",
  "updated_at",
] as const satisfies ReadonlyArray<keyof SourceGuideRow>;

/** A stored guide. Pending and failed guides carry no content; failures keep a sanitized code only. */
export interface SourceGuideRecord {
  notebook_id: string;
  source_id: string;
  revision: number;
  output_language: string;
  status: SourceGuideStatus;
  summary_md: string | null;
  key_topics: string[];
  supporting_chunk_ids: string[];
  source_word_count: number;
  /** Observed `Ready` transition of the source revision; guide latency is measured from here (Gate v2.0 #1). */
  ready_at: string | null;
  generated_at: string | null;
  failure_code: string | null;
  updated_at: string;
}

const stringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const timestamp = (value: Date | null): string | null =>
  value === null ? null : formatTimestamp(value);

export function toSourceGuideRecord(
  row: Pick<SourceGuideRow, (typeof SOURCE_GUIDE_COLUMNS)[number]>,
): SourceGuideRecord {
  return {
    notebook_id: row.notebook_id,
    source_id: row.source_id,
    revision: row.revision,
    output_language: row.output_language,
    status: SourceGuideStatusSchema.parse(row.status),
    summary_md: row.summary_md,
    key_topics: stringArray(row.key_topics),
    supporting_chunk_ids: stringArray(row.supporting_chunk_ids),
    source_word_count: row.source_word_count,
    ready_at: timestamp(row.ready_at),
    generated_at: timestamp(row.generated_at),
    failure_code: row.failure_code,
    updated_at: formatTimestamp(row.updated_at),
  };
}

/** The guide as the API shows it; limits of a Ready guide are re-checked at the boundary (DEV-07). */
export function toSourceGuideDto(guide: SourceGuideRecord): SourceGuideDto {
  const identity = { language: guide.output_language, revision: guide.revision };
  if (guide.status !== "GuideReady")
    return SourceGuideDtoSchema.parse({ status: guide.status, ...identity });
  return SourceGuideDtoSchema.parse({
    status: "GuideReady",
    ...identity,
    summary_md: guide.summary_md,
    key_topics: guide.key_topics,
    supporting_chunk_ids: guide.supporting_chunk_ids,
    source_word_count: guide.source_word_count,
  });
}
