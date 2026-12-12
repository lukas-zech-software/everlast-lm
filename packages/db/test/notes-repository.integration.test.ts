import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isAppError, type Citation } from "@everlast-lm/contracts";
import {
  copyNoteAsEditable,
  createDatabase,
  createNotebook,
  createNoteRecord,
  deleteNoteRecord,
  getNoteRecord,
  hydrateNoteDto,
  listNoteRecords,
  noteSourceOriginKey,
  saveResponseNote,
  toNoteSummaryDto,
  updateNoteRecord,
  type Database,
} from "@everlast-lm/db";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";

/**
 * [018-curation-text-studio] T030 — note repository over the kept `notes` table with an explicit `Kysely<DB>`
 * (FR-NM-01, FR-NM-02, FR-NM-03, FR-PL-03, research R4).
 */
let testDb: TestDatabase;
let db: Database;
beforeAll(async () => {
  testDb = await createTestDatabase();
  db = createDatabase(testDb.pool);
});
afterAll(() => testDb.drop());

async function owned() {
  const owner = await createTestUser(testDb.pool);
  const notebook = (await createNotebook(db, owner, { title: "Notes" })).notebook.id;
  return { owner, notebook };
}

const codeOf = async (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (err: unknown) => (isAppError(err) ? `${err.status} ${err.code}` : String(err)),
  );

describe("[018] T030 manual notes (FR-NM-01)", () => {
  it("allocates ascending display order and sanitizes the body", async () => {
    const { owner, notebook } = await owned();
    const a = await createNoteRecord(db, owner, notebook, {
      title: "A",
      content_md: "<b>bold</b> [x](javascript:alert(1))",
    });
    const b = await createNoteRecord(db, owner, notebook, { title: "B", content_md: "" });
    expect(b.display_order).toBeGreaterThan(a.display_order);
    expect(a.content_md).not.toMatch(/<b>|javascript:/);
    expect((await listNoteRecords(db, owner, notebook)).map((n) => n.title)).toEqual(["A", "B"]);
    expect(toNoteSummaryDto(a)).toMatchObject({
      title: "A",
      read_only: false,
      origin_type: "manual",
    });
  });

  it("increments the revision and rejects a stale revision with 409 RevisionConflict", async () => {
    const { owner, notebook } = await owned();
    const note = await createNoteRecord(db, owner, notebook, { title: "T", content_md: "x" });
    const saved = await updateNoteRecord(db, owner, notebook, note.id, {
      content_md: "y",
      revision: 1,
    });
    expect(saved.revision).toBe(2);
    expect(
      await codeOf(updateNoteRecord(db, owner, notebook, note.id, { title: "z", revision: 1 })),
    ).toBe("409 RevisionConflict");
  });

  it("of two concurrent edits on the same base revision exactly one wins (FR-NM-01; ported from notes.pg, T084)", async () => {
    const { owner, notebook } = await owned();
    const note = await createNoteRecord(db, owner, notebook, { title: "A", content_md: "x" });
    const results = await Promise.all([
      codeOf(updateNoteRecord(db, owner, notebook, note.id, { content_md: "left", revision: 1 })),
      codeOf(updateNoteRecord(db, owner, notebook, note.id, { content_md: "right", revision: 1 })),
    ]);
    expect(results.sort()).toEqual(["409 RevisionConflict", "resolved"]);
    expect((await getNoteRecord(db, owner, notebook, note.id)).revision).toBe(2);
  });

  it("hides notes of other owners and answers 404 NoteNotFound", async () => {
    const { owner, notebook } = await owned();
    const note = await createNoteRecord(db, owner, notebook, { title: "T", content_md: "" });
    const stranger = await createTestUser(testDb.pool);
    expect(await codeOf(getNoteRecord(db, stranger, notebook, note.id))).toBe("404 NoteNotFound");
    expect(await codeOf(getNoteRecord(db, owner, notebook, "not-a-uuid"))).toBe("404 NoteNotFound");
    await deleteNoteRecord(db, owner, notebook, note.id);
    expect(await codeOf(deleteNoteRecord(db, owner, notebook, note.id))).toBe("404 NoteNotFound");
  });
});

describe("[018] T030 saved responses (FR-NM-02, FR-GC-09)", () => {
  const citation = (sourceId: string): Citation => ({
    badge_number: 1,
    source_id: sourceId,
    source_title: "Spec.pdf",
    chunk_id: "018f6b40-0001-7000-8000-000000000001",
    snippet: "Port 8080 requires mTLS.",
    locator: { page_number: 1, start_offset: 0, end_offset: 24 },
  });

  it("is idempotent per (owner, message), read-only and copies to an editable note without badges", async () => {
    const { owner, notebook } = await owned();
    const message = randomUUID();
    const input = {
      message_id: message,
      content: "Port 8080 requires mTLS. [[1]]",
      citations: [citation(randomUUID())],
      title: "Which port?",
    };
    // Two concurrent saves create one note (ported from notes.pg, T084).
    const [x, y] = await Promise.all([
      saveResponseNote(db, owner, notebook, input),
      saveResponseNote(db, owner, notebook, input),
    ]);
    expect([x.created, y.created].filter(Boolean)).toHaveLength(1);
    expect(x.note.id).toBe(y.note.id);
    const first = x.created ? x : y;
    const again = await saveResponseNote(db, owner, notebook, input);
    expect(first.created).toBe(true);
    expect(again).toMatchObject({ created: false, note: { id: first.note.id } });
    expect(first.note).toMatchObject({ origin_type: "saved_response", source_message_id: message });

    expect(
      await codeOf(
        updateNoteRecord(db, owner, notebook, first.note.id, { title: "x", revision: 1 }),
      ),
    ).toBe("409 NoteReadOnly");
    const copy = await copyNoteAsEditable(db, owner, notebook, first.note.id);
    expect(copy).toMatchObject({
      origin_type: "manual",
      origin_note_id: first.note.id,
      citations: [],
      content_md: "Port 8080 requires mTLS.",
    });
    expect(await codeOf(copyNoteAsEditable(db, owner, notebook, copy.id))).toBe(
      "409 NotSavedResponse",
    );
  });

  it("hydrates citations: deleted sources show as deleted without snippet (FR-NM-02, NFR-SEC-01)", async () => {
    const { owner, notebook } = await owned();
    const missing = randomUUID();
    const { note } = await saveResponseNote(db, owner, notebook, {
      message_id: randomUUID(),
      content: "A [[1]]",
      citations: [citation(missing)],
      title: "Q",
    });
    const dto = await hydrateNoteDto(db, note);
    expect(dto.read_only).toBe(true);
    expect(dto.citations[0]).toMatchObject({
      badge_number: 1,
      source_id: missing,
      status: "deleted",
      source_title: null,
      snippet: null,
    });
  });
});

describe("[018] T030 note-source provenance key (FR-NM-03, FR-NM-04)", () => {
  it("is the sorted, de-duplicated note:revision set", () => {
    const a = { note_id: "b", revision: 2 };
    const b = { note_id: "a", revision: 1 };
    expect(noteSourceOriginKey([a, b, a])).toBe("a:1,b:2");
  });
});
