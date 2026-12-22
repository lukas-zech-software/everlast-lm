"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Live server-synced remaining demo time indicator (FR-GA-02, FR-GA-06, SC-006).
 * Ticks every 60 s normally and every 1 s in the final 5 minutes; shows warning styling below 60 min
 * and fires `onExpired` once when remaining time reaches 0.
 */

const ONE_HOUR_MS = 60 * 60 * 1000;
const FIVE_MIN_MS = 5 * 60 * 1000;

function formatRemaining(ms: number): string {
  if (ms <= 0) return "0m";
  const totalSeconds = Math.ceil(ms / 1000);
  if (ms <= FIVE_MIN_MS) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  }
  const totalMinutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

export function GuestCountdownBadge({
  serverNow,
  expiresAt,
  onExpired,
}: {
  serverNow: string;
  expiresAt: string;
  onExpired: () => void;
}): ReactNode {
  const offsetRef = useRef(Date.parse(serverNow) - Date.now());
  const expiredFiredRef = useRef(false);
  const expiresMs = Date.parse(expiresAt);

  const computeRemaining = () => Math.max(0, expiresMs - (Date.now() + offsetRef.current));
  const [remainingMs, setRemainingMs] = useState<number>(computeRemaining);

  useEffect(() => {
    offsetRef.current = Date.parse(serverNow) - Date.now();
    expiredFiredRef.current = false;
    setRemainingMs(Math.max(0, Date.parse(expiresAt) - (Date.now() + offsetRef.current)));
  }, [serverNow, expiresAt]);

  useEffect(() => {
    if (remainingMs <= 0) {
      if (!expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpired();
      }
      return;
    }
    const tickMs = remainingMs <= FIVE_MIN_MS ? 1_000 : 60_000;
    const id = setInterval(() => {
      const next = Math.max(0, expiresMs - (Date.now() + offsetRef.current));
      setRemainingMs(next);
      if (next <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpired();
      }
    }, tickMs);
    return () => clearInterval(id);
  }, [remainingMs <= FIVE_MIN_MS, remainingMs <= 0, expiresMs, onExpired]);

  const warning = remainingMs < ONE_HOUR_MS;
  return (
    <span
      className={warning ? `${styles.badge} ${styles.badgeWarning}` : styles.badge}
      data-testid="guest-countdown"
      data-warning={warning ? "true" : "false"}
      role="status"
      aria-live="off"
      title={`Demo session expires at ${new Date(expiresMs).toLocaleString()}`}
    >
      Demo time left: {formatRemaining(remainingMs)}
    </span>
  );
}
