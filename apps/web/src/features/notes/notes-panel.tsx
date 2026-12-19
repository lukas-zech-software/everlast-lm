"use client";
import type { ReactElement } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  NOTE_ASSISTANT_MAX_NOTES,
  type HydratedCitationDto,
  type NoteAssistantFinalEvent,
  type NoteDto,
  type SourceDto,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { SavedResponseNote } from "./saved-response-note.tsx";
import { ConvertToSource } from "./convert-to-source.tsx";
import { NoteAssistantBar } from "./note-assistant-bar.tsx";
import { NoteEditor, type NoteEditorHandle } from "./note-editor.tsx";
import styles from "./notes.module.css";
/**
 * Notes host (FR-NM-01..04; T035, T062): add/edit/delete manual notes, saved responses, snapshot conversion and the
 * Note Assistant bar for 1–50 selected notes (or the open note). All requests use the typed API client.
 */
export function NotesPanel({
  notebookId,
  openedNote,
  slots,
  activeSourceIds,
  onSelectCitation,
  onConverted,
  onAssistantResult,
}: {
  notebookId: string;
  openedNote: { id: string; sequence: number } | null;
  slots: { used: number; limit: number };
  activeSourceIds: readonly string[];
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onConverted: (source: SourceDto) => void;
  onAssistantResult: (result: NoteAssistantFinalEvent) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [notes, setNotes] = useState<NoteDto[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<NoteDto | null>(null);
  const generation = useRef(0);
  const editor = useRef<NoteEditorHandle>(null);
  const [draftContent, setDraftContent] = useState<{ id: string; hasContent: boolean } | null>(
    null,
  );
  const onContentChange = useCallback((id: string, content: string) => {
    setDraftContent({ id, hasContent: content.trim().length > 0 });
  }, []);
  const flushOpen = useCallback(async () => (await editor.current?.flush()) ?? true, []);
  const load = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const list = await api.call("listNotes", { params: { notebookId } });
      const details = await Promise.all(
        list.notes.map((n) => api.call("getNote", { params: { notebookId, noteId: n.id } })),
      );
      if (seq !== generation.current) return;
      setNotes(details.map((d) => d.note));
      setError(null);
      setSelected((ids) => ids.filter((id) => list.notes.some((n) => n.id === id)));
    } catch (err) {
      if (seq === generation.current) setError(messageOf(err));
    }
  }, [api, notebookId]);
  useEffect(() => {
    setNotes([]);
    setCurrent(null);
    setSelected([]);
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);
  useEffect(() => {
    if (!openedNote) return;
    let cancelled = false;
    void flushOpen().then((saved) => {
      if (!saved || cancelled) return;
      setCurrent(openedNote.id);
      void load();
    });
    return () => {
      cancelled = true;
    };
  }, [openedNote, load, flushOpen]);
  const note = notes.find((n) => n.id === current);
  const hasContent = (ids: readonly string[]) =>
    notes.some(
      (n) =>
        ids.includes(n.id) &&
        (n.id === current && draftContent?.id === n.id
          ? draftContent.hasContent
          : n.content_md.trim().length > 0),
    );
  async function convert(ids: string[] | "all") {
    if (busy) return;
    setBusy(true);
    try {
      if (!(await flushOpen())) return;
      const request_id = globalThis.crypto.randomUUID();
      const { source } = await api.call("convertNotesToSource", {
        params: { notebookId },
        body: ids === "all" ? { all: true, request_id } : { note_ids: ids, request_id },
      });
      onConverted(source);
      toast("Added to sources");
    } catch (err) {
      toast(messageOf(err));
    } finally {
      setBusy(false);
    }
  }
  async function addNote() {
    try {
      if (!(await flushOpen())) return;
      const { note: fresh } = await api.call("createNote", { params: { notebookId }, body: {} });
      setNotes((list) => [...list, fresh]);
      setCreated(fresh.id);
      setCurrent(fresh.id);
      void load();
    } catch (err) {
      toast(messageOf(err));
    }
  }
  async function removeNote(target: NoteDto) {
    setDeleting(null);
    try {
      await api.call("deleteNote", { params: { notebookId, noteId: target.id } });
      if (current === target.id) setCurrent(null);
      setNotes((list) => list.filter((n) => n.id !== target.id));
      setSelected((ids) => ids.filter((id) => id !== target.id));
      void load();
    } catch (err) {
      toast(messageOf(err));
    }
  }
  const replaceNote = useCallback((saved: NoteDto) => {
    setNotes((list) => list.map((n) => (n.id === saved.id ? saved : n)));
  }, []);
  let assistantNotes: string[] = selected;
  if (assistantNotes.length === 0 && note) assistantNotes = [note.id];
  async function editable(noteId: string) {
    try {
      if (!(await flushOpen())) return;
      const result = await api.call("convertNoteToEditable", { params: { notebookId, noteId } });
      await load();
      setCurrent(result.note.id);
    } catch (err) {
      toast(messageOf(err));
    }
  }
  return (
    <section className={styles.panel} aria-label="Notes">
      <header className={styles.header}>
        <h3>Notes</h3>
        <button type="button" data-testid="add-note" onClick={() => void addNote()}>
          + Add note
        </button>
      </header>
      {error ? (
        <div role="alert">
          {error}
          <button onClick={() => void load()}>Retry</button>
        </div>
      ) : null}
      {notes.length === 0 && !error ? (
        <p className={styles.empty}>Save a chat answer to keep it here.</p>
      ) : null}
      <ul className={styles.list}>
        {notes.map((n) => (
          <li className={styles.row} key={n.id} data-testid="note-item">
            <input
              type="checkbox"
              data-testid="note-select"
              aria-label={`Select ${n.title}`}
              checked={selected.includes(n.id)}
              disabled={!selected.includes(n.id) && selected.length >= NOTE_ASSISTANT_MAX_NOTES}
              onChange={(e) =>
                setSelected((ids) =>
                  e.target.checked ? [...ids, n.id] : ids.filter((id) => id !== n.id),
                )
              }
            />
            <button
              type="button"
              onClick={() =>
                void flushOpen().then((saved) => {
                  if (saved) setCurrent(n.id);
                })
              }
            >
              {n.title}
            </button>
            <button
              type="button"
              data-testid="note-delete"
              aria-label={`Delete ${n.title}`}
              onClick={() => setDeleting(n)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.actions}>
        <ConvertToSource
          slots={slots}
          busy={busy}
          hasContent={hasContent(selected)}
          testId="convert-selected-to-source"
          label="Convert selected to source"
          onConvert={() => void convert(selected)}
        />
        <ConvertToSource
          slots={slots}
          busy={busy}
          hasContent={hasContent(notes.map((n) => n.id))}
          testId="convert-all-to-source"
          label="Convert all to source"
          onConvert={() => void convert("all")}
        />
      </div>
      {note ? (
        <>
          {note.read_only ? (
            <SavedResponseNote
              note={note}
              onSelectCitation={onSelectCitation}
              onEditable={() => void editable(note.id)}
            />
          ) : (
            <NoteEditor
              key={note.id}
              ref={editor}
              onContentChange={onContentChange}
              notebookId={notebookId}
              note={note}
              autoFocus={created === note.id}
              onSaved={replaceNote}
              onClose={() => {
                setCurrent(null);
                setCreated(null);
                void load();
              }}
            />
          )}
          <ConvertToSource
            slots={slots}
            busy={busy}
            hasContent={hasContent([note.id])}
            testId="convert-to-source"
            label="Convert to source"
            onConvert={() => void convert([note.id])}
          />
        </>
      ) : null}
      {assistantNotes.length > 0 ? (
        <NoteAssistantBar
          notebookId={notebookId}
          noteIds={assistantNotes}
          activeSourceIds={activeSourceIds}
          onResult={onAssistantResult}
          beforeRun={flushOpen}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title="Delete note"
          message={`Delete “${deleting.title}”? This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => void removeNote(deleting)}
        />
      ) : null}
    </section>
  );
}
