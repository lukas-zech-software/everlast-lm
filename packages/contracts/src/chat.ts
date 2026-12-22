import { z } from "zod";
import { ChunkLocatorSchema } from "./document-chunk.ts";
import { ErrorEnvelopeSchema } from "./errors.ts";
import { CitationStatusSchema } from "./source-import.ts";
import { CodeExecutionTraceSchema } from "./code-execution.ts";
import { countCodePoints } from "./text-limits.ts";

/**
 * Package 1.3 DTOs and Schemas (Grounded Chat & Citation Engine)
 * FR-GC-01, FR-GC-02, FR-GC-03, FR-GC-06, C-01, C-02
 */

export const ChatRoleSchema = z.enum(["user", "assistant"]);
export type ChatRole = z.infer<typeof ChatRoleSchema>;

export const CitationSchema = z
  .object({
    badge_number: z.number().int().positive("badge_number must be a positive integer"),
    source_id: z.uuid("source_id must be a valid UUID"),
    source_title: z.string().min(1, "source_title must be non-empty"),
    chunk_id: z.uuid("chunk_id must be a valid UUID"),
    snippet: z.string().min(1, "snippet must be non-empty"),
    locator: ChunkLocatorSchema,
  })
  .strict();
export type Citation = z.infer<typeof CitationSchema>;

export const UserMessageInputSchema = z
  .object({
    notebook_id: z.uuid("notebook_id must be a valid UUID"),
    message: z
      .string()
      .transform((val) => val.trim())
      .refine(
        (val) => {
          const codePoints = countCodePoints(val);
          return codePoints >= 1 && codePoints <= 10000;
        },
        {
          error:
            "message must be between 1 and 10,000 Unicode code points after outer whitespace trimming",
        },
      ),
    active_source_ids: z
      .array(z.uuid("active_source_id must be a valid UUID"))
      .min(1, "active_source_ids must contain at least one source UUID"),
  })
  .strict();
export type UserMessageInput = z.infer<typeof UserMessageInputSchema>;

export const ActiveSourceRevisionRecordSchema = z
  .object({
    source_id: z.uuid("source_id must be a valid UUID"),
    revision: z.number().int().positive("revision must be a positive integer"),
  })
  .strict();
export type ActiveSourceRevisionRecord = z.infer<typeof ActiveSourceRevisionRecordSchema>;

export const ChatMessageSchema = z
  .object({
    id: z.uuid("id must be a valid UUID"),
    thread_id: z.uuid("thread_id must be a valid UUID"),
    notebook_id: z.uuid("notebook_id must be a valid UUID"),
    user_id: z.string().min(1, "user_id must be non-empty"),
    role: ChatRoleSchema,
    content: z.string(),
    active_source_revisions_snapshot: z.array(ActiveSourceRevisionRecordSchema),
    citations: z.array(CitationSchema).optional().default([]),
    /** FR-GC-08 (specs/010): ordered execution attempts; absent/null for legacy and clarification-only messages. */
    code_execution_trace: CodeExecutionTraceSchema.nullable().optional(),
    created_at: z.iso.datetime("created_at must be a valid ISO datetime"),
  })
  .strict();
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatThreadSchema = z
  .object({
    id: z.uuid("id must be a valid UUID"),
    notebook_id: z.uuid("notebook_id must be a valid UUID"),
    user_id: z.string().min(1, "user_id must be non-empty"),
    generation_epoch: z
      .number()
      .int()
      .nonnegative("generation_epoch must be a non-negative integer"),
    created_at: z.iso.datetime("created_at must be a valid ISO datetime"),
    updated_at: z.iso.datetime("updated_at must be a valid ISO datetime"),
  })
  .strict();
export type ChatThread = z.infer<typeof ChatThreadSchema>;

/**
 * Grounded Chat & Citation HTTP/SSE contracts (FR-GC-01, FR-GC-02, FR-GC-03, FR-GC-06, C-01, C-02).
 */

export const MAX_CHAT_MESSAGE_CODE_POINTS = 10_000;
export const MAX_CHAT_SEARCH_CODE_POINTS = 1_000;

/** Feedback enums (FR-GC-09); defined here so chat history can carry the caller's rating without a cycle. */
export const FeedbackRatingSchema = z.enum(["up", "down"]);
export const FeedbackCategorySchema = z.enum([
  "hallucination",
  "wrong_citation",
  "incomplete",
  "other",
]);
export type FeedbackRating = z.infer<typeof FeedbackRatingSchema>;
export type FeedbackCategory = z.infer<typeof FeedbackCategorySchema>;

