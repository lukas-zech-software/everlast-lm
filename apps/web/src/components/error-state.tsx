import type { ReactNode } from "react";
import styles from "./error-state.module.css";

/** Visible failure with a retry (FR-023): never a blank page. */
export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}): ReactNode {
  return (
    <section className={styles.state} data-testid="error-state" role="alert">
      <p>{message}</p>
      <button type="button" data-testid="error-retry" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}
