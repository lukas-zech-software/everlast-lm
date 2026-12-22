"use client";

import type { ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Non-enumerating screen for invalid, expired, revoked, or already-used invitation links
 * (FR-GA-01, FR-GA-06, SC-001, SC-006).
 */
const DEFAULT_INVALID_MESSAGE =
  "This invitation link is invalid, expired, or has already been used. Each invitation link can only be activated once.";

export function GuestInvalidScreen({
  contactEmail,
  message = DEFAULT_INVALID_MESSAGE,
}: {
  contactEmail: string;
  message?: string | undefined;
}): ReactNode {
  return (
    <main className={styles.screen} data-testid="guest-invalid-screen">
      <section className={styles.card} role="alert">
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h1>Invitation link unavailable</h1>
        <p>{message}</p>
        {contactEmail ? (
          <p className={styles.contact}>
            Need a new invitation? Contact <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          </p>
        ) : null}
      </section>
    </main>
  );
}
