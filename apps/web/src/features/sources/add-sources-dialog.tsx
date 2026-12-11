"use client";

import { useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import type { NotebookQuota } from "@everlast-lm/contracts";
import styles from "./sources.module.css";

/**
 * Add sources modal (FR-SI-01 Subset A, FR-WM-07): drag-and-drop / file picker for PDF, .txt, Markdown
 * and "Copied text" dialog (`"Pasted text"`), disabled when notebook capacity reaches `source_limit`.
 */

export interface AddSourcesDialogProps {
  open: boolean;
  quota: NotebookQuota;
  busy: boolean;
  onClose: () => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  /** Resolves `true` once the source was created; on `false` the dialog restores the pasted text. */
  onSubmitCopiedText: (text: string) => Promise<boolean>;
}

export function AddSourcesDialog({
  open,
  quota,
  busy,
  onClose,
  onUploadFiles,
  onSubmitCopiedText,
}: AddSourcesDialogProps): ReactNode {
  const [mode, setMode] = useState<"upload" | "copied">("upload");
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);

  if (!open) return null;

  const atLimit = quota.sources_used >= quota.source_limit;
  const disabled = atLimit || busy;

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    void onUploadFiles([...fileList]);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleFiles(event.target.files);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    handleFiles(event.dataTransfer.files);
  };

  const handleInsertText = () => {
    if (disabled || text.trim().length === 0) return;
    const value = text;
    setText("");
    void onSubmitCopiedText(value).then((created) => {
      if (!created) setText((current) => (current === "" ? value : current));
    });
  };

  return (
    <div className={styles.backdrop}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-sources-title"
        data-testid="add-sources-modal"
      >
        <header className={styles.dialogHeader}>
          <h2 id="add-sources-title">Add sources</h2>
          <button
            type="button"
            data-testid="close-add-sources"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className={styles.chipRow}>
          <button
            type="button"
            data-testid="upload-tab"
            className={mode === "upload" ? styles.chipActive : styles.chip}
            onClick={() => {
              setMode("upload");
            }}
          >
            Upload files
          </button>
          <button
            type="button"
            data-testid="copied-text"
            className={mode === "copied" ? styles.chipActive : styles.chip}
            disabled={atLimit}
            onClick={() => {
              setMode("copied");
            }}
          >
            Copied text
          </button>
        </div>

        {mode === "upload" ? (
          <div
            className={dragging ? styles.dropzoneActive : styles.dropzone}
            data-testid="upload-dropzone"
            data-disabled={atLimit ? "true" : undefined}
            onDragOver={(e) => {
              e.preventDefault();
              if (!disabled) setDragging(true);
            }}
            onDragLeave={() => {
              setDragging(false);
            }}
            onDrop={handleDrop}
          >
            <p className={styles.dropzonePrompt}>Upload files: PDF, .txt, Markdown</p>
            <p className={styles.dropzoneHint}>
              {atLimit
                ? `${quota.sources_used} / ${quota.source_limit} sources used. Limit reached.`
                : "Up to 200 MB and 500,000 words per source."}
            </p>
            <input
              type="file"
              multiple
              accept=".pdf,.txt,.md,.markdown"
              data-testid="file-input"
              disabled={disabled}
              onChange={handleFileChange}
            />
          </div>
        ) : (
          <div className={styles.copiedForm}>
            <label htmlFor="copied-text-area">Paste text</label>
            <textarea
              id="copied-text-area"
              rows={8}
              data-testid="paste-text"
              placeholder="Paste clipboard text here…"
              value={text}
              disabled={disabled}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
            <div className={styles.copiedActions}>
              <button
                type="button"
                data-testid="insert-text"
                disabled={disabled || text.trim().length === 0}
                onClick={handleInsertText}
              >
                Insert
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
