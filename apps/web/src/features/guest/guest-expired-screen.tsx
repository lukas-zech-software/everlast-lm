"use client";

import type { ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Shown when a guest demo session has expired or been revoked (FR-GA-02, FR-GA-06, SC-006).
 */
export function GuestExpiredScreen({ contactEmail }: { contactEmail: string }): ReactNode {
  return (
    <main className={styles.screen} data-testid="guest-expired-screen">
      <section className={styles.card} role="alert">
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h1>Demo session expired</h1>
        <p>
          Your time-limited demo access has ended and this guest session is now closed. Thank you
          for trying Everlast LM.
        </p>
        {contactEmail ? (
          <p className={styles.contact}>
            Want extended access or have feedback? Contact{" "}
            <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          </p>
        ) : null}
      </section>
    </main>
  );
}
