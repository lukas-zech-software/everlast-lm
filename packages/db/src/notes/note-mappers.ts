import type { Selectable } from "kysely";
import {
  CitationSchema,
  NoteOriginTypeSchema,
  type Citation,
  type HydratedCitationDto,
  type NoteDto,
  type NoteOriginType,
  type NoteSummaryDto,
} from "@everlast-lm/contracts";
import type { Notes } from "../generated/db.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Typed note mappers (FR-PL-03, FR-NM-01, FR-NM-02; [018-curation-text-studio] T032, type proof P8): the only place
 * where `notes` rows become note records and DTOs. `read_only` is derived from `origin_type = saved_response`.
 */

export type NoteRow = Pick<
  Selectable<Notes>,
  | "id"
  | "notebook_id"
  | "owner_id"
  | "title"
  | "content_md"
  | "origin_type"
  | "source_message_id"
  | "origin_note_id"
  | "citations_json"
  | "display_order"
  | "revision"
  | "created_at"
  | "updated_at"
>;

export const NOTE_COLUMNS = [
  "id",
  "notebook_id",
  "owner_id",
  "title",
  "content_md",
  "origin_type",
  "source_message_id",
  "origin_note_id",
  "citations_json",
  "display_order",
  "revision",
  "created_at",
  "updated_at",
] as const satisfies ReadonlyArray<keyof NoteRow>;

/** A stored note: citations as copied at save time (independent of later chat or source deletion). */
export interface NoteRecord {
  id: string;
  notebook_id: string;
  owner_id: string;
  title: string;
  content_md: string;
  origin_type: NoteOriginType;
  source_message_id: string | null;
  origin_note_id: string | null;
  citations: Citation[];
  display_order: number;
  revision: number;
  created_at: string;
  updated_at: string;
}

export function toNoteRecord(row: NoteRow): NoteRecord {
  return {
    id: row.id,
    notebook_id: row.notebook_id,
    owner_id: row.owner_id,
    title: row.title,
    content_md: row.content_md,
    origin_type: NoteOriginTypeSchema.parse(row.origin_type),
    source_message_id: row.source_message_id,
    origin_note_id: row.origin_note_id,
    citations: CitationSchema.array().parse(row.citations_json),
    display_order: row.display_order,
    revision: row.revision,
    created_at: formatTimestamp(row.created_at),
    updated_at: formatTimestamp(row.updated_at),
  };
}

export function toNoteSummaryDto(note: NoteRecord): NoteSummaryDto {
  return {
    id: note.id,
    notebook_id: note.notebook_id,
    title: note.title,
    origin_type: note.origin_type,
    read_only: note.origin_type === "saved_response",
    source_message_id: note.source_message_id,
    display_order: note.display_order,
    revision: note.revision,
    created_at: note.created_at,
    updated_at: note.updated_at,
  };
}

/** Current state of a cited source of the same notebook; absent → the source was deleted. */
export interface CitedSourceState {
  title: string;
  media_type: string;
  status: string;
}

/** Saved citations keep their copied snippet only while the source exists and is `Ready` (NFR-SEC-01). */
export function toNoteCitationDto(
  citation: Citation,
  source: CitedSourceState | undefined,
): HydratedCitationDto {
  if (source?.status === "Ready") {
    return {
      badge_number: citation.badge_number,
      source_id: citation.source_id,
      chunk_id: citation.chunk_id,
      status: "available",
      source_title: source.title,
      source_media_type: source.media_type,
      snippet: citation.snippet,
      locator: citation.locator,
    };
  }
  return {
    badge_number: citation.badge_number,
    source_id: citation.source_id,
    chunk_id: citation.chunk_id,
    status: "deleted",
    source_title: null,
    source_media_type: null,
    snippet: null,
    locator: null,
  };
}

export function toNoteDto(
  note: NoteRecord,
  sources: ReadonlyMap<string, CitedSourceState>,
): NoteDto {
  return {
    ...toNoteSummaryDto(note),
    content_md: note.content_md,
    citations: note.citations.map((c) => toNoteCitationDto(c, sources.get(c.source_id))),
  };
}
