import type { ReactElement, ReactNode } from "react";
import { DeleteAction } from "./structured-artifact.tsx";
import styles from "./studio.module.css";

/** Header of the pedagogy and visual viewers: back, title, AI label, actions and delete (FR-ST-12..17). */

export interface ViewerChrome {
  title: string;
  onClose: () => void;
  onDelete: () => void;
}

export function ViewerFrame({
  title,
  onClose,
  onDelete,
  testId,
  actions,
  children,
}: ViewerChrome & {
  testId: string;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  return (
    <article className={styles.viewer} data-testid={testId} aria-label={title}>
      <header className={styles.viewerActions}>
        <button type="button" data-testid="studio-viewer-close" onClick={onClose}>
          Back
        </button>
        <h3 className={styles.title} data-testid="studio-report-title">
          {title}
        </h3>
        <span className={styles.meta}>AI-generated</span>
        {actions}
      </header>
      {children}
      <DeleteAction title={title} onDelete={onDelete} />
    </article>
  );
}
