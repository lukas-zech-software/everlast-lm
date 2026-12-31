"use client";

import type { ReactNode } from "react";
import type { GuestSessionContext } from "../../lib/auth/session.tsx";
import { GuestCountdownBadge } from "./guest-countdown-badge.tsx";
import styles from "./guest.module.css";

/** Remaining time and requests of a guest, with a warning before the token limit ends the demo (FR-GA-07). */
export function GuestStatus({ guest }: { guest: GuestSessionContext }): ReactNode {
  const { quota } = guest;
  const low = quota.tokens_low && !quota.exhausted;
  return (
    <>
      <GuestCountdownBadge
        serverNow={guest.serverNow}
        expiresAt={guest.expiresAt}
        onExpired={guest.markExpired}
      />
      <span
        className={
          quota.requests_left === 0 ? `${styles.badge} ${styles.badgeWarning}` : styles.badge
        }
        data-testid="guest-requests-left"
        title="Each answer, Studio item or note action uses one request"
      >
        {`${String(quota.requests_left)} of ${String(quota.max_requests)} requests left`}
      </span>
      {low ? (
        <p className={styles.lowNotice} data-testid="guest-tokens-low" role="status">
          Your demo is close to its overall AI limit. It may end before all requests are used.
        </p>
      ) : null}
    </>
  );
}
