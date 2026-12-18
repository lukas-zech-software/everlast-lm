"use client";

import type { ReactElement } from "react";
import { assertNever, type StudioJobStatus } from "@everlast-lm/contracts";
import styles from "./studio.module.css";

/**
 * Studio artifact status (FR-ST-10, C-03; [018-curation-text-studio] T055). The switch is exhaustive over the
 * frozen `C-03` lifecycle: a new status fails type-checking here (`assertNever`, type proof P9).
 */
export function statusLabel(status: StudioJobStatus): string {
  switch (status) {
    case "Queued":
      return "Queued";
    case "Running":
      return "Generating";
    case "Completed":
      return "Ready";
    case "Failed":
      return "Failed";
    case "Cancelled":
      return "Cancelled";
    default:
      return assertNever(status);
  }
}

export function ArtifactStatusBadge({ status }: { status: StudioJobStatus }): ReactElement {
  return (
    <span className={styles.badge} data-testid="artifact-status-badge" data-status={status}>
      {statusLabel(status)}
    </span>
  );
}
