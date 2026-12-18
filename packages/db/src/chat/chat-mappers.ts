import type { Selectable } from "kysely";
import {
  ChatMessageKindSchema,
  type HydratedCitationDto,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import type { HydratedCitation, VisibleMessage } from "../chat-history.ts";
import type { ChatMessages } from "../generated/db.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Typed chat mappers (FR-PL-03, FR-GC-01, FR-GC-02, FR-GC-06): projects `VisibleMessage` & Kysely
 * `ChatMessages` into strict contract `VisibleChatMessageDto`.
 */

export type KyselyChatMessageRow = Pick<
  Selectable<ChatMessages>,
  "id" | "turn_id" | "role" | "kind" | "content" | "created_at"
>;

export function toHydratedCitationDto(citation: HydratedCitation): HydratedCitationDto {
  return {
    badge_number: citation.badge_number,
    source_id: citation.source_id,
    chunk_id: citation.chunk_id,
    status: citation.status,
    source_title: citation.source_title,
    source_media_type: citation.source_media_type,
    snippet: citation.snippet,
    locator: citation.locator,
  };
}

export function toVisibleChatMessageDto(message: VisibleMessage): VisibleChatMessageDto {
  return {
    id: message.id,
    turn_id: message.turn_id,
    role: message.role,
    kind: ChatMessageKindSchema.parse(message.kind),
    content: message.content,
    unavailable_reason: message.unavailable_reason,
    citations: message.citations.map(toHydratedCitationDto),
    code_execution_trace: message.code_execution_trace,
    created_at: message.created_at,
  };
}

export function formatChatTimestamp(row: Pick<KyselyChatMessageRow, "created_at">): string {
  return formatTimestamp(row.created_at);
}
