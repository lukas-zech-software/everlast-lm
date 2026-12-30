"use client";

import { useState, type ReactNode } from "react";
import styles from "./guest.module.css";

/**
 * Mandatory Welcome & Legal/Tracking Disclaimer screen shown on first guest activation (FR-GA-03, FR-GA-06).
 * Blocks workspace access until the guest explicitly checks acknowledgement and submits.
 */
function formatRemainingWindow(
  serverNow: string | undefined,
  expiresAt: string | undefined,
): string | null {
  if (!serverNow || !expiresAt) return null;
  const remainingMs = Math.max(0, Date.parse(expiresAt) - Date.parse(serverNow));
  if (!Number.isFinite(remainingMs)) return null;
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

export function GuestDisclaimerScreen({
  sessionDurationHours,
  serverNow,
  expiresAt,
  requestsLeft,
  contactEmail,
  onAccept,
}: {
  sessionDurationHours: number;
  serverNow?: string | undefined;
  expiresAt?: string | undefined;
  requestsLeft: number;
  contactEmail: string;
  onAccept: () => Promise<void>;
}): ReactNode {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remainingLabel = formatRemainingWindow(serverNow, expiresAt);

  const handleSubmit = async () => {
    if (!checked || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onAccept();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not record disclaimer acknowledgement. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.screen} data-testid="guest-disclaimer-screen">
      <section className={styles.card}>
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h1>Welcome to the Everlast LM Demo</h1>
        <p>
          You have been granted time-limited demo access for{" "}
          <strong>{sessionDurationHours} hours</strong>
          {remainingLabel ? (
            <>
              {" "}
              (<strong>{remainingLabel}</strong> remaining)
            </>
          ) : null}
          . Before entering the workspace, please review and acknowledge the following terms:
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Time-limited demo:</strong> Your session expires automatically after{" "}
            {sessionDurationHours} hours and cannot be reopened with the same link.
          </li>
          <li>
            <strong>Limited AI use:</strong>{" "}
            {`You have ${String(requestsLeft)} AI requests. Each answer, Studio item or note action uses one. Refused questions and errors use none.`}
          </li>
          <li>
            <strong>Technical tracking &amp; no personal data:</strong> All prompts, uploaded
            sources, notes, and interactions entered during this demo session will be logged and
            tracked for technical evaluation and debugging.{" "}
            <strong>
              Do not enter any personal information, confidential data, or secrets. Do not upload
              any sensitive data!
            </strong>
          </li>
          <li>
            <strong>No warranty or liability:</strong> This demo is provided &ldquo;as is&rdquo; for
            evaluation purposes only; we are not responsible or liable for generated outputs, data
            loss, or any decisions made from demo content.
          </li>
        </ul>
        <label className={styles.checkboxRow}>
          <input
            type="checkbox"
            data-testid="guest-disclaimer-checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
          />
          <span>
            I understand this is a time-limited demo, that my demo data will be logged and tracked
            for technical reasons, that I must not enter personal information, and that the demo is
            provided without liability.
          </span>
        </label>
        {error ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
        <div className={styles.actions}>
          <button
            type="button"
            data-variant="primary"
            data-testid="guest-disclaimer-accept"
            disabled={!checked || busy}
            onClick={() => void handleSubmit()}
          >
            {busy ? "Continuing…" : "Continue to demo"}
          </button>
        </div>
        {contactEmail ? (
          <p className={styles.contact}>
            Questions or feedback? Contact <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.
          </p>
        ) : null}
      </section>
    </main>
  );
}
