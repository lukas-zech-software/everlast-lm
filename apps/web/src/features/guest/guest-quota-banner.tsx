"use client";

import type { ReactNode } from "react";
import type { GuestLimitKind } from "@everlast-lm/contracts";
import styles from "./guest.module.css";

const REACHED: Record<GuestLimitKind, string> = {
  requests: "You have used all of your demo's AI requests.",
  tokens: "Your demo has reached its overall AI limit, although requests may be left.",
};

/**
 * Notice when a guest has used up the allowance; it names the limit (FR-GA-05, FR-GA-06, FR-GA-07).
 */
export function GuestQuotaBanner({
  contactEmail,
  limit,
}: {
  contactEmail: string;
  limit: GuestLimitKind | null;
}): ReactNode {
  return (
    <div className={styles.banner} data-testid="guest-quota-banner" role="alert">
      <span>
        {limit ? REACHED[limit] : "Your demo AI usage limit has been reached."} New AI requests are
        disabled. You can still read your notebooks, sources, notes, Studio items and chat history.
      </span>
      {contactEmail ? (
        <span>
          Contact <a href={`mailto:${contactEmail}`}>{contactEmail}</a> for more access.
        </span>
      ) : null}
    </div>
  );
}
