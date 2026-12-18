import { z } from "zod";
import { SourceRevisionPairSchema } from "./scoped-context.ts";
import { countCodePoints } from "./text-limits.ts";
import { FeedbackCategorySchema, FeedbackRatingSchema } from "./chat.ts";

const uuid = z.uuid();
const codePoints = (value: string) => countCodePoints(value.trim());
const trimmedText = (min: number, max: number, label: string) =>
  z
    .string()
    .transform((value) => value.trim())
    .refine(
      (value) => codePoints(value) >= min && codePoints(value) <= max,
      `${label} must contain ${min}–${max} Unicode code points after trimming`,
    );

export const NotebookSourceSelectionSchema = z
  .object({
    id: uuid,
    notebook_id: uuid,
    title: z.string().min(1),
    media_type: z.enum([
      "application/pdf",
      "text/plain",
      "text/markdown",
      "copied_text",
      "note_markdown",
    ]),
    status: z.enum(["Uploading", "Processing", "Ready", "Failed"]),
    revision_id: z.number().int().positive(),
  })
  .strict();
export type NotebookSourceSelection = z.infer<typeof NotebookSourceSelectionSchema>;

export const StarterPromptSchema = trimmedText(1, 120, "starter prompt");
export const FollowUpSuggestionSchema = trimmedText(1, 100, "follow-up suggestion");

export const NotebookOverviewSchema = z
  .object({
    notebook_id: uuid,
    source_revisions: z.array(SourceRevisionPairSchema).min(1),
    authorization_key: z.string().min(1),
    output_language: z.string().min(2),
    generation_parameters: z.record(z.string(), z.unknown()),
    cache_key: z.string().min(1),
    overview_md: z.string().trim().min(1),
    starter_prompts: z.array(StarterPromptSchema).max(5),
    supporting_chunk_ids: z.array(uuid).min(1),
    generated_at: z.iso.datetime(),
  })
  .strict();
export type NotebookOverview = z.infer<typeof NotebookOverviewSchema>;

/** One follow-up chip and the chunks it can be answered from (FR-GC-05, FR-008, C-02). */
export const FollowUpChipSchema = z
  .object({
    text: FollowUpSuggestionSchema,
    supporting_chunk_ids: z.array(uuid).min(1),
  })
  .strict();
export type FollowUpChip = z.infer<typeof FollowUpChipSchema>;

export const FollowUpSuggestionsSchema = z
  .object({
    suggested_followups: z.array(FollowUpChipSchema).max(3),
    source_revisions: z.array(SourceRevisionPairSchema).min(1),
    output_language: z.string().min(2).max(35),
    generated_at: z.iso.datetime(),
  })
  .strict()
  .superRefine((result, ctx) => {
    const unique = new Set(result.suggested_followups.map((chip) => chip.text.toLocaleLowerCase()));
    if (unique.size !== result.suggested_followups.length)
      ctx.addIssue({
        code: "custom",
        path: ["suggested_followups"],
        message: "follow-up suggestions must be unique",
      });
  });
export type FollowUpSuggestions = z.infer<typeof FollowUpSuggestionsSchema>;

/**
 * Raw structured-model outputs (FR-SI-02, FR-GC-04/05): shape only. Limits, support IDs and C-02 scope are
 * validated by the generation pipelines before anything is stored or shown.
 */
export const OverviewGenerationSchema = z
  .object({
    overview_md: z.string().min(1),
    starter_prompts: z.array(StarterPromptSchema).max(5),
    supporting_chunk_ids: z.array(uuid).min(1),
  })
  .strict();
export const FollowUpGenerationSchema = z
  .object({
    suggested_followups: z
      .array(
        z.object({ text: FollowUpSuggestionSchema, supporting_chunk_ids: z.array(uuid) }).strict(),
      )
      .max(3),
  })
  .strict();

export const PersistedMessageFollowUpsSchema = z
  .object({
    notebook_id: uuid,
    user_id: z.string().min(1),
    message_id: uuid,
    suggestions: FollowUpSuggestionsSchema,
  })
  .strict();
export type PersistedMessageFollowUps = z.infer<typeof PersistedMessageFollowUpsSchema>;

export const ChatStyleSchema = z.enum(["default", "learning_guide", "analyst", "custom"]);
export const ResponseLengthSchema = z.enum(["default", "longer", "shorter"]);
export type ChatStyle = z.infer<typeof ChatStyleSchema>;
export type ResponseLength = z.infer<typeof ResponseLengthSchema>;
export const ChatConfigurationSchema = z
  .object({
    style: ChatStyleSchema.default("default"),
    custom_instructions: z
      .string()
      .transform((value) => value.trim())
      .optional(),
    response_length: ResponseLengthSchema.default("default"),
  })
  .strict()
  .superRefine((config, ctx) => {
    if (config.style === "custom") {
      const length = codePoints(config.custom_instructions ?? "");
      if (length < 1 || length > 5000) {
        ctx.addIssue({
          code: "custom",
          path: ["custom_instructions"],
          message: "custom instructions must contain 1–5,000 Unicode code points after trimming",
        });
      }
    } else if (config.custom_instructions !== undefined && config.custom_instructions !== "") {
      ctx.addIssue({
        code: "custom",
        path: ["custom_instructions"],
        message: "custom instructions are allowed only with custom style",
      });
    }
  });
