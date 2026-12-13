import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import {
  AppError,
  DEFAULT_NOTEBOOK_TITLE,
  MAX_NOTEBOOKS_PER_USER,
  validateNotebookTitle,
  type NotebookDeletion,
  type NotebookDto,
  type NotebookListResponse,
  type NotebookQuota,
} from "@everlast-lm/contracts";
import { DeletionNotFoundError } from "../cleanup.ts";
import { ABANDONED_UPLOAD_SQL } from "../quota.ts";
import { listNotebookMetadata } from "../preferences/notebook-metadata-repository.ts";
import { inTransaction, type Database, type DatabaseTransaction } from "../kysely.ts";
import {
  InvalidTitleError,
  isUuid,
  NotebookForbiddenError,
  NotebookNotFoundError,
  NotebookQuotaExceededError,
  notebookObjectPrefix,
} from "../notebooks.ts";
import {
  toNotebookDeletion,
  toNotebookDto,
  toNotebookQuota,
  type NotebookRow,
} from "./notebook-mappers.ts";

/**
 * Kysely notebook repository (FR-WM-01, FR-WM-04, FR-WM-07, FR-PL-03; specs/016 data-model.md "Transactions").
 * The adapter owns every transaction and row lock (lock order users → notebooks → sources, CC-09); every statement
 * filters by owner as defence in depth behind the API's ownership guard.
 */

type Executor = Database | DatabaseTransaction;

const NOTEBOOK_COLUMNS = ["id", "owner_id", "title", "created_at", "updated_at"] as const;

/** Source states that occupy a slot of the per-notebook quota (FR-WM-07); `Failed` does not. */
const OCCUPYING_SOURCE_STATES = ["Uploading", "Processing", "Ready"] as const;

export interface CreateNotebookOptions {
  /** `Idempotency-Key`: a UUID (specs/016 implementation decision I1). */
  idempotencyKey?: string | undefined;
  notebookLimit?: number | undefined;
}

export interface CreateNotebookResult {
  notebook: NotebookDto;
  replayed: boolean;
}

export interface NotebookQuotaLimits {
  sourceLimit: number;
  notebookLimit?: number | undefined;
}

function normalizeTitle(title: string): string {
  const validation = validateNotebookTitle(title);
  if (!validation.valid || validation.normalized === undefined) {
    throw new InvalidTitleError(validation.error ?? "Invalid title");
  }
  return validation.normalized;
}

function normalizeCreateTitle(title: string | undefined): string {
  if (title === undefined || title.trim().length === 0) return DEFAULT_NOTEBOOK_TITLE;
  return normalizeTitle(title);
}

// NO KEY UPDATE serializes owner writers without blocking the FK KEY SHARE of child inserts (a full UPDATE
// lock deadlocks against a chat write, which already holds KEY SHARE on the notebook).
async function lockOwner(trx: DatabaseTransaction, ownerId: string): Promise<void> {
  const owner = await trx
    .selectFrom("users")
    .select("id")
    .where("id", "=", ownerId)
    .forNoKeyUpdate()
    .executeTakeFirst();
  if (!owner) throw new AppError("Unauthenticated", 401, "Unknown principal");
}

/** Absent or malformed → 404, another owner's → 403 (workspace API contract). */
async function requireOwnedNotebook(
  db: Executor,
  ownerId: string,
  notebookId: string,
  lock: "none" | "update" = "none",
): Promise<NotebookRow & { owner_id: string }> {
  if (!isUuid(notebookId)) throw new NotebookNotFoundError();
  const query = db.selectFrom("notebooks").select(NOTEBOOK_COLUMNS).where("id", "=", notebookId);
  const row = await (lock === "update" ? query.forUpdate() : query).executeTakeFirst();
  if (!row) throw new NotebookNotFoundError();
  if (row.owner_id !== ownerId) throw new NotebookForbiddenError();
  return row;
}

/** Owner of a notebook, or `null` when the ID is malformed (no query) or unknown (ownership guard, FR-010). */
export async function findNotebookOwner(db: Database, notebookId: string): Promise<string | null> {
  if (!isUuid(notebookId)) return null;
  const row = await db
    .selectFrom("notebooks")
    .select("owner_id")
    .where("id", "=", notebookId)
    .executeTakeFirst();
  return row?.owner_id ?? null;
}

