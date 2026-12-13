"use client";

import type { ReactElement } from "react";
import type { StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { formatDateTime } from "../../lib/format/format.ts";
import { ArtifactStatusBadge } from "./artifact-status-badge.tsx";
import styles from "./studio.module.css";

/** Polled Studio artifact rows (FR-ST-08/10/18, C-03). Reports have no cancel action (card FR-ST-10). */
export function isPending(row: Pick<StudioArtifactSummaryDto, "status">): boolean {
  return row.status === "Queued" || row.status === "Running";
}

function RowTitle({
  artifact,
  onOpen,
}: {
  artifact: StudioArtifactSummaryDto;
  onOpen: (artifact: StudioArtifactSummaryDto) => void;
}): ReactElement {
  if (isPending(artifact)) {
    return (
      <span className={styles.title} aria-live="polite">
        Generating {artifact.title}...
      </span>
    );
  }
  if (artifact.status !== "Completed") {
    return <span className={styles.title}>{artifact.title}</span>;
  }
  return (
    <button
      type="button"
      className={styles.title}
      data-testid="studio-artifact-open"
      onClick={() => onOpen(artifact)}
    >
      {artifact.title}
    </button>
  );
}

function RowActions({
  artifact,
  canRetry,
  onRetry,
  onCancel,
}: {
  artifact: StudioArtifactSummaryDto;
  canRetry: boolean;
  onRetry: (artifact: StudioArtifactSummaryDto) => void;
  onCancel: (artifact: StudioArtifactSummaryDto) => void;
}): ReactElement | null {
  const report = artifact.plugin_type === "report";
  if (isPending(artifact)) {
    return report ? null : (
      <button type="button" data-testid="studio-cancel" onClick={() => onCancel(artifact)}>
        Cancel
      </button>
    );
  }
  const retryable = artifact.status === "Failed" || (!report && artifact.status === "Cancelled");
  if (!retryable) return null;
  return (
    <>
      <p className={styles.failure}>{artifact.failure?.message ?? "Generation failed."}</p>
      <button
        type="button"
        data-testid={report ? "report-retry" : "studio-retry"}
        disabled={!canRetry}
        title={canRetry ? undefined : "Select at least one source"}
        onClick={() => onRetry(artifact)}
      >
        Retry
      </button>
    </>
  );
}

export function ArtifactList({
  artifacts,
  canRetry,
  onOpen,
  onRetry,
  onCancel,
}: {
  artifacts: readonly StudioArtifactSummaryDto[];
  /** False while the selection is empty: a retry needs an explicit scope (C-02). */
  canRetry: boolean;
  onOpen: (artifact: StudioArtifactSummaryDto) => void;
  onRetry: (artifact: StudioArtifactSummaryDto) => void;
  onCancel: (artifact: StudioArtifactSummaryDto) => void;
}): ReactElement | null {
  if (artifacts.length === 0) return null;
  return (
    <ul className={styles.list} aria-label="Studio outputs">
      {artifacts.map((a) => (
        <li
          key={a.id}
          className={styles.row}
          data-testid="studio-artifact"
          data-artifact-id={a.id}
          data-plugin-type={a.plugin_type}
        >
          <ArtifactStatusBadge status={a.status} />
          <RowTitle artifact={a} onOpen={onOpen} />
          <time className={styles.meta} dateTime={a.updated_at}>
            {formatDateTime(a.updated_at)}
          </time>
          <RowActions artifact={a} canRetry={canRetry} onRetry={onRetry} onCancel={onCancel} />
        </li>
      ))}
    </ul>
  );
}
