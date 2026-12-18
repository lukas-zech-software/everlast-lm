"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { NotebookDto } from "@everlast-lm/contracts";
import { formatDateTime } from "../../lib/format/format.ts";
import { EmojiPicker } from "../preferences/emoji-picker.tsx";
import styles from "./home-page.module.css";

/**
 * Notebook card or list row (FR-041, FR-034, FR-036, FR-WM-02, FR-WM-03): icon (opens the emoji picker), title,
 * modified time, `"<n> sources"` and the pin toggle; opens the notebook; the menu renames inline (Enter or blur
 * saves, Escape cancels) or asks to delete.
 */
export function NotebookCard({
  notebook,
  layout = "grid",
  onOpen,
  onRename,
  onDelete,
  onPin,
  onIcon,
}: {
  notebook: NotebookDto;
  layout?: "grid" | "list";
  onOpen: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onPin: () => void;
  onIcon: (emoji: string) => void;
}): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const sources = notebook.ready_source_count;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(notebook.title);

  /** Enter and the blur that follows when the input unmounts must save only once. */
  const editingRef = useRef(false);

  const finish = (save: boolean) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (save) onRename(draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      finish(false);
    }
  };

  return (
    <li className={layout === "grid" ? styles.card : styles.row}>
      <div className={styles.iconAnchor}>
        <button
          type="button"
          className={styles.icon}
          data-testid="notebook-icon"
          aria-label={`Change icon of ${notebook.title}`}
          onClick={() => setPicking((v) => !v)}
        >
          {notebook.icon_emoji}
        </button>
        {picking ? (
          <EmojiPicker
            onPick={(emoji) => {
              setPicking(false);
              onIcon(emoji);
            }}
            onClose={() => setPicking(false)}
          />
        ) : null}
      </div>
      {editing ? (
        <input
          className={styles.titleInput}
          data-testid="card-title-input"
          aria-label="Notebook title"
          autoFocus
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            finish(true);
          }}
        />
      ) : (
        <button
          type="button"
          className={styles.open}
          data-testid={layout === "grid" ? "notebook-card" : "notebook-row"}
          onClick={onOpen}
        >
          <span className={styles.title} data-testid="card-title">
            {notebook.title}
          </span>
          <span className={styles.updated} data-testid="card-updated">
            {`Updated ${formatDateTime(notebook.updated_at)}`}
          </span>
          <span className={styles.sources} data-testid="card-sources">
            {`${sources} ${sources === 1 ? "source" : "sources"}`}
          </span>
        </button>
      )}
      <button
        type="button"
        className={notebook.is_pinned ? styles.pinned : styles.pin}
        data-testid="notebook-pin"
        aria-pressed={notebook.is_pinned}
        aria-label={notebook.is_pinned ? `Unpin ${notebook.title}` : `Pin ${notebook.title}`}
        onClick={onPin}
      >
        📌
      </button>
      <div className={styles.menuAnchor}>
        <button
          type="button"
          className={styles.menuButton}
          data-testid="card-menu"
          aria-label={`Actions for ${notebook.title}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => {
            setMenuOpen((open) => !open);
          }}
        >
          ⋯
        </button>
        {menuOpen && (
          <ul className={styles.menu} role="menu">
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="card-rename"
                onClick={() => {
                  setMenuOpen(false);
                  setDraft(notebook.title);
                  editingRef.current = true;
                  setEditing(true);
                }}
              >
                Rename
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                data-testid="card-delete"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete();
                }}
              >
                Delete
              </button>
            </li>
          </ul>
        )}
      </div>
    </li>
  );
}
