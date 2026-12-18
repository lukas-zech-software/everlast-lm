import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import {
  AppError,
  type ChunkLocator,
  type CodeExecutionTrace,
  type SourceRevisionPair,
} from "@everlast-lm/contracts";
import { toIso, withTransaction, type Queryable } from "./transaction.ts";
import { requireOwnedNotebook } from "./notebooks.ts";
import { verifyScopeSnapshot, type ScopeSnapshot } from "./scope-guard.ts";
import {
  completeExecutionPublication,
  invalidateThreadCodeExecutions,
  lockExecutionForPublication,
} from "./code-execution.ts";

/**
 * Persistent single thread per (notebook, user) with complete provenance (FR-GC-06, FR-GC-01, NFR-EVAL-04).
 * Messages store the full submission snapshot as provenance and citation references only; snippets, titles and
 * locators are resolved at read time from current authorized chunks, so deleted sources never leak.
 */

export interface StoredCitation {
  badge_number: number;
  source_id: string;
  chunk_id: string;
  revision: number;
}

export interface ChatThreadRecord {
  id: string;
  notebook_id: string;
  user_id: string;
  generation_epoch: number;
}

export interface StoredMessage {
  id: string;
  seq: number;
  turn_id: string;
  request_id: string;
  role: "user" | "assistant";
  kind: MessageKind;
  content: string;
  provenance: SourceRevisionPair[];
  citations: StoredCitation[];
  /** FR-GC-08 (specs/010): ordered execution attempts; null for legacy, ordinary and clarification messages. */
  code_execution_trace: CodeExecutionTrace | null;
  created_at: string;
}

/** `clarification` (FR-GC-08 FR-014): a focused follow-up question; never a factual or computed answer. */
export type MessageKind = "question" | "answer" | "refusal" | "clarification";

export interface HydratedCitation {
  badge_number: number;
  source_id: string;
  chunk_id: string;
  /**
   * `updated` (FR-SI-05, specs/009): the cited revision was replaced by a re-sync. The saved historical snippet stays
   * readable for authorized viewers, but there is no exact-passage locator (never retargeted to new text).
   */
  status: "available" | "updated" | "deleted";
  source_title: string | null;
  /** Media type of the cited source; `note_markdown` marks a note-source (FR-NM-04 `Note` label). */
  source_media_type: string | null;
  snippet: string | null;
  locator: ChunkLocator | null;
}

export interface VisibleMessage {
  id: string;
  turn_id: string;
  role: "user" | "assistant";
  kind: MessageKind;
  /** null when the generated content depends on a deleted/revoked source (hidden, not cached). */
  content: string | null;
  unavailable_reason: "source_deleted" | null;
  citations: HydratedCitation[];
  /** Hidden (null) together with the content: code/stdout/charts may contain source data (FR-011). */
  code_execution_trace: CodeExecutionTrace | null;
  created_at: string;
}

export class GenerationCancelledError extends AppError {
  constructor(message = "The chat was cleared or the request was cancelled") {
    super("GenerationCancelled", 409, message);
    this.name = "GenerationCancelledError";
  }
}

interface MessageRow extends Omit<StoredMessage, "created_at" | "seq"> {
  seq: string | number;
  created_at: Date;
}

const MESSAGE_COLUMNS =
  "id, seq, turn_id, request_id, role, kind, content, provenance, citations, code_execution_trace, created_at";

function requireFirstRow<T>(rows: T[], context: string): T {
  const row = rows[0];
  if (!row) throw new Error(`Expected row for ${context}`);
  return row;
}

function toStored(row: MessageRow): StoredMessage {
  return {
    ...row,
    seq: Number(row.seq),
    code_execution_trace: row.code_execution_trace ?? null,
    created_at: toIso(row.created_at),
  };
}

