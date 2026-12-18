import {
  ChatConfigurationDtoSchema,
  FeedbackCategorySchema,
  FollowUpChipSchema,
  NotebookOverviewDtoSchema,
  SourceRevisionPairSchema,
  type ChatConfigurationDto,
  type FollowUpChip,
  type MessageFeedbackDto,
  type MessageFeedbackSummary,
  type NotebookOverviewDto,
  type SourceRevisionPair,
} from "@everlast-lm/contracts";
import type { Selectable } from "kysely";
import type {
  ChatConfigurations,
  MessageFeedback,
  MessageFollowups,
  NotebookOverviews,
} from "../generated/db.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Typed row → contract DTO mappers for the chat-control tables (FR-GC-04/05/07/09, FR-PL-03;
 * [018-curation-text-studio] T066). JSONB columns are parsed with the contract schemas, never cast.
 */

export const DEFAULT_CHAT_CONFIGURATION: ChatConfigurationDto = {
  style: "default",
  custom_instructions: null,
  response_length: "default",
};

export function toChatConfigurationDto(row: Selectable<ChatConfigurations>): ChatConfigurationDto {
  return ChatConfigurationDtoSchema.parse({
    style: row.style,
    custom_instructions: row.custom_instructions,
    response_length: row.response_length,
  });
}

const FeedbackCategoryOrNull = FeedbackCategorySchema.nullable();

export function toMessageFeedbackDto(row: Selectable<MessageFeedback>): MessageFeedbackDto {
  return {
    message_id: row.message_id,
    rating: row.rating === "down" ? "down" : "up",
    category: FeedbackCategoryOrNull.parse(row.category),
    comment: row.comment,
    updated_at: formatTimestamp(row.updated_at),
  };
}

export function toMessageFeedbackSummary(
  row: Pick<Selectable<MessageFeedback>, "rating" | "category">,
): MessageFeedbackSummary {
  return {
    rating: row.rating === "down" ? "down" : "up",
    category: FeedbackCategoryOrNull.parse(row.category),
  };
}

export interface StoredFollowUps {
  source_revisions: SourceRevisionPair[];
  output_language: string;
  follow_ups: FollowUpChip[];
  generated_at: string;
}

export function toStoredFollowUps(row: Selectable<MessageFollowups>): StoredFollowUps {
  return {
    source_revisions: SourceRevisionPairSchema.array().parse(row.source_revisions),
    output_language: row.output_language,
    follow_ups: FollowUpChipSchema.array().parse(row.followups),
    generated_at: formatTimestamp(row.generated_at),
  };
}

export function toNotebookOverviewDto(row: Selectable<NotebookOverviews>): NotebookOverviewDto {
  return NotebookOverviewDtoSchema.parse({
    overview_md: row.overview_md,
    starter_prompts: row.starter_prompts,
    supporting_chunk_ids: row.supporting_chunk_ids,
    source_revisions: row.source_revisions,
    output_language: row.output_language,
    generated_at: formatTimestamp(row.generated_at),
  });
}
