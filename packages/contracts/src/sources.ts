import { z } from "zod";
import { ChunkLocatorSchema, UnifiedDocumentChunkSchema } from "./document-chunk.ts";
import {
  MAX_SOURCE_TITLE_CODE_POINTS,
  SourceLinkKindSchema,
  SourceProgressSchema,
  SourceSyncStateSchema,
  TranscriptSegmentViewSchema,
  V3_MEDIA_TYPES,
  ViewerKindSchema,
} from "./source-import.ts";
import { countCodePoints } from "./text-limits.ts";

/**
 * Package 1.2 DTOs and Schemas (Text/PDF Ingestion & Inspector)
 * FR-SI-01, FR-SI-03, FR-SI-04, C-01, C-02, Gate v1.0
 */

/** Maximum source byte size: 200 MB = 200,000,000 bytes inclusive per Constitution II */
export const MAX_SOURCE_BYTE_SIZE = 200_000_000;

/** Maximum extracted words per source: 500,000 words inclusive per Constitution II / FR-SI-01 */
export const MAX_SOURCE_WORD_COUNT = 500_000;

/** Default title for copied text sub-dialog per FR-SI-01 */
export const DEFAULT_COPIED_TEXT_TITLE = "Pasted text";

/** Validates title is between 1 and 100 Unicode code points after trimming outer whitespace */
export const SourceTitleSchema = z.string().refine(
  (val) => {
    const trimmed = val.trim();
    const codePoints = countCodePoints(trimmed);
    return codePoints >= 1 && codePoints <= 100;
  },
  {
    error: "Title must be between 1 and 100 Unicode code points after trimming outer whitespace",
  },
);

export const SourceMediaTypeSchema = z.enum([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "copied_text",
  // FR-NM-03: notes converted to a source (owner decision 2026-10-20, D16); never accepted from uploads.
  "note_markdown",
  // FR-SI-01 Subset B (v3, specs/009): DOCX, PPTX, MP3/WAV/M4A uploads, Web URL and Video URL sources.
  ...V3_MEDIA_TYPES,
]);
export type SourceMediaType = z.infer<typeof SourceMediaTypeSchema>;

export const SourceStatusSchema = z.enum(["Uploading", "Processing", "Ready", "Failed"]);
export type SourceStatus = z.infer<typeof SourceStatusSchema>;