export async function getOrCreateThread(
  db: Queryable,
  ownerId: string,
  notebookId: string,
): Promise<ChatThreadRecord> {
  await requireOwnedNotebook(db, ownerId, notebookId);
  const result = await db.query<ChatThreadRecord>(
    `INSERT INTO chat_threads (id, notebook_id, user_id) VALUES ($1, $2, $3)
     ON CONFLICT (notebook_id, user_id) DO UPDATE SET updated_at = chat_threads.updated_at
     RETURNING id, notebook_id, user_id, generation_epoch`,
    [randomUUID(), notebookId, ownerId],
  );
  return requireFirstRow(result.rows, "getOrCreateThread");
}

export async function listThreadMessages(
  db: Queryable,
  threadId: string,
): Promise<StoredMessage[]> {
  const result = await db.query<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS} FROM chat_messages WHERE thread_id = $1 ORDER BY seq`,
    [threadId],
  );
  return result.rows.map(toStored);
}

export async function findTurnByRequest(
  db: Queryable,
  threadId: string,
  requestId: string,
): Promise<StoredMessage[]> {
  const result = await db.query<MessageRow>(
    `SELECT ${MESSAGE_COLUMNS} FROM chat_messages WHERE thread_id = $1 AND request_id = $2 ORDER BY seq`,
    [threadId, requestId],
  );
  return result.rows.map(toStored);
}

export interface PublishTurnInput {
  thread: ChatThreadRecord;
  snapshot: ScopeSnapshot;
  requestId: string;
  question: string;
  answer: {
    /** Pre-assigned assistant message ID (chart URLs embed it); generated when absent. */
    id?: string;
    kind: "answer" | "refusal" | "clarification";
    content: string;
    citations: StoredCitation[];
    trace?: CodeExecutionTrace | null;
  };
  /** Present for computed turns: the execution lease is re-verified and its outputs commit atomically (FR-GC-08). */
  execution?: { executionId: string; leaseToken: string; publishArtifactIds: string[] };
}

/**
 * Atomic publication under the shared fence (D13, C-02): re-verifies notebook ownership and the exact captured
 * revisions with share locks, re-checks the thread epoch (a clear in between cancels), then stores question and
 * answer together. A replayed request returns the already-published turn.
 */
/**
 * Publishes one turn atomically. Idempotent per `(thread, request_id)`: a concurrent publication of the same request
 * (another instance or a client retry) that commits first wins, and this call returns that turn instead of failing.
 */
export async function publishTurn(pool: Pool, input: PublishTurnInput): Promise<StoredMessage[]> {
  try {
    return await publishTurnOnce(pool, input);
  } catch (err) {
    const pgError = err as { code?: string; constraint?: string };
    if (pgError.code === "23505" && pgError.constraint === "chat_messages_request_role_key") {
      const winner = await findTurnByRequest(pool, input.thread.id, input.requestId);
      if (winner.length > 0) return winner;
    }
    throw err;
  }
}

async function publishTurnOnce(pool: Pool, input: PublishTurnInput): Promise<StoredMessage[]> {
  return withTransaction(pool, async (tx) => {
    await verifyScopeSnapshot(tx, input.snapshot, { lock: "share" });
    const thread = await tx.query<{ generation_epoch: number }>(
      "SELECT generation_epoch FROM chat_threads WHERE id = $1 FOR NO KEY UPDATE",
      [input.thread.id],
    );
    if (thread.rows[0]?.generation_epoch !== input.thread.generation_epoch) {
      throw new GenerationCancelledError();
    }
    const existing = await findTurnByRequest(tx, input.thread.id, input.requestId);
    if (existing.length > 0) return existing;
    if (input.execution)
      await lockExecutionForPublication(
        tx,
        input.execution.executionId,
        input.execution.leaseToken,
      );

    const turnId = randomUUID();
    const provenance = JSON.stringify(input.snapshot.sources);
    const insert = async (msg: {
      role: "user" | "assistant";
      kind: string;
      content: string;
      citations: StoredCitation[];
      id?: string;
      trace?: CodeExecutionTrace | null;
    }) => {
      const id = msg.id ?? randomUUID();
      const trace = msg.trace ?? null;
      const row = await tx.query<MessageRow>(
        `INSERT INTO chat_messages (id, thread_id, notebook_id, user_id, turn_id, request_id, role, kind, content, provenance, citations, generation_epoch, code_execution_trace)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING ${MESSAGE_COLUMNS}`,
        [
          id,
          input.thread.id,
          input.thread.notebook_id,
          input.thread.user_id,
          turnId,
          input.requestId,
          msg.role,
          msg.kind,
          msg.content,
          provenance,
          JSON.stringify(msg.citations),
          input.thread.generation_epoch,
          trace ? JSON.stringify(trace) : null,
        ],
      );
      return toStored(requireFirstRow(row.rows, "publishTurn insert"));
    };
    const question = await insert({
      role: "user",
      kind: "question",
      content: input.question,
      citations: [],
    });
    const answer = await insert({
      role: "assistant",
      kind: input.answer.kind,
      content: input.answer.content,
      citations: input.answer.citations,
      ...(input.answer.id === undefined ? {} : { id: input.answer.id }),
      trace: input.answer.trace ?? null,
    });
    if (input.execution && input.answer.trace) {
      await completeExecutionPublication(tx, {
        executionId: input.execution.executionId,
        messageId: answer.id,
        trace: input.answer.trace,
        publishArtifactIds: input.execution.publishArtifactIds,
      });
    }
    await tx.query("UPDATE chat_threads SET updated_at = now() WHERE id = $1", [input.thread.id]);
    return [question, answer];
  });
}

/** Clear chat (FR-GC-06): advances the epoch (fencing late generations) and deletes this thread's messages with their feedback and follow-ups. */
export async function clearThread(
  pool: Pool,
  ownerId: string,
  notebookId: string,
): Promise<{ generation_epoch: number }> {
  return withTransaction(pool, async (tx) => {
    const thread = await getOrCreateThread(tx, ownerId, notebookId);
    const updated = await tx.query<{ generation_epoch: number }>(
      "UPDATE chat_threads SET generation_epoch = generation_epoch + 1, updated_at = now() WHERE id = $1 RETURNING generation_epoch",
      [thread.id],
    );
    // FR-GC-08 (specs/010): revoke chart delivery and drop execution traces before the messages go.
    await invalidateThreadCodeExecutions(tx, { threadId: thread.id, notebookId, userId: ownerId });
    await tx.query("DELETE FROM chat_messages WHERE thread_id = $1", [thread.id]);
    // CC-04 / specs/013: feedback and follow-ups belong to the cleared messages; one thread per (owner, notebook).
    await tx.query("DELETE FROM message_feedback WHERE notebook_id = $1 AND user_id = $2", [
      notebookId,
      ownerId,
    ]);
    await tx.query("DELETE FROM message_followups WHERE notebook_id = $1 AND user_id = $2", [
      notebookId,
      ownerId,
    ]);
    return requireFirstRow(updated.rows, "clearThread");
  });
}

interface CurrentSourceRow {
  id: string;
  title: string;
  media_type: string;
  status: string;
  active_revision: number | null;
}

/**
 * Projects stored messages for display with current authorization: citations to sources that no longer exist
 * become "Source deleted" without snippet; assistant content whose provenance includes a deleted source is hidden.
 * A source that is still Ready at a newer revision (re-sync, FR-SI-05) is "Source updated": the answer stays
 * viewable with the saved historical snippet, the citation has no locator (no exact-passage jump) and the turn is
 * excluded from new prompts by the exact-revision history filter. Mere deselection does not hide anything.
 */
export async function projectVisibleMessages(
  db: Queryable,
  notebookId: string,
  messages: StoredMessage[],
): Promise<VisibleMessage[]> {
  const sourceIds = new Set<string>();
  const chunkIds = new Set<string>();
  for (const m of messages) {
    m.provenance.forEach((p) => sourceIds.add(p.source_id));
    m.citations.forEach((c) => {
      sourceIds.add(c.source_id);
      chunkIds.add(c.chunk_id);
    });
  }
  const sources = new Map<string, CurrentSourceRow>();
  if (sourceIds.size > 0) {
    const rows = await db.query<CurrentSourceRow>(
      "SELECT id, title, media_type, status, active_revision FROM sources WHERE notebook_id = $1 AND id = ANY($2::uuid[])",
      [notebookId, [...sourceIds]],
    );
    rows.rows.forEach((r) => sources.set(r.id, r));
  }
  const chunks = new Map<
    string,
    { text: string; locator: ChunkLocator; revision: number; source_id: string }
  >();
  if (chunkIds.size > 0) {
    const rows = await db.query<{
      chunk_id: string;
      text: string;
      locator: ChunkLocator;
      revision: number;
      source_id: string;
    }>(
      "SELECT chunk_id, text, locator, revision, source_id FROM chunks WHERE notebook_id = $1 AND chunk_id = ANY($2::uuid[])",
      [notebookId, [...chunkIds]],
    );
    rows.rows.forEach((r) => chunks.set(r.chunk_id, r));
  }
  const available = (sourceId: string, revision: number): boolean => {
    const s = sources.get(sourceId);
    return s?.status === "Ready" && s.active_revision === revision;
  };
  // Replaced by a newer committed revision of the same, still accessible source (not deleted, not revoked).
  const updated = (sourceId: string, revision: number): boolean => {
    const s = sources.get(sourceId);
    return s?.status === "Ready" && s.active_revision !== null && s.active_revision > revision;
  };

  return messages.map((m) => {
    const dependsOnDeleted =
      m.role === "assistant" &&
      m.provenance.some(
        (p) => !available(p.source_id, p.revision) && !updated(p.source_id, p.revision),
      );
    const citations: HydratedCitation[] = m.citations.map((c) => {
      const source = sources.get(c.source_id);
      const chunk = chunks.get(c.chunk_id);
      const chunkMatches =
        !dependsOnDeleted &&
        source !== undefined &&
        chunk?.source_id === c.source_id &&
        chunk.revision === c.revision;
      if (chunkMatches && available(c.source_id, c.revision)) {
        return {
          badge_number: c.badge_number,
          source_id: c.source_id,
          chunk_id: c.chunk_id,
          status: "available",
          source_title: source.title,
          source_media_type: source.media_type,
          snippet: chunk.text,
          locator: chunk.locator,
        };
      }
      if (chunkMatches && updated(c.source_id, c.revision)) {
        return {
          badge_number: c.badge_number,
          source_id: c.source_id,
          chunk_id: c.chunk_id,
          status: "updated",
          source_title: source.title,
          source_media_type: source.media_type,
          snippet: chunk.text,
          locator: null,
        };
      }
      return {
        badge_number: c.badge_number,
        source_id: c.source_id,
        chunk_id: c.chunk_id,
        status: "deleted",
        source_title: null,
        source_media_type: null,
        snippet: null,
        locator: null,
      };
    });
    return {
      id: m.id,
      turn_id: m.turn_id,
      role: m.role,
      kind: m.kind,
      content: dependsOnDeleted ? null : m.content,
      unavailable_reason: dependsOnDeleted ? "source_deleted" : null,
      citations,
      code_execution_trace: dependsOnDeleted ? null : m.code_execution_trace,
      created_at: m.created_at,
    };
  });
}

export async function loadVisibleThread(
  db: Queryable,
  ownerId: string,
  notebookId: string,
): Promise<VisibleMessage[]> {
  const thread = await getOrCreateThread(db, ownerId, notebookId);
  return projectVisibleMessages(db, notebookId, await listThreadMessages(db, thread.id));
}

/** Search within the caller's thread only; hidden (deleted-source) content never matches (FR-GC-06). */
export async function searchThread(
  db: Queryable,
  ownerId: string,
  notebookId: string,
  query: string,
): Promise<Array<{ message_id: string; role: string; excerpt: string }>> {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const visible = await loadVisibleThread(db, ownerId, notebookId);
  const results: Array<{ message_id: string; role: string; excerpt: string }> = [];
  for (const m of visible) {
    if (m.content === null) continue;
    const index = m.content.toLowerCase().indexOf(term);
    if (index < 0) continue;
    const start = Math.max(0, index - 60);
    results.push({
      message_id: m.id,
      role: m.role,
      excerpt: `${start > 0 ? "…" : ""}${m.content.slice(start, index + term.length + 60)}`,
    });
  }
  return results;
}
