import type { ReactNode } from "react";
import styles from "./workspace-page.module.css";

/**
 * "Add sources" frame (FR-033): opens right after a notebook is created. In 4.5.1 it has a title, a close button
 * and placeholder text; the upload controls arrive with 4.5.2.
 */
export function AddSourcesDialog({ onClose }: { onClose: () => void }): ReactNode {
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
        <p className={styles.placeholder}>
          Sources give your notebook its knowledge. Adding sources becomes available soon.
        </p>
      </div>
    </div>
  );
}
