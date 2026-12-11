"use client";
import type { ReactElement } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HydratedCitationDto, NoteDto, SourceDto } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { SavedResponseNote } from "./saved-response-note.tsx";
import { ConvertToSource } from "./convert-to-source.tsx";
import styles from "./notes.module.css";
/** Notes host and snapshot conversion (FR-NM-02/03, T035); all requests use the typed API client. */
export function NotesPanel({
  notebookId,
  openedNote,
  slots,
  onSelectCitation,
  onConverted,
}: {
  notebookId: string;
  openedNote: { id: string; sequence: number } | null;
  slots: { used: number; limit: number };
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onConverted: (source: SourceDto) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [notes, setNotes] = useState<NoteDto[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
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
    if (openedNote) {
      setCurrent(openedNote.id);
      void load();
    }
  }, [openedNote, load]);
  const note = notes.find((n) => n.id === current);
  const hasContent = (ids: readonly string[]) =>
    notes.some((n) => ids.includes(n.id) && n.content_md.trim().length > 0);
  async function convert(ids: string[] | "all") {
    if (busy) return;
    setBusy(true);
    try {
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
  async function editable(noteId: string) {
    try {
      const result = await api.call("convertNoteToEditable", { params: { notebookId, noteId } });
      await load();
      setCurrent(result.note.id);
    } catch (err) {
      toast(messageOf(err));
    }
  }
  return (
    <section className={styles.panel} aria-label="Notes">
      <h2>Notes</h2>
      {error ? (
        <div role="alert">
          {error}
          <button onClick={() => void load()}>Retry</button>
        </div>
      ) : null}
      {notes.length === 0 && !error ? <p>Save a chat answer to keep it here.</p> : null}
      <ul className={styles.list}>
        {notes.map((n) => (
          <li className={styles.row} key={n.id} data-testid="note-item">
            <input
              type="checkbox"
              data-testid="note-select"
              aria-label={`Select ${n.title}`}
              checked={selected.includes(n.id)}
              onChange={(e) =>
                setSelected((ids) =>
                  e.target.checked ? [...ids, n.id] : ids.filter((id) => id !== n.id),
                )
              }
            />
            <button type="button" onClick={() => setCurrent(n.id)}>
              {n.title}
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
            <article>
              <h3>{note.title}</h3>
              <div className={styles.content}>{note.content_md}</div>
            </article>
          )}
          <ConvertToSource
            slots={slots}
            busy={busy}
            hasContent={note.content_md.trim().length > 0}
            testId="convert-to-source"
            label="Convert to source"
            onConvert={() => void convert([note.id])}
          />
        </>
      ) : null}
    </section>
  );
}