/** The caller's rating as chat history shows it (FR-GC-09). */
export const MessageFeedbackSummarySchema = z
  .object({ rating: FeedbackRatingSchema, category: FeedbackCategorySchema.nullable() })
  .strict();
export type MessageFeedbackSummary = z.infer<typeof MessageFeedbackSummarySchema>;

export const ChatMessageKindSchema = z.enum(["question", "answer", "refusal", "clarification"]);
export type ChatMessageKind = z.infer<typeof ChatMessageKindSchema>;

export const HydratedCitationDtoSchema = z
  .object({
    badge_number: z.number().int().positive(),
    source_id: z.uuid(),
    chunk_id: z.uuid(),
    status: CitationStatusSchema,
    source_title: z.string().nullable(),
    source_media_type: z.string().nullable(),
    snippet: z.string().nullable(),
    locator: ChunkLocatorSchema.nullable(),
  })
  .strict();
export type HydratedCitationDto = z.infer<typeof HydratedCitationDtoSchema>;

export const VisibleChatMessageSchema = z
  .object({
    id: z.uuid(),
    turn_id: z.uuid(),
    role: z.enum(["user", "assistant"]),
    kind: ChatMessageKindSchema,
    content: z.string().nullable(),
    unavailable_reason: z.literal("source_deleted").nullable(),
    citations: z.array(HydratedCitationDtoSchema),
    code_execution_trace: CodeExecutionTraceSchema.nullable(),
    created_at: z.iso.datetime(),
    /** The caller's rating of an assistant message in chat history (FR-GC-09); omitted on turn events. */
    feedback: MessageFeedbackSummarySchema.nullable().optional(),
  })
  .strict();
export type VisibleChatMessageDto = z.infer<typeof VisibleChatMessageSchema>;

export const ChatHistoryResponseSchema = z
  .object({
    messages: z.array(VisibleChatMessageSchema),
  })
  .strict();
export type ChatHistoryResponse = z.infer<typeof ChatHistoryResponseSchema>;

export const ClearChatResponseSchema = z
  .object({
    cleared: z.literal(true),
    generation_epoch: z.number().int().nonnegative(),
  })
  .strict();
export type ClearChatResponse = z.infer<typeof ClearChatResponseSchema>;

export const ChatSearchQuerySchema = z
  .object({
    q: z
      .string()
      .refine((v) => countCodePoints(v.trim()) <= MAX_CHAT_SEARCH_CODE_POINTS, {
        error: `Search term must be at most ${MAX_CHAT_SEARCH_CODE_POINTS} Unicode code points`,
      })
      .optional(),
  })
  .strict();
export type ParsedChatSearchQuery = z.output<typeof ChatSearchQuerySchema>;

export const ChatSearchHitSchema = z
  .object({
    message_id: z.uuid(),
    role: z.string(),
    excerpt: z.string(),
  })
  .strict();
export type ChatSearchHit = z.infer<typeof ChatSearchHitSchema>;

export const ChatSearchResponseSchema = z
  .object({
    results: z.array(ChatSearchHitSchema),
  })
  .strict();
export type ChatSearchResponse = z.infer<typeof ChatSearchResponseSchema>;

export const ChatTurnRequestSchema = z
  .object({
    message: z
      .string()
      .transform((val) => val.trim())
      .refine(
        (val) => {
          const cp = countCodePoints(val);
          return cp >= 1 && cp <= MAX_CHAT_MESSAGE_CODE_POINTS;
        },
        {
          error: `message must be between 1 and ${MAX_CHAT_MESSAGE_CODE_POINTS} Unicode code points after trimming`,
        },
      ),
    active_source_ids: z.array(z.string()).min(1),
    request_id: z.uuid(),
  })
  .strict();
export type ParsedChatTurnRequest = z.output<typeof ChatTurnRequestSchema>;
export type ChatTurnRequestInput = z.input<typeof ChatTurnRequestSchema>;

export const ChatTurnStatusEventSchema = z
  .object({
    phase: z.string(),
    execution_id: z.string().optional(),
    attempt: z.number().int().positive().optional(),
  })
  .strict();
export type ChatTurnStatusEvent = z.infer<typeof ChatTurnStatusEventSchema>;

export const ChatTurnFinalEventSchema = z
  .object({
    messages: z.array(VisibleChatMessageSchema),
    replayed: z.boolean(),
  })
  .strict();
export type ChatTurnFinalEvent = z.infer<typeof ChatTurnFinalEventSchema>;

export const ChatTurnErrorEventSchema = ErrorEnvelopeSchema;
export type ChatTurnErrorEvent = z.infer<typeof ChatTurnErrorEventSchema>;
