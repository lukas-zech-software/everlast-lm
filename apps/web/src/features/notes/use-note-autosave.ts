"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NoteDto } from "@everlast-lm/contracts";
import { ApiUnavailableError } from "../../lib/api/errors.ts";

/**
 * Debounced note auto-save with a local draft (FR-NM-01; [018-curation-text-studio] T062). Every edit is written to
 * `localStorage` first and saved after a 500 ms typing pause (persisted within 1.0 s); a failed save keeps the draft
 * with `error` (or `offline-draft` when the API is unreachable) and never reports `saved`; reopening a note with a
 * draft restores and saves it. `flush` saves pending edits now and reports whether everything is persisted.
 */

export type NoteSaveStatus = "idle" | "saving" | "saved" | "error" | "offline-draft";

export interface NoteFields {
  title: string;
  content_md: string;
}

interface Draft extends NoteFields {
  revision: number;
}

export const NOTE_SAVE_DEBOUNCE_MS = 500;
export const draftKey = (noteId: string): string => `everlast.note-draft.${noteId}`;

function readDraft(noteId: string): Draft | null {
  try {
    const raw = globalThis.localStorage.getItem(draftKey(noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Draft>;
    return typeof parsed.title === "string" && typeof parsed.content_md === "string"
      ? { title: parsed.title, content_md: parsed.content_md, revision: parsed.revision ?? 0 }
      : null;
  } catch {
    return null;
  }
}

function writeDraft(noteId: string, draft: Draft | null): void {
  try {
    if (draft) globalThis.localStorage.setItem(draftKey(noteId), JSON.stringify(draft));
    else globalThis.localStorage.removeItem(draftKey(noteId));
  } catch {
    // Storage full or blocked: the in-memory edit still saves.
  }
}

export function useNoteAutosave(
  note: NoteDto,
  save: (fields: Partial<NoteFields>, revision: number) => Promise<NoteDto>,
  onSaved: (note: NoteDto) => void,
): {
  fields: NoteFields;
  status: NoteSaveStatus;
  edit: (patch: Partial<NoteFields>) => void;
  flush: () => Promise<boolean>;
} {
  const initialDraft = useRef(readDraft(note.id));
  const [fields, setFields] = useState<NoteFields>(() => ({
    title: initialDraft.current?.title ?? note.title,
    content_md: initialDraft.current?.content_md ?? note.content_md,
  }));
  const [status, setStatus] = useState<NoteSaveStatus>(
    initialDraft.current ? "offline-draft" : "idle",
  );
  const latest = useRef(fields);
  const revision = useRef(initialDraft.current?.revision ?? note.revision);
  const dirty = useRef(initialDraft.current !== null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);

  const persist = useCallback(async (): Promise<boolean> => {
    while (inFlight.current) await inFlight.current;
    if (!dirty.current) return true;
    const snapshot = latest.current;
    dirty.current = false;
    setStatus("saving");
    const run = (async () => {
      try {
        const title = snapshot.title.trim();
        const saved = await save(
          { ...(title ? { title } : {}), content_md: snapshot.content_md },
          revision.current,
        );
        revision.current = saved.revision;
        onSaved(saved);
        if (dirty.current) {
          writeDraft(note.id, { ...latest.current, revision: revision.current });
          return false;
        }
        writeDraft(note.id, null);
        setStatus("saved");
        return true;
      } catch (err) {
        dirty.current = true;
        const offline = err instanceof ApiUnavailableError || !globalThis.navigator.onLine;
        setStatus(offline ? "offline-draft" : "error");
        return false;
      }
    })();
    inFlight.current = run;
    try {
      return await run;
    } finally {
      inFlight.current = null;
    }
  }, [note.id, save, onSaved]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      // Edits that arrive during a save re-schedule themselves through `edit`.
      void persist();
    }, NOTE_SAVE_DEBOUNCE_MS);
  }, [persist]);

  const edit = useCallback(
    (patch: Partial<NoteFields>) => {
      const next = { ...latest.current, ...patch };
      latest.current = next;
      dirty.current = true;
      setFields(next);
      setStatus("saving");
      writeDraft(note.id, { ...next, revision: revision.current });
      schedule();
    },
    [note.id, schedule],
  );

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return persist();
  }, [persist]);

  useEffect(() => {
    if (initialDraft.current) schedule();
  }, [schedule]);

  const flushOnUnmount = useRef(flush);
  flushOnUnmount.current = flush;
  useEffect(
    () => () => {
      void flushOnUnmount.current();
    },
    [],
  );

  return { fields, status, edit, flush };
}
