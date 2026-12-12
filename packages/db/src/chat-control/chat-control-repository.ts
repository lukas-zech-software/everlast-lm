import { sql } from "kysely";
import {
  CurationError,
  type ChatConfigurationDto,
  type FollowUpChip,
  type MessageFeedbackBody,
  type MessageFeedbackDto,
  type MessageFeedbackSummary,
  type NotebookOverviewDto,
  type ParsedChatConfigurationBody,
  type SourceRevisionPair,
} from "@everlast-lm/contracts";
import { createDatabase, type Database, type DatabaseTransaction } from "../kysely.ts";
import type { Pool } from "pg";
import type { ScopeSnapshot } from "../scope-guard.ts";
import { listSnapshotChunks } from "../scoped-context.ts";
import { isUuid } from "../notebooks.ts";
import {
  DEFAULT_CHAT_CONFIGURATION,
  toChatConfigurationDto,
  toMessageFeedbackDto,
  toMessageFeedbackSummary,
  toNotebookOverviewDto,
  toStoredFollowUps,
  type StoredFollowUps,
} from "./chat-control-mappers.ts";

/**
 * Chat-control persistence over the recreated `0015` tables (FR-GC-04/05/07/09, C-02; [018-curation-text-studio]
 * T066). Explicit Kysely executor, one statement per operation; services own validation and generation.
 */

type Executor = Database | DatabaseTransaction;

// ---- Assistant messages (FR-GC-05, FR-GC-09) ------------------------------------------------------------------

export interface OwnAssistantMessage {
  id: string;
  content: string;
  kind: string;
  provenance: SourceRevisionPair[];
  cited_chunk_ids: string[];
}

/** The caller's visible assistant message in this notebook; anything else answers `404 MessageNotFound`. */
export async function requireOwnAssistantMessage(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageId: string,
): Promise<OwnAssistantMessage> {
  const notFound = () => new CurationError("MessageNotFound", "Message not found");
  if (!isUuid(messageId)) throw notFound();
  const row = await db
    .selectFrom("chat_messages as m")
    .innerJoin("chat_threads as t", "t.id", "m.thread_id")
    .select(["m.id", "m.content", "m.kind", "m.provenance", "m.citations"])
    .where("m.id", "=", messageId)
    .where("m.notebook_id", "=", notebookId)
    .where("m.user_id", "=", ownerId)
    .where("m.role", "=", "assistant")
    .whereRef("m.generation_epoch", "=", "t.generation_epoch")
    .executeTakeFirst();
  if (!row) throw notFound();
  const provenance = Array.isArray(row.provenance) ? (row.provenance as SourceRevisionPair[]) : [];
  const citations = Array.isArray(row.citations)
    ? (row.citations as Array<{ chunk_id?: unknown }>)
    : [];
  return {
    id: row.id,
    content: row.content,
    kind: row.kind,
    provenance,
    cited_chunk_ids: citations
      .map((c) => c.chunk_id)
      .filter((id): id is string => typeof id === "string"),
  };
}

// ---- Chat configuration (FR-GC-07) -----------------------------------------------------------------------------

export async function getChatConfigurationRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
): Promise<ChatConfigurationDto> {
  const row = await db
    .selectFrom("chat_configurations")
    .selectAll()
    .where("notebook_id", "=", notebookId)
    .where("user_id", "=", ownerId)
    .executeTakeFirst();
  return row ? toChatConfigurationDto(row) : DEFAULT_CHAT_CONFIGURATION;
}

