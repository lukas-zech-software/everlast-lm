import { Inject, Injectable } from "@nestjs/common";
import type { EndpointResponse, MessageFeedbackBody } from "@everlast-lm/contracts";
import {
  deleteMessageFeedbackRecord,
  requireOwnAssistantMessage,
  upsertMessageFeedbackRecord,
  type Database,
} from "@everlast-lm/db";
import { DATABASE } from "../database/database.module.ts";

/**
 * Structured feedback (FR-GC-09; [018-curation-text-studio] T067): one record per user and assistant message;
 * re-rating replaces it, `DELETE` clears it. The message must be the caller's visible assistant message here.
 */
@Injectable()
export class FeedbackService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async rate(
    ownerId: string,
    notebookId: string,
    messageId: string,
    body: MessageFeedbackBody,
  ): Promise<EndpointResponse<"rateMessage">> {
    await requireOwnAssistantMessage(this.database, ownerId, notebookId, messageId);
    return {
      feedback: await upsertMessageFeedbackRecord(
        this.database,
        ownerId,
        notebookId,
        messageId,
        body,
      ),
    };
  }

  async clear(ownerId: string, notebookId: string, messageId: string): Promise<void> {
    await requireOwnAssistantMessage(this.database, ownerId, notebookId, messageId);
    await deleteMessageFeedbackRecord(this.database, ownerId, notebookId, messageId);
  }
}
