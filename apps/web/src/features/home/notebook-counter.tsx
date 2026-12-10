import type { ReactNode } from "react";
import { formatCount } from "../../lib/format/format.ts";
import styles from "./home-page.module.css";

/** Notebook occupancy (FR-041, FR-044, FR-030): server-reported numbers formatted with `formatCount`. */
export function NotebookCounter({ used, limit }: { used: number; limit: number }): ReactNode {
  return (
    <p className={styles.counter} data-testid="notebook-counter">
      {`${formatCount(used)} / ${formatCount(limit)} notebooks`}
    </p>
  );
}
