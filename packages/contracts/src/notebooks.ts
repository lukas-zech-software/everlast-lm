import { z } from "zod";
import { countCodePoints, DEFAULT_NOTEBOOK_TITLE } from "./text-limits.ts";
import { NotebookWorkspaceMetadataSchema } from "./preferences.ts";
import { NotebookCoreDtoSchema, UUID_V4_REGEX } from "./workspace.ts";

/**
 * Notebook HTTP contracts of the v4.5 backend (FR-WM-01, FR-WM-04, FR-WM-07; specs/016 contracts/http-api.md).
 * Request schemas are strict; titles are trimmed and limited to 1–100 Unicode code points without truncation.
 */

export const MAX_NOTEBOOK_TITLE_CODE_POINTS = 100;

/** A submitted title after trimming: 1–100 code points (FR-WM-01). */
export const NotebookTitleInputSchema = z
  .string()
  .trim()
  .refine((title) => countCodePoints(title) >= 1, { error: "Title cannot be empty" })
  .refine((title) => countCodePoints(title) <= MAX_NOTEBOOK_TITLE_CODE_POINTS, {
    error: `Title cannot be longer than ${MAX_NOTEBOOK_TITLE_CODE_POINTS} characters`,
  });

/** `POST /api/notebooks`: a missing or whitespace-only title becomes the default title. */
export const CreateNotebookBodySchema = z
  .object({
    title: z
      .string()
      .trim()
      .optional()
      .transform((title) => (title === undefined || title === "" ? DEFAULT_NOTEBOOK_TITLE : title))
      .pipe(NotebookTitleInputSchema),
  })
  .strict();

export type CreateNotebookBody = z.input<typeof CreateNotebookBodySchema>;
/** The body after validation: trimmed title, default applied. */
export type ParsedCreateNotebookBody = z.output<typeof CreateNotebookBodySchema>;

/** `PATCH /api/notebooks/{notebookId}`. */
export const RenameNotebookBodySchema = z.object({ title: NotebookTitleInputSchema }).strict();

export type RenameNotebookBody = z.input<typeof RenameNotebookBodySchema>;
export type ParsedRenameNotebookBody = z.output<typeof RenameNotebookBodySchema>;

/**
 * `Idempotency-Key` header of `POST /api/notebooks`: a UUID, as in v4.0 (`notebook_create_requests.idempotency_key`
 * is a `UUID` column and 4.5.1 adds no migration; specs/016 implementation decision I1).
 */
export const IdempotencyKeySchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Idempotency-Key must be a UUID",
  );

/**
 * A notebook as every notebook response returns it (FR-WM-01..03; [018-curation-text-studio] T079): core fields
 * plus the caller's workspace metadata (icon, `Ready` source count, pin, last opened).
 */
export const NotebookDtoSchema = NotebookCoreDtoSchema.extend(
  NotebookWorkspaceMetadataSchema.shape,
).strict();
export type NotebookDto = z.infer<typeof NotebookDtoSchema>;

export const NotebookResponseSchema = z.object({ notebook: NotebookDtoSchema }).strict();

export type NotebookResponse = z.infer<typeof NotebookResponseSchema>;

export const NotebookListResponseSchema = z
  .object({
    notebooks: z.array(NotebookDtoSchema),
    notebooks_used: z.number().int().nonnegative(),
    notebook_limit: z.number().int().positive(),
  })
  .strict();

export type NotebookListResponse = z.infer<typeof NotebookListResponseSchema>;

/** Server-authoritative quota (FR-WM-07): Uploading, Processing and Ready occupy a source slot; Failed does not. */
export const NotebookQuotaSchema = z
  .object({
    notebooks_used: z.number().int().nonnegative(),
    notebook_limit: z.number().int().positive(),
    sources_used: z.number().int().nonnegative(),
    source_limit: z.number().int().positive(),
    max_source_bytes: z.number().int().positive(),
    max_source_words: z.number().int().positive(),
  })
  .strict();

export type NotebookQuota = z.infer<typeof NotebookQuotaSchema>;

export const NotebookDetailResponseSchema = z
  .object({ notebook: NotebookDtoSchema, quota: NotebookQuotaSchema })
  .strict();

export type NotebookDetailResponse = z.infer<typeof NotebookDetailResponseSchema>;

export const DeletionStatusSchema = z.enum(["Pending", "Running", "Purged"]);

export type DeletionStatus = z.infer<typeof DeletionStatusSchema>;

export const NotebookDeletionSchema = z
  .object({
    deletion_id: z.string().regex(UUID_V4_REGEX, "deletion_id must be a valid UUID v4"),
    status: DeletionStatusSchema,
  })
  .strict();

export type NotebookDeletion = z.infer<typeof NotebookDeletionSchema>;
