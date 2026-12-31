"use client";

import { useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import {
  GUEST_FILE_TYPE_MESSAGE,
  type DelegatedConnectionDto,
  type NotebookQuota,
} from "@everlast-lm/contracts";
import { useSession } from "../../lib/auth/session.tsx";
import { GUEST_UPLOAD_ACCEPT, parseGoogleDocumentLink, UPLOAD_ACCEPT } from "./source-helpers.ts";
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

const TABS: ReadonlyArray<{ mode: DialogTab; testId: string; label: string }> = [
  { mode: "upload", testId: "upload-tab", label: "Upload files" },
  { mode: "copied", testId: "copied-text", label: "Copied text" },
  { mode: "web", testId: "add-website", label: "Website" },
  { mode: "video", testId: "add-video", label: "YouTube / Video" },
  { mode: "drive", testId: "add-drive", label: "Google Drive" },
];

function UploadPanel({
  quota,
  busy,
  onUploadFiles,
}: Pick<AddSourcesDialogProps, "quota" | "busy" | "onUploadFiles">): ReactNode {
  const session = useSession();
  const guest = session.status === "signed-in" ? session.guest : undefined;
  const sizeLimit = guest
    ? `Up to ${String(Math.floor(guest.quota.max_source_bytes / 1_000_000))} MB and ${guest.quota.max_source_words.toLocaleString("en-US")} words per source.`
    : "Up to 200 MB and 500,000 words per source.";
  const [dragging, setDragging] = useState(false);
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

  return (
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
        Upload files: PDF, .txt, Markdown, Word (.docx), PowerPoint (.pptx)
        {guest ? null : ", MP3, WAV, M4A"}
      </p>
      <p className={styles.dropzoneHint}>
        {atLimit
          ? `${quota.sources_used} / ${quota.source_limit} sources used. Limit reached.`
          : sizeLimit}
      </p>
      {guest ? <p className={styles.dropzoneHint}>{GUEST_FILE_TYPE_MESSAGE}</p> : null}
      <input
        type="file"
        multiple
        accept={guest ? GUEST_UPLOAD_ACCEPT : UPLOAD_ACCEPT}
        data-testid="file-input"
        disabled={disabled}
        onChange={handleFileChange}
      />
    </div>
  );
}

function CopiedTextPanel({
  disabled,
  text,
  onTextChange,
  onInsert,
}: {
  disabled: boolean;
  text: string;
  onTextChange: (value: string) => void;
  onInsert: () => void;
}): ReactNode {
  return (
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
          onTextChange(e.target.value);
        }}
      />
      <div className={styles.copiedActions}>
        <button
          type="button"
          data-testid="insert-text"
          disabled={disabled || text.trim().length === 0}
          onClick={onInsert}
        >
          Insert
        </button>
      </div>
    </div>
  );
}

function UrlImportPanel({
  kind,
  disabled,
  url,
  canImport,
  onUrlChange,
  onImport,
}: {
  kind: "web" | "video";
  disabled: boolean;
  url: string;
  canImport: boolean;
  onUrlChange: (value: string) => void;
  onImport: () => void;
}): ReactNode {
  return (
    <div className={styles.urlForm}>
      <label htmlFor="source-url-input">
        {kind === "web" ? "Website URL" : "YouTube or Video URL"}
      </label>
      <input
        id="source-url-input"
        type="url"
        data-testid="url-input"
        placeholder={
          kind === "web" ? "https://example.com/article" : "https://www.youtube.com/watch?v=..."
        }
        value={url}
        disabled={disabled}
        onChange={(e) => {
          onUrlChange(e.target.value);
        }}
      />
      <div className={styles.copiedActions}>
        <button
          type="button"
          data-testid="url-import"
          disabled={disabled || url.trim().length === 0 || !canImport}
          onClick={onImport}
        >
          Import
        </button>
      </div>
    </div>
  );
}

type DriveActions = "onImportSource" | "onAuthorizeDrive" | "onDisconnectDrive" | "onPickDriveFile";

type DrivePanelProps = {
  [K in DriveActions]: AddSourcesDialogProps[K] | undefined;
} & {
  busy: boolean;
  disabled: boolean;
  connection: DelegatedConnectionDto | null;
  link: string;
  onLinkChange: (value: string) => void;
};

