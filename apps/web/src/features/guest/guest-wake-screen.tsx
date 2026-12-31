"use client";

import type { ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Wake-up loading view shown while Cloud SQL starts on demand (`POST /guest/wake` -> 202 starting)
 * (FR-GA-04, FR-GA-06).
 */
const DEFAULT_WAKE_MESSAGE =
  "The demo database wakes up on demand to avoid idle cloud costs. This usually takes about 4 minutes.";

export function GuestWakeScreen({
  message = DEFAULT_WAKE_MESSAGE,
  contactEmail,
  onRetry,
}: {
  message?: string | undefined;
  contactEmail?: string | undefined;
  onRetry?: (() => void) | undefined;
}): ReactNode {
  return (
    <main className={styles.screen} data-testid="guest-wake-screen">
      <section className={styles.card} role="status" aria-live="polite">
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h1>Starting demo environment…</h1>
        <p>{message}</p>
        {message === DEFAULT_WAKE_MESSAGE ? (
          <p>
            The delay is a known limitation of on-demand starts and stops on Google Cloud’s low-cost
            Cloud SQL tier. Avoiding it would require paying for continuous database availability.
          </p>
        ) : null}
        {onRetry ? (
          <div className={styles.actions}>
            <button type="button" data-testid="guest-wake-retry" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : null}
        {contactEmail ? (
          <p className={styles.contact}>
            Need help? Contact <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          </p>
        ) : null}
      </section>
    </main>
  );
}
