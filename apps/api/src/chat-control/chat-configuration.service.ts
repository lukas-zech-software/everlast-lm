import { Inject, Injectable } from "@nestjs/common";
import type { EndpointResponse, ParsedChatConfigurationBody } from "@everlast-lm/contracts";
import {
  getChatConfigurationRecord,
  saveChatConfigurationRecord,
  type Database,
} from "@everlast-lm/db";
import { DATABASE } from "../database/database.module.ts";

/**
 * Chat configuration (FR-GC-07; [018-curation-text-studio] T067). Simple CRUD rationale: a single-row read/upsert
 * per (notebook, user) behind the ownership guard; validation lives in the contract schema, so a rejected save never
 * reaches the store and the previous row stays unchanged.
 */
@Injectable()
export class ChatConfigurationService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async get(
    ownerId: string,
    notebookId: string,
  ): Promise<EndpointResponse<"getChatConfiguration">> {
    return {
      configuration: await getChatConfigurationRecord(this.database, ownerId, notebookId),
    };
  }

  async patch(
    ownerId: string,
    notebookId: string,
    body: ParsedChatConfigurationBody,
  ): Promise<EndpointResponse<"patchChatConfiguration">> {
    return {
      configuration: await saveChatConfigurationRecord(this.database, ownerId, notebookId, body),
    };
  }
}
