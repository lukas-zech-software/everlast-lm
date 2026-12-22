"use client";

import type { ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Visible banner rendered when a guest reaches their AI usage limit (FR-GA-05, FR-GA-06, SC-005).
 */
export function GuestQuotaBanner({ contactEmail }: { contactEmail: string }): ReactNode {
  return (
    <div className={styles.banner} data-testid="guest-quota-banner" role="alert">
      <span>
        Your demo AI usage limit has been reached, so new AI requests are disabled. You can still
        read your existing notebooks, sources, and chat history.
      </span>
      {contactEmail ? (
        <span>
          Contact <a href={`mailto:${contactEmail}`}>{contactEmail}</a> for more access.
        </span>
      ) : null}
    </div>
  );
}
