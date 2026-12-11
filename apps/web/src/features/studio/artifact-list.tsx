"use client";

import type { ReactElement } from "react";
import type { StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { formatDateTime } from "../../lib/format/format.ts";
import { ArtifactStatusBadge } from "./artifact-status-badge.tsx";
import styles from "./studio.module.css";

/** Polled Studio artifact rows (FR-ST-10, C-03; T055). Reports have no cancel action (card FR-ST-10). */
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

export function ArtifactList({
  artifacts,
  canRetry,
  onOpen,
  onRetry,
}: {
  artifacts: readonly StudioArtifactSummaryDto[];
  /** False while the selection is empty: a retry needs an explicit scope (C-02). */
  canRetry: boolean;
  onOpen: (artifact: StudioArtifactSummaryDto) => void;
  onRetry: (artifact: StudioArtifactSummaryDto) => void;
}): ReactElement | null {
  if (artifacts.length === 0) return null;
  return (
    <ul className={styles.list} aria-label="Studio outputs">
      {artifacts.map((a) => (
        <li key={a.id} className={styles.row} data-testid="studio-artifact">
          <ArtifactStatusBadge status={a.status} />
          <RowTitle artifact={a} onOpen={onOpen} />
          <time className={styles.meta} dateTime={a.updated_at}>
            {formatDateTime(a.updated_at)}
          </time>
          {a.status === "Failed" ? (
            <>
              <p className={styles.failure}>{a.failure?.message ?? "Generation failed."}</p>
              <button
                type="button"
                data-testid="report-retry"
                disabled={!canRetry}
                title={canRetry ? undefined : "Select at least one source"}
                onClick={() => onRetry(a)}
              >
                Retry
              </button>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