export type ChatConfiguration = z.infer<typeof ChatConfigurationSchema>;

export {
  FeedbackCategorySchema,
  FeedbackRatingSchema,
  type FeedbackCategory,
  type FeedbackRating,
} from "./chat.ts";
const MessageFeedbackBaseSchema = z
  .object({
    message_id: uuid,
    rating: FeedbackRatingSchema,
    category: FeedbackCategorySchema.optional(),
    comment: trimmedText(0, 1000, "feedback comment").optional(),
  })
  .strict();

function validateFeedback(
  feedback: z.infer<typeof MessageFeedbackBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if (feedback.rating === "down" && !feedback.category) {
    ctx.addIssue({
      code: "custom",
      path: ["category"],
      message: "negative feedback requires a category",
    });
  }
  if (feedback.rating === "up" && feedback.category) {
    ctx.addIssue({
      code: "custom",
      path: ["category"],
      message: "positive feedback cannot include a negative category",
    });
  }
}

export const MessageFeedbackInputSchema = MessageFeedbackBaseSchema.superRefine(validateFeedback);
export type MessageFeedbackInput = z.infer<typeof MessageFeedbackInputSchema>;

export const MessageFeedbackSchema = MessageFeedbackBaseSchema.extend({
  notebook_id: uuid,
  user_id: z.string().min(1),
  created_at: z.iso.datetime(),
})
  .strict()
  .superRefine(validateFeedback);
export type MessageFeedback = z.infer<typeof MessageFeedbackSchema>;

// FR-GC-09 / FR-NM-02: the one shared save-note contract is defined in Package 2.3 and re-exported here.
export {
  SaveResponseNoteRequestSchema,
  SavedResponseNoteSchema,
  SaveResponseNoteResponseSchema,
  type SaveResponseNoteRequest,
  type SavedResponseNote,
  type SaveResponseNoteResponse,
} from "./notes.ts";

// ---- HTTP contracts of package 4.5.3 (specs/018 contracts/http-api.md; FR-GC-04/05/07/09, C-02) -----------------

/** Scoped requests (overview, follow-ups, suggestions): an empty scope answers `400 EmptyScope` first (C-02). */
export const ActiveSourceScopeBodySchema = z
  .object({
    active_source_ids: z
      .array(uuid)
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length, "active_source_ids must be unique"),
  })
  .strict();
export type ActiveSourceScopeBody = z.output<typeof ActiveSourceScopeBodySchema>;

export const NotebookOverviewDtoSchema = z
  .object({
    overview_md: z.string().trim().min(1),
    starter_prompts: z.array(StarterPromptSchema).min(3).max(5),
    supporting_chunk_ids: z.array(uuid).min(1),
    source_revisions: z.array(SourceRevisionPairSchema).min(1),
    output_language: z.string().min(2).max(35),
    generated_at: z.iso.datetime(),
  })
  .strict();
export type NotebookOverviewDto = z.infer<typeof NotebookOverviewDtoSchema>;

export const NotebookOverviewResponseSchema = z
  .object({ overview: NotebookOverviewDtoSchema })
  .strict();

/** `PATCH .../chat/configuration`: a rejected save leaves the stored configuration unchanged (FR-GC-07). */
export const ChatConfigurationBodySchema = ChatConfigurationSchema;
export type ChatConfigurationBody = z.input<typeof ChatConfigurationBodySchema>;
export type ParsedChatConfigurationBody = z.output<typeof ChatConfigurationBodySchema>;

export const ChatConfigurationDtoSchema = z
  .object({
    style: ChatStyleSchema,
    custom_instructions: z.string().nullable(),
    response_length: ResponseLengthSchema,
  })
  .strict();
export type ChatConfigurationDto = z.infer<typeof ChatConfigurationDtoSchema>;

export const ChatConfigurationResponseSchema = z
  .object({ configuration: ChatConfigurationDtoSchema })
  .strict();

/** Chips whose support lies outside the current scope are dropped before the response (C-02). */
export const FollowUpsResponseSchema = z
  .object({ follow_ups: z.array(FollowUpChipSchema).max(3) })
  .strict();
export type FollowUpsResponse = z.infer<typeof FollowUpsResponseSchema>;

/** `POST .../chat/messages/:messageId/feedback`: re-rating replaces the caller's record (FR-GC-09). */
export const MessageFeedbackBodySchema = MessageFeedbackBaseSchema.omit({ message_id: true })
  .strict()
  .superRefine((body, ctx) => validateFeedback({ ...body, message_id: "" }, ctx));
export type MessageFeedbackBody = z.output<typeof MessageFeedbackBodySchema>;

export { MessageFeedbackSummarySchema, type MessageFeedbackSummary } from "./chat.ts";

export const MessageFeedbackDtoSchema = z
  .object({
    message_id: uuid,
    rating: FeedbackRatingSchema,
    category: FeedbackCategorySchema.nullable(),
    comment: z.string().nullable(),
    updated_at: z.iso.datetime(),
  })
  .strict();
export type MessageFeedbackDto = z.infer<typeof MessageFeedbackDtoSchema>;

export const MessageFeedbackResponseSchema = z
  .object({ feedback: MessageFeedbackDtoSchema })
  .strict();
