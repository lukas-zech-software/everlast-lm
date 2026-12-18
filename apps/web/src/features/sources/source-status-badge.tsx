"use client";

import type { ReactNode } from "react";
import {
  assertNever,
  type SourceMediaType,
  type SourceProgress,
  type SourceStatus,
} from "@everlast-lm/contracts";
import styles from "./sources.module.css";

/**
 * Exhaustive typed display for `SourceStatus` and `SourceMediaType` (FR-PL-03 P7, FR-SI-01/05).
 * Adding a new status or media variant in `@everlast-lm/contracts` fails type-checking here.
 */

export function formatSourceStatus(status: SourceStatus, progress?: SourceProgress | null): string {
  switch (status) {
    case "Uploading":
      return "Uploading";
    case "Processing":
      return progress ? `${progress}…` : "Processing";
    case "Ready":
      return progress === "Syncing" ? "Syncing…" : "Ready";
    case "Failed":
      return "Failed";
    default:
      return assertNever(status);
  }
}

export function formatMediaTypeLabel(mediaType: SourceMediaType): string {
  switch (mediaType) {
    case "application/pdf":
      return "PDF";
    case "text/plain":
      return "TXT";
    case "text/markdown":
      return "MD";
    case "copied_text":
      return "Text";
    case "note_markdown":
      return "Note";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "DOCX";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return "PPTX";
    case "audio/mpeg":
    case "audio/wav":
    case "audio/mp4":
      return "Audio";
    case "text/html":
      return "Web";
    case "video_url":
      return "Video";
    default:
      return assertNever(mediaType);
  }
}

export function SourceStatusBadge({
  status,
  mediaType,
  progress,
}: {
  status: SourceStatus;
  mediaType: SourceMediaType;
  progress?: SourceProgress | null | undefined;
}): ReactNode {
  const statusLabel = formatSourceStatus(status, progress);
  const typeLabel = formatMediaTypeLabel(mediaType);
  return (
    <span className={styles.statusGroup}>
      <span className={styles.typeTag}>{typeLabel}</span>
      <span className={styles.statusBadge} data-status={status}>
        {statusLabel}
      </span>
    </span>
  );
}
