"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type ReactElement,
  type Ref,
} from "react";
import type { NoteDto } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { applyMarkdown, MARKDOWN_ACTIONS, type MarkdownAction } from "./markdown-toolbar.ts";
import { useNoteAutosave, type NoteFields, type NoteSaveStatus } from "./use-note-autosave.ts";
import styles from "./notes.module.css";

/**
 * Manual note editor (FR-NM-01; [018-curation-text-studio] T062): title, Markdown toolbar and body with debounced
 * auto-save and local draft recovery; closing flushes pending edits and stays open when they cannot be saved.
 */

const STATUS_TEXT: Record<NoteSaveStatus, string> = {
  idle: "",
  saving: "Saving…",
  saved: "Saved",
  error: "Not saved — changes are kept on this device",
  "offline-draft": "Offline — draft kept on this device",
};

export interface NoteEditorHandle {
  flush: () => Promise<boolean>;
}

export function NoteEditor({
  notebookId,
  note,
  autoFocus = false,
  onSaved,
  onClose,
  ref,
  onContentChange,
}: {
  notebookId: string;
  note: NoteDto;
  autoFocus?: boolean;
  onSaved: (note: NoteDto) => void;
  onClose: () => void;
  ref?: Ref<NoteEditorHandle>;
  onContentChange?: (noteId: string, content: string) => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const content = useRef<HTMLTextAreaElement>(null);
  const save = useCallback(
    async (fields: Partial<NoteFields>, revision: number) =>
      (
        await api.call("updateNote", {
          params: { notebookId, noteId: note.id },
          body: { ...fields, revision },
        })
      ).note,
    [api, notebookId, note.id],
  );
  const { fields, status, edit, flush } = useNoteAutosave(note, save, onSaved);
  useImperativeHandle(ref, () => ({ flush }), [flush]);
  useEffect(() => {
    onContentChange?.(note.id, fields.content_md);
  }, [fields.content_md, note.id, onContentChange]);

  function toolbar(action: MarkdownAction) {
    const el = content.current;
    const start = el?.selectionStart ?? fields.content_md.length;
    const end = el?.selectionEnd ?? start;
    const next = applyMarkdown(fields.content_md, start, end, action);
    if (el) el.value = next.text;
    edit({ content_md: next.text });
    globalThis.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.cursor, next.cursor);
    });
  }

  async function close() {
    if (await flush()) onClose();
  }

  return (
    <article className={styles.editor} data-testid="note-editor" aria-label="Note editor">
      <div className={styles.editorHeader}>
        <input
          data-testid="note-title"
          aria-label="Note title"
          maxLength={200}
          value={fields.title}
          onChange={(e) => edit({ title: e.target.value })}
        />
        <button type="button" data-testid="note-close" onClick={() => void close()}>
          Close
        </button>
      </div>
      <div
        className={styles.toolbar}
        role="toolbar"
        aria-label="Formatting"
        data-testid="note-toolbar"
      >
        {MARKDOWN_ACTIONS.map(({ action, label }) => (
          <button
            key={action}
            type="button"
            data-testid={`toolbar-${action}`}
            aria-label={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toolbar(action)}
          >
            {label}
          </button>
        ))}
      </div>
      <textarea
        ref={content}
        className={styles.textarea}
        data-testid="note-content"
        aria-label="Note content"
        autoFocus={autoFocus}
        value={fields.content_md}
        onChange={(e) => edit({ content_md: e.target.value })}
      />
      <p
        className={styles.saveStatus}
        data-testid="note-save-status"
        data-status={status}
        role="status"
      >
        {STATUS_TEXT[status]}
      </p>
    </article>
  );
}