export const SourceSchema = z
  .object({
    id: z.uuid(),
    notebook_id: z.uuid(),
    title: SourceTitleSchema,
    media_type: SourceMediaTypeSchema,
    status: SourceStatusSchema,
    byte_size: z.number().int().nonnegative().max(MAX_SOURCE_BYTE_SIZE),
    word_count: z.number().int().nonnegative().max(MAX_SOURCE_WORD_COUNT),
    revision_id: z.number().int().positive(),
    attempt_id: z.uuid(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  })
  .strict();
export type Source = z.infer<typeof SourceSchema>;

export const CopiedTextInputSchema = z
  .object({
    text: z
      .string()
      .refine((val) => countCodePoints(val.trim()) >= 1, {
        error: "Text must have at least 1 character after trimming outer whitespace",
      })
      .refine(
        (val) => {
          const trimmed = val.trim();
          if (trimmed.length === 0) return true;
          const words = trimmed.split(/\s+/).filter(Boolean).length;
          return words <= MAX_SOURCE_WORD_COUNT;
        },
        {
          error: `Text must not exceed ${MAX_SOURCE_WORD_COUNT} words`,
        },
      ),
    title: z
      .string()
      .refine(
        (val) => {
          const trimmed = val.trim();
          const codePoints = countCodePoints(trimmed);
          return codePoints >= 1 && codePoints <= 100;
        },
        {
          error:
            "Title must be between 1 and 100 Unicode code points after trimming outer whitespace",
        },
      )
      .default(DEFAULT_COPIED_TEXT_TITLE),
  })
  .strict();
export type CopiedTextInput = z.infer<typeof CopiedTextInputSchema>;

export const ActiveSourceSelectionSchema = z
  .object({
    notebook_id: z.uuid(),
    active_source_ids: z.array(z.uuid()),
  })
  .strict();
export type ActiveSourceSelection = z.infer<typeof ActiveSourceSelectionSchema>;

export const SourceInspectorQuerySchema = z
  .object({
    source_id: z.uuid(),
    highlight_chunk_id: z.uuid().nullable().optional(),
  })
  .strict();
export type SourceInspectorQuery = z.infer<typeof SourceInspectorQuerySchema>;

/**
 * Public source DTO returned by the sources API (FR-SI-01, FR-SI-03); owner identity stays server-side.
 * v3 (FR-SI-05, specs/009): titles display up to 200 code points (rename), and linked-source, progress and sync
 * fields are additive optional members. Delegated credentials and provider payloads are never part of it.
 */
export const SourceDtoSchema = z
  .object({
    id: z.uuid(),
    notebook_id: z.uuid(),
    title: z
      .string()
      .min(1)
      .refine(
        (t) => countCodePoints(t) <= MAX_SOURCE_TITLE_CODE_POINTS,
        "title exceeds 200 code points",
      ),
    media_type: SourceMediaTypeSchema,
    status: SourceStatusSchema,
    byte_size: z.number().int().nonnegative(),
    word_count: z.number().int().nonnegative().nullable(),
    revision: z.number().int().positive().nullable(),
    error: z.object({ code: z.string(), message: z.string() }).strict().nullable(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
    link_kind: SourceLinkKindSchema.nullable().optional(),
    external_url: z.string().nullable().optional(),
    canonical_url: z.string().nullable().optional(),
    progress: SourceProgressSchema.nullable().optional(),
    last_synced_at: z.iso.datetime().nullable().optional(),
    sync: SourceSyncStateSchema.nullable().optional(),
  })
  .strict();
export type SourceDto = z.infer<typeof SourceDtoSchema>;

/** Maps an upload file name to a supported media type, or null when unsupported (FR-SI-01 Subset A). */
export function mediaTypeForFileName(
  fileName: string,
): "application/pdf" | "text/plain" | "text/markdown" | null {
  const ext = /\.([^.]+)$/.exec(fileName.trim().toLowerCase())?.[1];
  if (ext === "pdf") return "application/pdf";
  if (ext === "txt") return "text/plain";
  if (ext === "md" || ext === "markdown") return "text/markdown";
  return null;
}

/**
 * Source HTTP API contracts (FR-SI-01, FR-SI-03, FR-SI-04, FR-WM-07, C-01, C-02).
 * Shared by NestJS controllers, Kysely repository mappers, and the Next.js frontend.
 */

export const SUBSET_A_UNSUPPORTED_UPLOAD_MESSAGE =
  "Only PDF, .txt, and Markdown files are supported";

export const InitSourceUploadItemSchema = z
  .object({
    attempt_id: z.uuid(),
    file_name: z.string().min(1).max(1024),
    declared_bytes: z.number().int().nonnegative(),
  })
  .strict();
export type InitSourceUploadItem = z.infer<typeof InitSourceUploadItemSchema>;

export const InitSourceUploadsBodySchema = z
  .object({
    files: z.array(InitSourceUploadItemSchema).min(1).max(300),
  })
  .strict();
export type ParsedInitSourceUploadsBody = z.output<typeof InitSourceUploadsBodySchema>;

export const UploadTargetSchema = z
  .object({
    url: z.url(),
    method: z.literal("PUT"),
    headers: z.record(z.string(), z.string()),
    expires_at: z.iso.datetime(),
  })
  .strict();
export type UploadTarget = z.infer<typeof UploadTargetSchema>;

export const InitSourceUploadResultSchema = z
  .object({
    attempt_id: z.uuid(),
    admitted: z.boolean(),
    source: SourceDtoSchema.optional(),
    upload: UploadTargetSchema.optional(),
    error: z.object({ code: z.string(), message: z.string() }).strict().optional(),
  })
  .strict();
export type InitSourceUploadResult = z.infer<typeof InitSourceUploadResultSchema>;

export const InitSourceUploadsResponseSchema = z
  .object({
    items: z.array(InitSourceUploadResultSchema),
  })
  .strict();
export type InitSourceUploadsResponse = z.infer<typeof InitSourceUploadsResponseSchema>;

export const CompleteSourceUploadBodySchema = z
  .object({
    attempt_id: z.uuid(),
  })
  .strict();
export type ParsedCompleteSourceUploadBody = z.output<typeof CompleteSourceUploadBodySchema>;

export const CreateCopiedTextBodySchema = z
  .object({
    attempt_id: z.uuid(),
    text: z.string(),
  })
  .strict();
export type ParsedCreateCopiedTextBody = z.output<typeof CreateCopiedTextBodySchema>;

export const SourceListResponseSchema = z
  .object({
    sources: z.array(SourceDtoSchema),
  })
  .strict();
export type SourceListResponse = z.infer<typeof SourceListResponseSchema>;

export const SourceResponseSchema = z
  .object({
    source: SourceDtoSchema,
  })
  .strict();
export type SourceResponse = z.infer<typeof SourceResponseSchema>;

export const SourceContentQuerySchema = z
  .object({
    chunk_id: z.string().optional(),
    cursor: z.string().optional(),
  })
  .strict();
export type ParsedSourceContentQuery = z.output<typeof SourceContentQuerySchema>;

export const InspectorPageDtoSchema = z
  .object({
    page_number: z.number().int().positive(),
    physical_page: z.number().int().positive().optional(),
    text: z.string(),
    dom_selector: z.string().optional(),
    start_ms: z.number().int().nonnegative().optional(),
    end_ms: z.number().int().nonnegative().optional(),
  })
  .strict();
export type InspectorPageDto = z.infer<typeof InspectorPageDtoSchema>;

export const InspectorHighlightDtoSchema = z
  .object({
    chunk_id: z.uuid(),
    page_number: z.number().int().positive(),
    start_offset: z.number().int().nonnegative().optional(),
    end_offset: z.number().int().nonnegative().optional(),
    start_ms: z.number().int().nonnegative().optional(),
    end_ms: z.number().int().nonnegative().optional(),
    display_time: z.string().optional(),
    selector: z.string().optional(),
  })
  .strict();
export type InspectorHighlightDto = z.infer<typeof InspectorHighlightDtoSchema>;

export const InspectorContentDtoSchema = z
  .object({
    source: z
      .object({
        id: z.uuid(),
        title: z.string(),
        media_type: z.string(),
        revision: z.number().int().positive(),
        page_count: z.number().int().nonnegative(),
        viewer_kind: ViewerKindSchema,
        link_kind: z.string().nullable(),
        external_url: z.string().nullable(),
        canonical_url: z.string().nullable(),
        last_synced_at: z.iso.datetime().nullable(),
        media_duration_ms: z.number().int().nonnegative().nullable(),
      })
      .strict(),
    pages: z.array(InspectorPageDtoSchema),
    chunks: z.array(UnifiedDocumentChunkSchema),
    highlight: InspectorHighlightDtoSchema.nullable(),
    next_cursor: z.string().nullable(),
    transcript: z.array(TranscriptSegmentViewSchema).optional(),
    player: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();
export type InspectorContentDto = z.infer<typeof InspectorContentDtoSchema>;

export const SourceMediaUrlResponseSchema = z
  .object({
    url: z.string().min(1),
  })
  .strict();
export type SourceMediaUrlResponse = z.infer<typeof SourceMediaUrlResponseSchema>;

export { ChunkLocatorSchema };
