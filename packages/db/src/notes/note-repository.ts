import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import {
  clampCodePoints,
  CurationError,
  NOTE_TITLE_MAX_CODE_POINTS,
  SAVED_RESPONSE_DEFAULT_TITLE,
  sanitizeNoteMarkdown,
  stripCitationMarkers,
  type Citation,
  type NoteDto,
  type NoteOriginType,
} from "@everlast-lm/contracts";
import { inTransaction, type Database, type DatabaseTransaction } from "../kysely.ts";
import { isUuid } from "../notebooks.ts";
import {
  NOTE_COLUMNS,
  toNoteDto,
  toNoteRecord,
  type CitedSourceState,
  type NoteRecord,
} from "./note-mappers.ts";

/**
 * Note repository over the kept `notes` table (FR-NM-01, FR-NM-02, FR-GC-09, FR-PL-03; [018-curation-text-studio]
 * T032, research R4). Every function takes an explicit `Kysely<DB>` or transaction and filters by owner and notebook
 * behind the API ownership guard; another owner's note answers `404 NoteNotFound` (no existence leak).
 */

type Executor = Database | DatabaseTransaction;

const notFound = () => new CurationError("NoteNotFound", "Note not found");

interface InsertNote {
  title: string;
  content_md: string;
  origin_type?: NoteOriginType;
  source_message_id?: string | null;
  origin_note_id?: string | null;
  citations?: Citation[];
}

/** Display order comes from a per-notebook counter that is never reused after a delete. */
async function insertNote(
  db: Executor,
  ownerId: string,
  notebookId: string,
  fields: InsertNote,
): Promise<NoteRecord> {
  const row = await db
    .with("next", (qb) =>
      qb
        .insertInto("notebook_v2_metadata")
        .values({ notebook_id: notebookId, note_order_counter: 1 })
        .onConflict((oc) =>
          oc.column("notebook_id").doUpdateSet({
            note_order_counter: sql`notebook_v2_metadata.note_order_counter + 1`,
          }),
        )
        .returning("note_order_counter"),
    )
    .insertInto("notes")
    .columns([
      "id",
      "notebook_id",
      "owner_id",
      "title",
      "content_md",
      "origin_type",
      "source_message_id",
      "origin_note_id",
      "citations_json",
      "display_order",
    ])
    .expression((eb) =>
      eb
        .selectFrom("next")
        .select([
          eb.val(randomUUID()).as("id"),
          eb.val(notebookId).as("notebook_id"),
          eb.val(ownerId).as("owner_id"),
          eb.val(fields.title).as("title"),
          eb.val(sanitizeNoteMarkdown(fields.content_md)).as("content_md"),
          eb.val(fields.origin_type ?? "manual").as("origin_type"),
          eb.val(fields.source_message_id ?? null).as("source_message_id"),
          eb.val(fields.origin_note_id ?? null).as("origin_note_id"),
          sql<string>`${JSON.stringify(fields.citations ?? [])}::jsonb`.as("citations_json"),
          "next.note_order_counter",
        ]),
    )
    .returning(NOTE_COLUMNS)
    .executeTakeFirstOrThrow();
  return toNoteRecord(row);
}

export function createNoteRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  input: { title: string; content_md: string },
): Promise<NoteRecord> {
  return insertNote(db, ownerId, notebookId, input);
}

