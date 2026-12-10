"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { NotebookDto } from "@everlast-lm/contracts";
import { formatDateTime } from "../../lib/format/format.ts";
import styles from "./home-page.module.css";

/**
 * Notebook card (FR-041, FR-034, FR-036): opens the notebook; the menu renames inline (Enter or blur saves, Escape
 * cancels) or asks to delete.
 */
export function NotebookCard({
  notebook,
  onOpen,
  onRename,
  onDelete,
}: {
  notebook: NotebookDto;
  onOpen: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false);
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
    <li className={styles.card}>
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
        <button type="button" className={styles.open} data-testid="notebook-card" onClick={onOpen}>
          <span className={styles.title} data-testid="card-title">
            {notebook.title}
          </span>
          <span className={styles.updated} data-testid="card-updated">
            {`Updated ${formatDateTime(notebook.updated_at)}`}
          </span>
        </button>
      )}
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
