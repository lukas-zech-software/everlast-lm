import type { Pool } from "pg";
import type { ChatSearchHit, VisibleChatMessageDto } from "@everlast-lm/contracts";
import {
  clearThread,
  loadVisibleThread,
  projectVisibleMessages,
  searchThread,
  type StoredMessage,
} from "../chat-history.ts";
import { toVisibleChatMessageDto } from "./chat-mappers.ts";

/**
 * Typed chat repository facade (FR-PL-03, FR-GC-06): delegates transactional epoch & provenance projection
 * to `chat-history.ts` and returns contract-typed `VisibleChatMessageDto` arrays.
 */

export async function loadVisibleChatMessages(
  pool: Pool,
  ownerId: string,
  notebookId: string,
): Promise<VisibleChatMessageDto[]> {
  const visible = await loadVisibleThread(pool, ownerId, notebookId);
  return visible.map(toVisibleChatMessageDto);
}

export async function projectVisibleChatMessages(
  pool: Pool,
  notebookId: string,
  messages: StoredMessage[],
): Promise<VisibleChatMessageDto[]> {
  const visible = await projectVisibleMessages(pool, notebookId, messages);
  return visible.map(toVisibleChatMessageDto);
}

export async function clearNotebookChatThread(
  pool: Pool,
  ownerId: string,
  notebookId: string,
): Promise<{ cleared: true; generation_epoch: number }> {
  const result = await clearThread(pool, ownerId, notebookId);
  return { cleared: true, generation_epoch: result.generation_epoch };
}

export async function searchNotebookChatMessages(
  pool: Pool,
  ownerId: string,
  notebookId: string,
  query: string,
): Promise<ChatSearchHit[]> {
  return searchThread(pool, ownerId, notebookId, query);
}
