import type { ReactNode } from "react";
import type { NotebookListResponse } from "@everlast-lm/contracts";
import { formatCount } from "../../lib/format/format.ts";
import styles from "./home-page.module.css";

/**
 * Notebook occupancy (FR-041, FR-044, FR-030): the server-reported contract fields formatted with `formatCount`, so a
 * scalar change in the contract fails type-checking here (proof P3).
 */
export function NotebookCounter({
  list,
}: {
  list: Pick<NotebookListResponse, "notebooks_used" | "notebook_limit">;
}): ReactNode {
  return (
    <p className={styles.counter} data-testid="notebook-counter">
      {`${formatCount(list.notebooks_used)} / ${formatCount(list.notebook_limit)} notebooks`}
    </p>
  );
}