/**
 * Marks a content change (Ready source, note or Studio artifact) as the notebook's modification time; strictly
 * increasing per notebook. Opening a notebook never calls this ([018-curation-text-studio], FR-WM-02/03).
 */
export async function touchNotebookContentModified(
  db: Database,
  notebookId: string,
): Promise<string | null> {
  if (!isUuid(notebookId)) return null;
  const row = await db
    .updateTable("notebooks")
    .set({ updated_at: sql<Date>`greatest(now(), updated_at + interval '1 millisecond')` })
    .where("id", "=", notebookId)
    .returning("updated_at")
    .executeTakeFirst();
  return row ? row.updated_at.toISOString() : null;
}

export async function createNotebook(
  db: Database,
  ownerId: string,
  input: { title?: string | undefined },
  options: CreateNotebookOptions = {},
): Promise<CreateNotebookResult> {
  const title = normalizeCreateTitle(input.title);
  const key = options.idempotencyKey;
  if (key !== undefined && !isUuid(key)) {
    throw new AppError("ValidationFailed", 422, "Idempotency-Key must be a UUID");
  }
  const limit = options.notebookLimit ?? MAX_NOTEBOOKS_PER_USER;

  return inTransaction(db, async (trx) => {
    await lockOwner(trx, ownerId);

    if (key !== undefined) {
      const prior = await trx
        .selectFrom("notebook_create_requests")
        .select("notebook_id")
        .where("owner_id", "=", ownerId)
        .where("idempotency_key", "=", key)
        .executeTakeFirst();
      if (prior) {
        const existing = await trx
          .selectFrom("notebooks")
          .select(NOTEBOOK_COLUMNS)
          .where("id", "=", prior.notebook_id)
          .where("owner_id", "=", ownerId)
          .executeTakeFirst();
        // The notebook this request created was deleted; a replay must never resurrect it.
        if (!existing) {
          throw new NotebookNotFoundError("The notebook created by this request no longer exists");
        }
        const meta = await listNotebookMetadata(trx, ownerId, [existing.id]);
        return { notebook: toNotebookDto(existing, meta.get(existing.id)), replayed: true };
      }
    }

    const { count } = await trx
      .selectFrom("notebooks")
      .select(sql<number>`count(*)::int`.as("count"))
      .where("owner_id", "=", ownerId)
      .executeTakeFirstOrThrow();
    if (count >= limit) throw new NotebookQuotaExceededError(`Notebook limit of ${limit} reached`);

    const notebook = await trx
      .insertInto("notebooks")
      .values({ id: randomUUID(), owner_id: ownerId, title })
      .returning(NOTEBOOK_COLUMNS)
      .executeTakeFirstOrThrow();
    if (key !== undefined) {
      await trx
        .insertInto("notebook_create_requests")
        .values({ owner_id: ownerId, idempotency_key: key, notebook_id: notebook.id })
        .execute();
    }
    return { notebook: toNotebookDto(notebook), replayed: false };
  });
}

export async function getNotebook(
  db: Database,
  ownerId: string,
  notebookId: string,
): Promise<NotebookDto> {
  const row = await requireOwnedNotebook(db, ownerId, notebookId);
  const meta = await listNotebookMetadata(db, ownerId, [row.id]);
  return toNotebookDto(row, meta.get(row.id));
}

export async function listNotebooks(
  db: Database,
  ownerId: string,
  options: { notebookLimit?: number | undefined } = {},
): Promise<NotebookListResponse> {
  const rows = await db
    .selectFrom("notebooks")
    .select(NOTEBOOK_COLUMNS)
    .where("owner_id", "=", ownerId)
    .orderBy("created_at", "desc")
    .orderBy("id")
    .execute();
  const meta = await listNotebookMetadata(
    db,
    ownerId,
    rows.map((r) => r.id),
  );
  return {
    notebooks: rows.map((row) => toNotebookDto(row, meta.get(row.id))),
    notebooks_used: rows.length,
    notebook_limit: options.notebookLimit ?? MAX_NOTEBOOKS_PER_USER,
  };
}