export async function saveChatConfigurationRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  config: ParsedChatConfigurationBody,
): Promise<ChatConfigurationDto> {
  const custom = config.style === "custom" ? (config.custom_instructions ?? null) : null;
  const row = await db
    .insertInto("chat_configurations")
    .values({
      notebook_id: notebookId,
      user_id: ownerId,
      style: config.style,
      custom_instructions: custom,
      response_length: config.response_length,
    })
    .onConflict((oc) =>
      oc.columns(["notebook_id", "user_id"]).doUpdateSet({
        style: config.style,
        custom_instructions: custom,
        response_length: config.response_length,
        updated_at: sql<Date>`now()`,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return toChatConfigurationDto(row);
}

// ---- Feedback (FR-GC-09) ---------------------------------------------------------------------------------------

export async function upsertMessageFeedbackRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageId: string,
  body: MessageFeedbackBody,
): Promise<MessageFeedbackDto> {
  const values = {
    rating: body.rating,
    category: body.rating === "down" ? (body.category ?? null) : null,
    comment: body.comment === undefined || body.comment === "" ? null : body.comment,
  };
  const row = await db
    .insertInto("message_feedback")
    .values({ notebook_id: notebookId, user_id: ownerId, message_id: messageId, ...values })
    .onConflict((oc) =>
      oc
        .columns(["notebook_id", "user_id", "message_id"])
        .doUpdateSet({ ...values, updated_at: sql<Date>`now()` }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return toMessageFeedbackDto(row);
}

export async function deleteMessageFeedbackRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageId: string,
): Promise<boolean> {
  const result = await db
    .deleteFrom("message_feedback")
    .where("notebook_id", "=", notebookId)
    .where("user_id", "=", ownerId)
    .where("message_id", "=", messageId)
    .executeTakeFirst();
  return Number(result.numDeletedRows) > 0;
}

/** The caller's ratings for these messages (chat history projection). */
export async function listMessageFeedbackSummaries(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageIds: readonly string[],
): Promise<Map<string, MessageFeedbackSummary>> {
  if (messageIds.length === 0) return new Map();
  const rows = await db
    .selectFrom("message_feedback")
    .select(["message_id", "rating", "category"])
    .where("notebook_id", "=", notebookId)
    .where("user_id", "=", ownerId)
    .where("message_id", "in", [...messageIds])
    .execute();
  return new Map(rows.map((r) => [r.message_id, toMessageFeedbackSummary(r)]));
}

// ---- Follow-ups (FR-GC-05) -------------------------------------------------------------------------------------

export async function getMessageFollowUpsRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageId: string,
  outputLanguage: string,
): Promise<StoredFollowUps | null> {
  const row = await db
    .selectFrom("message_followups")
    .selectAll()
    .where("notebook_id", "=", notebookId)
    .where("user_id", "=", ownerId)
    .where("message_id", "=", messageId)
    .where("output_language", "=", outputLanguage)
    .executeTakeFirst();
  return row ? toStoredFollowUps(row) : null;
}

export async function saveMessageFollowUpsRecord(
  db: Executor,
  input: {
    ownerId: string;
    notebookId: string;
    messageId: string;
    outputLanguage: string;
    sourceRevisions: SourceRevisionPair[];
    followUps: FollowUpChip[];
  },
): Promise<StoredFollowUps> {
  const row = await db
    .insertInto("message_followups")
    .values({
      notebook_id: input.notebookId,
      user_id: input.ownerId,
      message_id: input.messageId,
      output_language: input.outputLanguage,
      source_revisions: JSON.stringify(input.sourceRevisions),
      followups: JSON.stringify(input.followUps),
      generated_at: sql<Date>`now()`,
    })
    .onConflict((oc) =>
      oc.columns(["notebook_id", "user_id", "message_id", "output_language"]).doUpdateSet({
        source_revisions: JSON.stringify(input.sourceRevisions),
        followups: JSON.stringify(input.followUps),
        generated_at: sql<Date>`now()`,
        updated_at: sql<Date>`now()`,
      }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return toStoredFollowUps(row);
}

// ---- Overviews (FR-GC-04) --------------------------------------------------------------------------------------

/** The cached overview for this cache key, served only to the authorization key it was generated for. */
export async function getNotebookOverviewRecord(
  db: Executor,
  cacheKey: string,
  authorizationKey: string,
): Promise<NotebookOverviewDto | null> {
  const row = await db
    .selectFrom("notebook_overviews")
    .selectAll()
    .where("cache_key", "=", cacheKey)
    .where("authorization_key", "=", authorizationKey)
    .executeTakeFirst();
  return row ? toNotebookOverviewDto(row) : null;
}

export async function saveNotebookOverviewRecord(
  db: Executor,
  input: {
    cacheKey: string;
    notebookId: string;
    authorizationKey: string;
    generationParameters: Record<string, unknown>;
    overview: Omit<NotebookOverviewDto, "generated_at">;
  },
): Promise<NotebookOverviewDto> {
  const values = {
    notebook_id: input.notebookId,
    authorization_key: input.authorizationKey,
    output_language: input.overview.output_language,
    source_revisions: JSON.stringify(input.overview.source_revisions),
    generation_parameters: JSON.stringify(input.generationParameters),
    overview_md: input.overview.overview_md,
    starter_prompts: JSON.stringify(input.overview.starter_prompts),
    supporting_chunk_ids: JSON.stringify(input.overview.supporting_chunk_ids),
    generated_at: sql<Date>`now()`,
  };
  const row = await db
    .insertInto("notebook_overviews")
    .values({ cache_key: input.cacheKey, ...values })
    .onConflict((oc) =>
      oc.column("cache_key").doUpdateSet({ ...values, updated_at: sql<Date>`now()` }),
    )
    .returningAll()
    .executeTakeFirstOrThrow();
  return toNotebookOverviewDto(row);
}

// ---- Scope material for structured generation (FR-GC-04/05, C-02, D12) ----------------------------------------

export interface ScopeMaterial {
  source_id: string;
  revision: number;
  title: string;
  word_count: number;
  chunks: Array<{ chunk_id: string; text: string; source_id: string; revision: number }>;
}

/** The snapshot's sources with up to `perSource` original chunks each, read hard-filtered by `(source, revision)`. */
export async function listScopeMaterial(
  pool: Pool,
  snapshot: ScopeSnapshot,
  perSource: number,
): Promise<ScopeMaterial[]> {
  const ids = snapshot.sources.map((p) => p.source_id);
  const [chunks, meta] = await Promise.all([
    listSnapshotChunks(pool, snapshot, perSource * ids.length),
    createDatabase(pool)
      .selectFrom("sources")
      .select(["id", "title", "word_count"])
      .where("notebook_id", "=", snapshot.notebook_id)
      .where("id", "in", ids.length > 0 ? ids : [""])
      .execute(),
  ]);
  const titles = new Map(meta.map((m) => [m.id, m]));
  return snapshot.sources.map((pair) => ({
    source_id: pair.source_id,
    revision: pair.revision,
    title: titles.get(pair.source_id)?.title ?? "",
    word_count: titles.get(pair.source_id)?.word_count ?? 0,
    chunks: chunks
      .filter((c) => c.source_id === pair.source_id)
      .slice(0, perSource)
      .map((c) => ({
        chunk_id: c.chunk_id,
        text: c.text,
        source_id: c.source_id,
        revision: c.revision,
      })),
  }));
}

/** The subset of `chunkIds` that belong to a `(source_id, revision)` pair of the snapshot (C-02 chip filter). */
export async function filterChunksInScope(
  pool: Pool,
  snapshot: ScopeSnapshot,
  chunkIds: readonly string[],
): Promise<Set<string>> {
  if (chunkIds.length === 0 || snapshot.sources.length === 0) return new Set();
  const result = await pool.query<{ chunk_id: string }>(
    `SELECT c.chunk_id FROM chunks c
       JOIN unnest($2::uuid[], $3::int[]) AS s(source_id, revision)
         ON s.source_id = c.source_id AND s.revision = c.revision
      WHERE c.notebook_id = $1 AND c.chunk_id = ANY($4::uuid[])`,
    [
      snapshot.notebook_id,
      snapshot.sources.map((p) => p.source_id),
      snapshot.sources.map((p) => p.revision),
      [...chunkIds],
    ],
  );
  return new Set(result.rows.map((r) => r.chunk_id));
}