function DrivePanel({
  busy,
  disabled,
  connection,
  link,
  onLinkChange,
  onImportSource,
  onAuthorizeDrive,
  onDisconnectDrive,
  onPickDriveFile,
}: DrivePanelProps): ReactNode {
  if (!connection) {
    return (
      <div className={styles.driveCard}>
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
      </div>
    );
  }

  const parsed = parseGoogleDocumentLink(link.trim());
  const importDocument = (documentId: string) =>
    onImportSource?.({
      kind: "drive",
      external_document_id: documentId,
      connection_id: connection.id,
    }) ?? Promise.resolve(false);

  const handleImportLink = () => {
    if (disabled || !parsed) return;
    void importDocument(parsed.id).then((accepted) => {
      if (accepted) onLinkChange("");
    });
  };

  const handlePick = () => {
    if (disabled || !onPickDriveFile || !onImportSource) return;
    void onPickDriveFile(connection.id).then((picked) => {
      if (picked) void importDocument(picked.id);
    });
  };

  return (
    <div className={styles.driveCard}>
      <div className={styles.driveAccountRow}>
        <span data-testid="drive-account">
          Connected: {connection.account_label ?? "Google Drive"}
        </span>
        {onDisconnectDrive && (
          <button
            type="button"
            className={styles.secondaryBtn}
            data-testid="drive-disconnect"
            disabled={busy}
            onClick={() => void onDisconnectDrive(connection.id)}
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
          value={link}
          disabled={disabled}
          onChange={(e) => {
            onLinkChange(e.target.value);
          }}
        />
      </div>
      <div className={styles.driveActions}>
        <button
          type="button"
          data-testid="drive-import"
          disabled={disabled || !parsed || !onImportSource}
          onClick={handleImportLink}
        >
          Import link
        </button>
        {onPickDriveFile && (
          <button
            type="button"
            className={styles.secondaryBtn}
            data-testid="drive-picker"
            disabled={disabled}
            onClick={handlePick}
          >
            Choose from Google Drive
          </button>
        )}
      </div>
    </div>
  );
}

export function AddSourcesDialog(props: AddSourcesDialogProps): ReactNode {
  const { open, quota, busy, onClose, onSubmitCopiedText, onImportSource } = props;
  const [mode, setMode] = useState<DialogTab>("upload");
  const [text, setText] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [driveLink, setDriveLink] = useState("");

  if (!open) return null;

  const atLimit = quota.sources_used >= quota.source_limit;
  const disabled = atLimit || busy;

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

  const panel = () => {
    switch (mode) {
      case "upload": {
        return <UploadPanel quota={quota} busy={busy} onUploadFiles={props.onUploadFiles} />;
      }
      case "copied": {
        return (
          <CopiedTextPanel
            disabled={disabled}
            text={text}
            onTextChange={setText}
            onInsert={handleInsertText}
          />
        );
      }
      case "web":
      case "video": {
        return (
          <UrlImportPanel
            kind={mode}
            disabled={disabled}
            url={urlInput}
            canImport={onImportSource !== undefined}
            onUrlChange={setUrlInput}
            onImport={() => {
              handleImportUrl(mode);
            }}
          />
        );
      }
      case "drive": {
        return (
          <DrivePanel
            busy={busy}
            disabled={disabled}
            connection={props.driveConnections?.[0] ?? null}
            link={driveLink}
            onLinkChange={setDriveLink}
            onImportSource={onImportSource}
            onAuthorizeDrive={props.onAuthorizeDrive}
            onDisconnectDrive={props.onDisconnectDrive}
            onPickDriveFile={props.onPickDriveFile}
          />
        );
      }
    }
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
          {TABS.map((tab) => (
            <button
              key={tab.mode}
              type="button"
              data-testid={tab.testId}
              className={mode === tab.mode ? styles.chipActive : styles.chip}
              disabled={tab.mode !== "upload" && atLimit}
              onClick={() => {
                setMode(tab.mode);
                if (tab.mode === "web" || tab.mode === "video") setUrlInput("");
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {panel()}
      </div>
    </div>
  );
}