export async function renameNotebook(
  db: Database,
  ownerId: string,
  notebookId: string,
  rawTitle: string,
): Promise<NotebookDto> {
  const title = normalizeTitle(rawTitle);
  if (!isUuid(notebookId)) throw new NotebookNotFoundError();
  const updated = await db
    .updateTable("notebooks")
    .set({ title, updated_at: sql<Date>`greatest(clock_timestamp(), created_at)` })
    .where("id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .returning(NOTEBOOK_COLUMNS)
    .executeTakeFirst();
  if (updated) {
    const meta = await listNotebookMetadata(db, ownerId, [updated.id]);
    return toNotebookDto(updated, meta.get(updated.id));
  }
  // Nothing updated: distinguish unknown (404) from another owner's notebook (403).
  if ((await findNotebookOwner(db, notebookId)) === null) throw new NotebookNotFoundError();
  throw new NotebookForbiddenError();
}

/**
 * Logical deletion fence + cascade (FR-WM-01): one transaction locks owner then notebook, records a payload-free
 * cleanup operation and its outbox job, and deletes every notebook-owned row (FK cascade). Objects are purged later
 * by the worker; content reads 404 as soon as this commits.
 */
export async function deleteNotebook(
  db: Database,
  ownerId: string,
  notebookId: string,
): Promise<NotebookDeletion> {
  return inTransaction(db, async (trx) => {
    await lockOwner(trx, ownerId);
    await requireOwnedNotebook(trx, ownerId, notebookId, "update");

    // Pending signed-upload capabilities keep the operation non-terminal until they expire.
    const { quiescent_after } = await trx
      .selectFrom("sources")
      .select((eb) => eb.fn.max("upload_expires_at").as("quiescent_after"))
      .where("notebook_id", "=", notebookId)
      .executeTakeFirstOrThrow();

    const deletionId = randomUUID();
    await trx
      .insertInto("cleanup_operations")
      .values({
        id: deletionId,
        notebook_id: notebookId,
        owner_id: ownerId,
        object_prefix: notebookObjectPrefix(notebookId),
        status: "Pending",
        quiescent_after: sql<Date>`greatest(now(), coalesce(${quiescent_after}::timestamptz, now()))`,
      })
      .execute();
    await trx
      .insertInto("jobs")
      .values({
        id: randomUUID(),
        kind: "cleanup",
        payload: JSON.stringify({ deletion_id: deletionId }),
        status: "Pending",
      })
      .execute();
    await trx.deleteFrom("notebooks").where("id", "=", notebookId).execute();
    return toNotebookDeletion({ id: deletionId, status: "Pending" });
  });
}

/** Server-authoritative quota of one owned notebook (FR-WM-07). */
export async function readNotebookQuota(
  db: Database,
  ownerId: string,
  notebookId: string,
  limits: NotebookQuotaLimits,
): Promise<NotebookQuota> {
  await requireOwnedNotebook(db, ownerId, notebookId);
  const counts = await db
    .selectNoFrom((eb) => [
      eb
        .selectFrom("notebooks")
        .select(sql<number>`count(*)::int`.as("n"))
        .where("owner_id", "=", ownerId)
        .as("notebooks_used"),
      eb
        .selectFrom("sources")
        .select(sql<number>`count(*)::int`.as("n"))
        .where("notebook_id", "=", notebookId)
        .where("status", "in", OCCUPYING_SOURCE_STATES)
        .where(sql<boolean>`NOT ${sql.raw(ABANDONED_UPLOAD_SQL)}`)
        .as("sources_used"),
    ])
    .executeTakeFirstOrThrow();
  return toNotebookQuota(
    { notebooks_used: counts.notebooks_used ?? 0, sources_used: counts.sources_used ?? 0 },
    {
      notebookLimit: limits.notebookLimit ?? MAX_NOTEBOOKS_PER_USER,
      sourceLimit: limits.sourceLimit,
    },
  );
}

/** Owner-only deletion status: another owner's → 403, unknown or malformed → 404. */
export async function getNotebookDeletion(
  db: Database,
  ownerId: string,
  deletionId: string,
): Promise<NotebookDeletion> {
  if (!isUuid(deletionId)) throw new DeletionNotFoundError();
  const row = await db
    .selectFrom("cleanup_operations")
    .select(["id", "owner_id", "status"])
    .where("id", "=", deletionId)
    .executeTakeFirst();
  if (!row) throw new DeletionNotFoundError();
  if (row.owner_id !== ownerId) {
    throw new AppError("Forbidden", 403, "Deletion belongs to another owner");
  }
  return toNotebookDeletion(row);
}