export async function listNoteRecords(
  db: Executor,
  ownerId: string,
  notebookId: string,
): Promise<NoteRecord[]> {
  const rows = await db
    .selectFrom("notes")
    .select(NOTE_COLUMNS)
    .where("notebook_id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .orderBy("display_order")
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  return rows.map(toNoteRecord);
}

export async function getNoteRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  noteId: string,
): Promise<NoteRecord> {
  if (!isUuid(noteId)) throw notFound();
  const row = await db
    .selectFrom("notes")
    .select(NOTE_COLUMNS)
    .where("id", "=", noteId)
    .where("notebook_id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .executeTakeFirst();
  if (!row) throw notFound();
  return toNoteRecord(row);
}

/** Notes by ID in display order; any unknown ID answers `404 NoteNotFound`. */
export async function getNoteRecords(
  db: Executor,
  ownerId: string,
  notebookId: string,
  noteIds: readonly string[],
): Promise<NoteRecord[]> {
  const ids = [...new Set(noteIds)];
  if (ids.some((id) => !isUuid(id))) throw notFound();
  if (ids.length === 0) return [];
  const rows = await db
    .selectFrom("notes")
    .select(NOTE_COLUMNS)
    .where("id", "in", ids)
    .where("notebook_id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .orderBy("display_order")
    .orderBy("id")
    .execute();
  if (rows.length !== ids.length) throw notFound();
  return rows.map(toNoteRecord);
}

/**
 * Auto-save with optimistic concurrency (FR-NM-01): the row lock serializes concurrent edits, a stale `revision`
 * answers `409 RevisionConflict`, and saved responses are read-only (`409 NoteReadOnly`).
 */
export function updateNoteRecord(
  db: Database,
  ownerId: string,
  notebookId: string,
  noteId: string,
  patch: { title?: string | undefined; content_md?: string | undefined; revision: number },
): Promise<NoteRecord> {
  if (!isUuid(noteId)) return Promise.reject(notFound());
  return inTransaction(db, async (trx) => {
    const row = await trx
      .selectFrom("notes")
      .select(NOTE_COLUMNS)
      .where("id", "=", noteId)
      .where("notebook_id", "=", notebookId)
      .where("owner_id", "=", ownerId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw notFound();
    if (row.origin_type === "saved_response") {
      throw new CurationError("NoteReadOnly", "Saved responses cannot be edited");
    }
    if (row.revision !== patch.revision) {
      throw new CurationError(
        "RevisionConflict",
        "The note was changed elsewhere. Reload it to continue.",
      );
    }
    const updated = await trx
      .updateTable("notes")
      .set({
        title: patch.title ?? row.title,
        content_md:
          patch.content_md === undefined ? row.content_md : sanitizeNoteMarkdown(patch.content_md),
        revision: sql`revision + 1`,
        updated_at: sql`greatest(now(), updated_at + interval '1 millisecond')`,
      })
      .where("id", "=", noteId)
      .returning(NOTE_COLUMNS)
      .executeTakeFirstOrThrow();
    return toNoteRecord(updated);
  });
}

export async function deleteNoteRecord(
  db: Executor,
  ownerId: string,
  notebookId: string,
  noteId: string,
): Promise<void> {
  if (!isUuid(noteId)) throw notFound();
  const result = await db
    .deleteFrom("notes")
    .where("id", "=", noteId)
    .where("notebook_id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .executeTakeFirst();
  if (result.numDeletedRows === 0n) throw notFound();
}

export async function findSavedResponseNote(
  db: Executor,
  ownerId: string,
  notebookId: string,
  messageId: string,
): Promise<NoteRecord | null> {
  if (!isUuid(messageId)) return null;
  const row = await db
    .selectFrom("notes")
    .select(NOTE_COLUMNS)
    .where("notebook_id", "=", notebookId)
    .where("owner_id", "=", ownerId)
    .where("source_message_id", "=", messageId)
    .executeTakeFirst();
  return row ? toNoteRecord(row) : null;
}

/** Shared save-note title rule (FR-NM-02): the given title trimmed to 200 code points, else `Saved response`. */
export function savedResponseTitle(title = ""): string {
  return (
    clampCodePoints(title.trim(), NOTE_TITLE_MAX_CODE_POINTS).trim() || SAVED_RESPONSE_DEFAULT_TITLE
  );
}

/**
 * Idempotent per (notebook, owner, message) (FR-GC-09, unique key `notes_saved_response_key`): a concurrent save
 * of the same message loses the unique key and returns the winner's note.
 */
export async function saveResponseNote(
  db: Database,
  ownerId: string,
  notebookId: string,
  input: { message_id: string; content: string; citations: Citation[]; title?: string | undefined },
): Promise<{ note: NoteRecord; created: boolean }> {
  const existing = await findSavedResponseNote(db, ownerId, notebookId, input.message_id);
  if (existing) return { note: existing, created: false };
  try {
    const note = await inTransaction(db, (trx) =>
      insertNote(trx, ownerId, notebookId, {
        title: savedResponseTitle(input.title),
        content_md: input.content,
        origin_type: "saved_response",
        source_message_id: input.message_id,
        citations: input.citations,
      }),
    );
    return { note, created: true };
  } catch (err) {
    if ((err as { code?: string }).code !== "23505") throw err;
    const winner = await findSavedResponseNote(db, ownerId, notebookId, input.message_id);
    if (!winner) throw err;
    return { note: winner, created: false };
  }
}

/** FR-NM-02: a separate manual copy without verified badges; the saved response stays unchanged. */
export async function copyNoteAsEditable(
  db: Executor,
  ownerId: string,
  notebookId: string,
  noteId: string,
): Promise<NoteRecord> {
  const original = await getNoteRecord(db, ownerId, notebookId, noteId);
  if (original.origin_type !== "saved_response") {
    throw new CurationError(
      "NotSavedResponse",
      "Only saved responses can be converted to editable notes",
    );
  }
  const content = stripCitationMarkers(
    original.content_md,
    new Set(original.citations.map((c) => c.badge_number)),
  ).trim();
  return insertNote(db, ownerId, notebookId, {
    title: original.title,
    content_md: content,
    origin_note_id: original.id,
  });
}

async function citedSources(
  db: Executor,
  notebookId: string,
  notes: readonly NoteRecord[],
): Promise<Map<string, CitedSourceState>> {
  const ids = [...new Set(notes.flatMap((n) => n.citations.map((c) => c.source_id)))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .selectFrom("sources")
    .select(["id", "title", "media_type", "status"])
    .where("notebook_id", "=", notebookId)
    .where("id", "in", ids)
    .execute();
  return new Map(
    rows.map((r) => [r.id, { title: r.title, media_type: r.media_type, status: r.status }]),
  );
}

/** The note DTO with citations hydrated against the notebook's current sources (deleted → `deleted`). */
export async function hydrateNoteDto(db: Executor, note: NoteRecord): Promise<NoteDto> {
  return toNoteDto(note, await citedSources(db, note.notebook_id, [note]));
}
