import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NoteDto, NoteListResponse, SavedResponseNote } from "@everlast-lm/contracts";
import {
  startNotesApi,
  type ApiErrorBody,
  type NotesApi,
  type TurnMessage,
} from "./notes-support.ts";

/**
 * [018-curation-text-studio] T027 — ported from v4.0-legacy apps/api/test/notes-saved-response.test.ts: the one
 * shared save-note contract over the real chat (FR-NM-02, FR-GC-09, FR-WM-04; spec/requirements/README.md v2 row).
 * Ported changes: an invalid or mismatching body answers the shared `422 ValidationFailed` (FR-PL-01), the first
 * save answers `201` and a replay `200`.
 */

let n: NotesApi;
const OWNER = "saved-owner";

beforeAll(async () => {
  n = await startNotesApi();
});
afterAll(async () => {
  await n.close();
});

async function answered(question = "Which port requires mTLS?") {
  const nb = await n.notebook(OWNER);
  const spec = await n.addText(OWNER, nb, "Spec sheet. Port 8080 requires mTLS.");
  const turn = await n.turn(OWNER, nb, question, [spec]);
  const answer = turn.messages.find((m) => m.role === "assistant")!;
  expect(answer.kind).toBe("answer");
  return { nb, spec, answer };
}

const save = async (as: string, nb: string, messageId: string) => {
  const r = await n.saveNote(as, nb, messageId);
  return { status: r.status, json: r.json as { note: SavedResponseNote; error?: ApiErrorBody } };
};
const listNotes = async (nb: string) =>
  ((await n.call(OWNER, "GET", `/api/notebooks/${nb}/notes`)).json as NoteListResponse).notes;

describe("FR-NM-02, FR-GC-09: Save to note through the shared route", () => {
  it("saves once (201), replays (200), lists the note and keeps citations after Clear chat", async () => {
    const { nb, spec, answer } = await answered();
    const first = await save(OWNER, nb, answer.id);
    expect(first.status).toBe(201);
    expect(Object.keys(first.json.note).sort()).toEqual([
      "citations_json",
      "content_md",
      "created_at",
      "id",
      "notebook_id",
      "origin_type",
      "read_only",
      "source_message_id",
      "title",
    ]);
    expect(first.json.note).toMatchObject({
      notebook_id: nb,
      source_message_id: answer.id,
      title: "Which port requires mTLS?",
      origin_type: "saved_response",
      read_only: true,
    });
    expect(first.json.note.citations_json[0]).toMatchObject({
      badge_number: 1,
      source_id: spec,
      source_title: "Pasted text",
    });

    const listed = await listNotes(nb);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: first.json.note.id,
      origin_type: "saved_response",
      read_only: true,
      source_message_id: answer.id,
    });

    const replay = await save(OWNER, nb, answer.id);
    expect(replay.status).toBe(200);
    expect(replay.json.note.id).toBe(first.json.note.id);
    expect((await n.call(OWNER, "DELETE", `/api/notebooks/${nb}/chat`)).status).toBe(200);
    const history = (await n.call(OWNER, "GET", `/api/notebooks/${nb}/chat`)).json as {
      messages: TurnMessage[];
    };
    expect(history.messages).toHaveLength(0);
    const afterClear = await save(OWNER, nb, answer.id);
    expect(afterClear.status).toBe(200);
    expect(afterClear.json.note.id).toBe(first.json.note.id);
    const note = (
      (await n.call(OWNER, "GET", `/api/notebooks/${nb}/notes/${first.json.note.id}`)).json as {
        note: NoteDto;
      }
    ).note;
    expect(note.citations[0]).toMatchObject({ source_id: spec, status: "available" });
  });

  it("titles the note with the preceding user question trimmed to 200 code points", async () => {
    const question = `${"🌱".repeat(205)} mTLS port?`;
    const { nb, answer } = await answered(question);
    const saved = await save(OWNER, nb, answer.id);
    expect(saved.json.note.title).toBe("🌱".repeat(200));
  });

  it("rejects bodies whose IDs differ from the path, and invalid bodies, with 422", async () => {
    const { nb, answer } = await answered();
    const path = `/api/notebooks/${nb}/chat/messages/${answer.id}/note`;
    const mismatch = await n.call(OWNER, "POST", path, {
      notebook_id: nb,
      message_id: randomUUID(),
    });
    expect(mismatch.status).toBe(422);
    expect((mismatch.json as { error: ApiErrorBody }).error.code).toBe("ValidationFailed");
    expect((await n.call(OWNER, "POST", path, { notebook_id: nb })).status).toBe(422);
    expect(await listNotes(nb)).toHaveLength(0);
  });

  it("returns 404 MessageNotFound for an unknown message and 403 for another user's notebook", async () => {
    const { nb, answer } = await answered();
    const unknown = randomUUID();
    const r = await n.call(OWNER, "POST", `/api/notebooks/${nb}/chat/messages/${unknown}/note`, {
      notebook_id: nb,
      message_id: unknown,
    });
    expect(r.status).toBe(404);
    expect((r.json as { error: ApiErrorBody }).error.code).toBe("MessageNotFound");
    // FR-WM-04: ownership is checked before body validation or any side effect.
    const intruder = await n.call(
      "saved-intruder",
      "POST",
      `/api/notebooks/${nb}/chat/messages/${answer.id}/note`,
      {},
    );
    expect(intruder.status).toBe(403);
    expect(await listNotes(nb)).toHaveLength(0);
  });

  it("stores an answer without citations cleanly", async () => {
    const nb = await n.notebook(OWNER);
    const spec = await n.addText(OWNER, nb, "Alpha beta gamma.");
    const turn = await n.turn(OWNER, nb, "Zeta?", [spec]);
    const refusal = turn.messages.find((m) => m.role === "assistant")!;
    const saved = await save(OWNER, nb, refusal.id);
    expect(saved.status).toBe(201);
    expect(saved.json.note.citations_json).toEqual([]);
  });

  it("is read-only and converts to a separate editable copy without verified badges", async () => {
    const { nb, answer } = await answered();
    const { json } = await save(OWNER, nb, answer.id);
    const id = json.note.id;
    expect(json.note.content_md).toContain("[[1]]");
    const edit = await n.call(OWNER, "PATCH", `/api/notebooks/${nb}/notes/${id}`, {
      title: "x",
      revision: 1,
    });
    expect(edit.status).toBe(409);
    expect((edit.json as { error: ApiErrorBody }).error).toEqual({
      code: "NoteReadOnly",
      message: "Saved responses cannot be edited",
    });

    const copy = await n.call(
      OWNER,
      "POST",
      `/api/notebooks/${nb}/notes/${id}/convert-to-editable`,
    );
    const copyNote = (copy.json as { note: NoteDto }).note;
    expect(copy.status).toBe(201);
    expect(copyNote.content_md).toBe("Spec sheet. Port 8080 requires mTLS.");
    expect(copyNote).toMatchObject({ origin_type: "manual", read_only: false, citations: [] });
    const original = (
      (await n.call(OWNER, "GET", `/api/notebooks/${nb}/notes/${id}`)).json as { note: NoteDto }
    ).note;
    expect(original.content_md).toBe(json.note.content_md);
    const again = await n.call(
      OWNER,
      "POST",
      `/api/notebooks/${nb}/notes/${copyNote.id}/convert-to-editable`,
    );
    expect(again.status).toBe(409);
    expect((again.json as { error: ApiErrorBody }).error.code).toBe("NotSavedResponse");
  });
});
