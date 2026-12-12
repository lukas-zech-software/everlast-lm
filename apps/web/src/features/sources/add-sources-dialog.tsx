"use client";

import { useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import type { DelegatedConnectionDto, NotebookQuota } from "@everlast-lm/contracts";
import { parseGoogleDocumentLink, UPLOAD_ACCEPT } from "./source-helpers.ts";
import styles from "./sources.module.css";

/**
 * Add sources modal (FR-SI-01 Subset A + B, FR-WM-07, D11): file upload (PDF, .txt, Markdown,
 * DOCX, PPTX, MP3/WAV/M4A), copied text, website URL, video URL, and delegated Google Drive import.
 */

export type ImportSourcePayload =
  | { kind: "web"; url: string }
  | { kind: "video"; url: string }
  | { kind: "drive"; external_document_id: string; connection_id: string };

export interface AddSourcesDialogProps {
  open: boolean;
  quota: NotebookQuota;
  busy: boolean;
  onClose: () => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  /** Resolves `true` once the source was created; on `false` the dialog restores the pasted text. */
  onSubmitCopiedText: (text: string) => Promise<boolean>;
  onImportSource?: (input: ImportSourcePayload) => Promise<boolean>;
  driveConnections?: readonly DelegatedConnectionDto[];
  onAuthorizeDrive?: () => Promise<void>;
  onDisconnectDrive?: (connectionId: string) => Promise<void>;
  onPickDriveFile?: (connectionId: string) => Promise<{ id: string } | null>;
}

type DialogTab = "upload" | "copied" | "web" | "video" | "drive";

export function AddSourcesDialog({
  open,
  quota,
  busy,
  onClose,
  onUploadFiles,
  onSubmitCopiedText,
  onImportSource,
  driveConnections = [],
  onAuthorizeDrive,
  onDisconnectDrive,
  onPickDriveFile,
}: AddSourcesDialogProps): ReactNode {
  const [mode, setMode] = useState<DialogTab>("upload");
  const [text, setText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [driveLink, setDriveLink] = useState("");
  const [dragging, setDragging] = useState(false);

  if (!open) return null;

  const atLimit = quota.sources_used >= quota.source_limit;
  const disabled = atLimit || busy;
  const activeConnection = driveConnections[0] ?? null;
  const parsedDrive = parseGoogleDocumentLink(driveLink.trim());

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

  const handleImportUrl = (kind: "web" | "video") => {
    const trimmed = urlInput.trim();
    if (disabled || !trimmed || !onImportSource) return;
    void onImportSource({ kind, url: trimmed }).then((accepted) => {
      if (accepted) setUrlInput("");
    });
  };

  const handleImportDriveLink = () => {
    if (disabled || !activeConnection || !parsedDrive || !onImportSource) return;
    void onImportSource({
      kind: "drive",
      external_document_id: parsedDrive.id,
      connection_id: activeConnection.id,
    }).then((accepted) => {
      if (accepted) setDriveLink("");
    });
  };

  const handlePickDrive = () => {
    if (disabled || !activeConnection || !onPickDriveFile || !onImportSource) return;
    void onPickDriveFile(activeConnection.id).then((picked) => {
      if (!picked) return;
      void onImportSource({
        kind: "drive",
        external_document_id: picked.id,
        connection_id: activeConnection.id,
      });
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
          <button
            type="button"
            data-testid="add-website"
            className={mode === "web" ? styles.chipActive : styles.chip}
            disabled={atLimit}
            onClick={() => {
              setMode("web");
              setUrlInput("");
            }}
          >
            Website
          </button>
          <button
            type="button"
            data-testid="add-video"
            className={mode === "video" ? styles.chipActive : styles.chip}
            disabled={atLimit}
            onClick={() => {
              setMode("video");
              setUrlInput("");
            }}
          >
            YouTube / Video
          </button>
          <button
            type="button"
            data-testid="add-drive"
            className={mode === "drive" ? styles.chipActive : styles.chip}
            disabled={atLimit}
            onClick={() => {
              setMode("drive");
            }}
          >
            Google Drive
          </button>
        </div>

        {mode === "upload" && (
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
            <p className={styles.dropzonePrompt}>
              Upload files: PDF, .txt, Markdown, Word (.docx), PowerPoint (.pptx), MP3, WAV, M4A
            </p>
            <p className={styles.dropzoneHint}>
              {atLimit
                ? `${quota.sources_used} / ${quota.source_limit} sources used. Limit reached.`
                : "Up to 200 MB and 500,000 words per source."}
            </p>
            <input
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              data-testid="file-input"
              disabled={disabled}
              onChange={handleFileChange}
            />
          </div>
        )}

        {mode === "copied" && (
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

        {(mode === "web" || mode === "video") && (
          <div className={styles.urlForm}>
            <label htmlFor="source-url-input">
              {mode === "web" ? "Website URL" : "YouTube or Video URL"}
            </label>
            <input
              id="source-url-input"
              type="url"
              data-testid="url-input"
              placeholder={
                mode === "web" ? "https://example.com/article" : "https://www.youtube.com/watch?v=..."
              }
              value={urlInput}
              disabled={disabled}
              onChange={(e) => {
                setUrlInput(e.target.value);
              }}
            />
            <div className={styles.copiedActions}>
              <button
                type="button"
                data-testid="url-import"
                disabled={disabled || urlInput.trim().length === 0 || !onImportSource}
                onClick={() => {
                  handleImportUrl(mode);
                }}
              >
                Import
              </button>
            </div>
          </div>
        )}

        {mode === "drive" && (
          <div className={styles.driveCard}>
            {!activeConnection ? (
              <>
                <p className={styles.dropzoneHint}>
                  Connect your Google Drive account to import Docs or Slides with your own delegation.
                </p>
                <div className={styles.driveActions}>
                  <button
                    type="button"
                    data-testid="drive-connect"
                    disabled={disabled || !onAuthorizeDrive}
                    onClick={() => {
                      if (onAuthorizeDrive) void onAuthorizeDrive();
                    }}
                  >
                    Connect Google Drive
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.driveAccountRow}>
                  <span data-testid="drive-account">
                    Connected: {activeConnection.account_label ?? "Google Drive"}
                  </span>
                  {onDisconnectDrive && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      data-testid="drive-disconnect"
                      disabled={busy}
                      onClick={() => void onDisconnectDrive(activeConnection.id)}
                    >
                      Disconnect
                    </button>
                  )}
                </div>
                <div className={styles.urlForm}>
                  <label htmlFor="drive-link-input">Google Docs or Slides link</label>
                  <input
                    id="drive-link-input"
                    type="url"
                    data-testid="drive-link"
                    placeholder="https://docs.google.com/document/d/..."
                    value={driveLink}
                    disabled={disabled}
                    onChange={(e) => {
                      setDriveLink(e.target.value);
                    }}
                  />
                </div>
                <div className={styles.driveActions}>
                  <button
                    type="button"
                    data-testid="drive-import"
                    disabled={disabled || !parsedDrive || !onImportSource}
                    onClick={handleImportDriveLink}
                  >
                    Import link
                  </button>
                  {onPickDriveFile && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      data-testid="drive-picker"
                      disabled={disabled}
                      onClick={handlePickDrive}
                    >
                      Choose from Google Drive
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
