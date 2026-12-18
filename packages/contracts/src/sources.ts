import { z } from "zod";
import { UnifiedDocumentChunkSchema, ChunkLocatorSchema } from "./document-chunk.ts";
import { SourceDtoSchema } from "./package-v1-2.ts";
import { TranscriptSegmentViewSchema, ViewerKindSchema } from "./package-v3-1.ts";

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
