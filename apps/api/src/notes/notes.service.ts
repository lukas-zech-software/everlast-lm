import { Inject, Injectable } from "@nestjs/common";
import type { Pool } from "@everlast-lm/db";
import {
  CurationError,
  NOTE_TITLE_MAX_CODE_POINTS,
  clampCodePoints,
  type Citation,
  type ConvertNotesToSourceBody,
  type EndpointResponse,
  type HydratedCitationDto,
  type ParsedCreateNoteBody,
  type ParsedUpdateNoteBody,
  type SavedResponseNote,
} from "@everlast-lm/contracts";
import {
  copyNoteAsEditable,
  createNoteRecord,
  deleteNoteRecord,
  findSavedResponseNote,
  getNoteRecord,
  getNoteRecords,
  hydrateNoteDto,
  listNoteRecords,
  loadVisibleChatMessages,
  saveResponseNote,
  toNoteSummaryDto,
  touchNotebookContentModified,
  updateNoteRecord,
  type Database,
  type NoteRecord,
} from "@everlast-lm/db";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import { NoteSourceService } from "./note-source.service.ts";
import { recordNoteSaved } from "./note-usage.ts";

/**
 * Notes workflows (FR-NM-01..03, FR-GC-09, FR-WM-02; [018-curation-text-studio] T034). Every note write advances
 * the notebook's modified time; the caller is the authenticated owner behind `NotebookOwnershipGuard`.
 */

/** Saved citations keep only resolvable passages (snippet + exact locator); hidden or updated ones are dropped. */
function toSavedCitation(c: HydratedCitationDto): Citation | null {
  if (c.status !== "available" || !c.source_title || !c.snippet || !c.locator) return null;
  return {
    badge_number: c.badge_number,
    source_id: c.source_id,
    source_title: c.source_title,
    chunk_id: c.chunk_id,
    snippet: c.snippet,
    locator: c.locator,
  };
}

function toSavedResponseNote(note: NoteRecord): SavedResponseNote {
  return {
    id: note.id,
    notebook_id: note.notebook_id,
    source_message_id: note.source_message_id ?? "",
    title: note.title,
    content_md: note.content_md,
    citations_json: note.citations,
    origin_type: "saved_response",
    read_only: true,
    created_at: note.created_at,
  };
}

@Injectable()
export class NotesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly noteSources: NoteSourceService,
  ) {}

  private async touch(notebookId: string): Promise<void> {
    await touchNotebookContentModified(this.database, notebookId);
  }

  async list(ownerId: string, notebookId: string): Promise<EndpointResponse<"listNotes">> {
    const [notes, slots] = await Promise.all([
      listNoteRecords(this.database, ownerId, notebookId),
      this.noteSources.slots(notebookId),
    ]);
    return { notes: notes.map(toNoteSummaryDto), source_slots: slots };
  }

  async get(
    ownerId: string,
    notebookId: string,
    noteId: string,
  ): Promise<EndpointResponse<"getNote">> {
    const note = await getNoteRecord(this.database, ownerId, notebookId, noteId);
    return { note: await hydrateNoteDto(this.database, note) };
  }

  async create(
    ownerId: string,
    notebookId: string,
    body: ParsedCreateNoteBody,
  ): Promise<EndpointResponse<"createNote">> {
    const note = await createNoteRecord(this.database, ownerId, notebookId, body);
    await this.touch(notebookId);
    recordNoteSaved(ownerId, notebookId);
    return { note: await hydrateNoteDto(this.database, note) };
  }

  async update(
    ownerId: string,
    notebookId: string,
    noteId: string,
    body: ParsedUpdateNoteBody,
  ): Promise<EndpointResponse<"updateNote">> {
    const note = await updateNoteRecord(this.database, ownerId, notebookId, noteId, body);
    await this.touch(notebookId);
    recordNoteSaved(ownerId, notebookId);
    return { note: await hydrateNoteDto(this.database, note) };
  }

  async remove(ownerId: string, notebookId: string, noteId: string): Promise<void> {
    await deleteNoteRecord(this.database, ownerId, notebookId, noteId);
    await this.touch(notebookId);
  }

  /** FR-NM-02: a separate manual copy without verified badges; the saved response stays unchanged. */
  async convertToEditable(
    ownerId: string,
    notebookId: string,
    noteId: string,
  ): Promise<EndpointResponse<"convertNoteToEditable">> {
    const copy = await copyNoteAsEditable(this.database, ownerId, notebookId, noteId);
    await this.touch(notebookId);
    recordNoteSaved(ownerId, notebookId);
    return { note: await hydrateNoteDto(this.database, copy) };
  }

  /** FR-NM-03: one note, the selected notes or all notes become one `note_markdown` source. */
  async convertToSource(
    ownerId: string,
    notebookId: string,
    body: ConvertNotesToSourceBody,
  ): Promise<EndpointResponse<"convertNotesToSource">> {
    const notes =
      "all" in body
        ? await listNoteRecords(this.database, ownerId, notebookId)
        : await getNoteRecords(this.database, ownerId, notebookId, body.note_ids);
    const source = await this.noteSources.convert(ownerId, notebookId, notes, body.request_id);
    await this.touch(notebookId);
    return { source };
  }

  /**
   * FR-NM-02 / FR-GC-09 shared save-note action: copies a visible assistant message of the caller's thread into a
   * read-only note titled with the preceding user question (≤ 200 code points). Idempotent per message, also after
   * Clear chat.
   */
  async saveFromMessage(
    ownerId: string,
    notebookId: string,
    messageId: string,
  ): Promise<{ note: SavedResponseNote; created: boolean }> {
    const messages = await loadVisibleChatMessages(this.pool, ownerId, notebookId);
    const index = messages.findIndex((m) => m.id === messageId && m.role === "assistant");
    const message = messages[index];
    const content = message?.content ?? null;
    if (message === undefined || content === null) {
      const existing = await findSavedResponseNote(this.database, ownerId, notebookId, messageId);
      if (existing) return { note: toSavedResponseNote(existing), created: false };
      throw new CurationError("MessageNotFound", "Assistant message not found");
    }
    const question =
      messages
        .slice(0, index)
        .reverse()
        .find((m) => m.role === "user")
        ?.content?.trim() ?? "";
    const saved = await saveResponseNote(this.database, ownerId, notebookId, {
      message_id: message.id,
      content,
      citations: message.citations.map(toSavedCitation).filter((c) => c !== null),
      title: clampCodePoints(question, NOTE_TITLE_MAX_CODE_POINTS),
    });
    if (saved.created) {
      await this.touch(notebookId);
      recordNoteSaved(ownerId, notebookId);
    }
    return { note: toSavedResponseNote(saved.note), created: saved.created };
  }
}
