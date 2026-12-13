"use client";

import { useEffect, useState, type ReactElement } from "react";
import type { VisibleChatMessageDto } from "@everlast-lm/contracts";
import styles from "./code-execution.module.css";

/**
 * Computed results, charts and the executed-code drawer (FR-GC-08, FR-GC-06, FR-PL-02; specs/019 T036).
 * Code, stdout and stderr are React text nodes, never HTML. Charts are fetched with the caller's bearer token and
 * shown from a local blob URL; only published final-attempt charts are ever requested.
 */

export const RUNNING_CODE_LABEL = "Running code…";
const COMPUTED_MARKER = " (Computed)";

type Trace = NonNullable<VisibleChatMessageDto["code_execution_trace"]>;
type Attempt = Trace["attempts"][number];
export type FetchChart = (path: string) => Promise<Blob>;

const REASON: Record<NonNullable<Attempt["terminal_reason"]>, string> = {
  Succeeded: "Succeeded",
  PythonException: "Failed with an error",
  ExecutionTimeout: "Stopped after 15 seconds",
  MemoryLimitExceeded: "Stopped: memory limit",
  TemporaryStorageLimit: "Stopped: file limit",
  SecurityViolation: "Blocked by sandbox policy",
  InvalidOutput: "Returned no valid result",
  CitationInvalid: "Referred to data outside the sources",
  ExecutionOutcomeUnknown: "Outcome unknown",
  ProviderUnavailable: "Sandbox unavailable",
  GenerationCancelled: "Cancelled",
  ScopeChanged: "Sources changed",
  AccessRevoked: "Access revoked",
};

/** Text with every " (Computed)" marker replaced by an individual "Computed" label (FR-005). */
export function ComputedText({ text }: { text: string }): ReactElement {
  const parts = text.split(COMPUTED_MARKER);
  return (
    <>
      {parts.map((part, index) => (
        <span key={index}>
          {part}
          {index < parts.length - 1 ? (
            <>
              {" "}
              <span
                className={styles.computed}
                data-testid="computed-label"
                title="Calculated by running code on your sources"
              >
                Computed
              </span>
            </>
          ) : null}
        </span>
      ))}
    </>
  );
}

function Chart({
  url,
  position,
  fetchChart,
}: {
  url: string;
  position: number;
  fetchChart: FetchChart;
}): ReactElement {
  const [chart, setChart] = useState<{ src: string; extension: string } | "unavailable" | null>(
    null,
  );

  useEffect(() => {
    let disposed = false;
    let objectUrl: string | null = null;
    fetchChart(url)
      .then((blob) => {
        if (disposed) return;
        objectUrl = URL.createObjectURL(blob);
        setChart({ src: objectUrl, extension: blob.type === "image/svg+xml" ? "svg" : "png" });
      })
      .catch(() => {
        if (!disposed) setChart("unavailable");
      });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, fetchChart]);

  if (chart === "unavailable") {
    return (
      <p className={styles.unavailable} data-testid="chart-unavailable">
        This chart is no longer available.
      </p>
    );
  }
  if (!chart) return <p className={styles.unavailable}>Loading chart…</p>;
  return (
    <figure className={styles.figure}>
      {/* A local blob URL, so a plain image: there is nothing for next/image to optimise. */}
      <img
        className={styles.chart}
        data-testid="computed-chart"
        src={chart.src}
        alt={`Computed chart ${position}`}
      />
      <figcaption>
        <a
          className={styles.download}
          data-testid="chart-download"
          href={chart.src}
          download={`chart-${position}.${chart.extension}`}
          aria-label={`Download chart ${position}`}
        >
          Download
        </a>
      </figcaption>
    </figure>
  );
}

function AttemptSection({ attempt, trace }: { attempt: Attempt; trace: Trace }): ReactElement {
  const isFinal = attempt.attempt_id === trace.final_attempt_id;
  const heading = [
    `Attempt ${attempt.ordinal}`,
    isFinal ? "Final attempt" : null,
    attempt.terminal_reason ? REASON[attempt.terminal_reason] : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section
      className={styles.attempt}
      data-testid="code-attempt"
      data-ordinal={attempt.ordinal}
      data-final={isFinal ? "true" : "false"}
    >
      <h4 className={styles.attemptTitle}>{heading}</h4>
      {isFinal && trace.state === "Succeeded" ? (
        <p data-testid="code-published">
          Published outputs: {trace.computed_results.length} value(s),{" "}
          {trace.published_artifact_ids.length} chart(s)
        </p>
      ) : (
        <p className={styles.muted} data-testid="code-unpublished">
          Outputs of this attempt were not published.
        </p>
      )}
      <pre className={styles.code} data-testid="code-source">
        <code>{attempt.code}</code>
      </pre>
      <p className={styles.muted}>stdout</p>
      <pre className={styles.code} data-testid="code-stdout">
        {attempt.stdout || "(empty)"}
      </pre>
      {attempt.stderr ? (
        <>
          <p className={styles.muted}>stderr</p>
          <pre className={styles.code} data-testid="code-stderr">
            {attempt.stderr}
          </pre>
        </>
      ) : null}
      <p className={styles.muted}>Exit code: {attempt.exit_code ?? "none (stopped or unknown)"}</p>
    </section>
  );
}

function drawerLabel(locale: string | undefined): string {
  const tag = locale ?? (typeof navigator === "undefined" ? "en" : navigator.language);
  return tag.toLowerCase().startsWith("de") ? "Code anzeigen" : "View executed code";
}

/** Charts and drawer of a computed message; nothing for other or hidden messages. */
export function CodeExecution({
  message,
  fetchChart,
  locale,
}: {
  message: VisibleChatMessageDto;
  fetchChart: FetchChart;
  locale?: string | undefined;
}): ReactElement | null {
  const trace = message.code_execution_trace;
  if (!trace || message.content === null) return null;
  const final = trace.attempts.find((a) => a.attempt_id === trace.final_attempt_id);
  const charts =
    trace.state === "Succeeded" && final
      ? final.artifacts.filter((url) =>
          trace.published_artifact_ids.some((id) => url.endsWith(`/charts/${id}`)),
        )
      : [];
  if (charts.length === 0 && trace.attempts.length === 0) return null;
  return (
    <div data-testid="code-execution" data-state={trace.state}>
      {charts.map((url, index) => (
        <Chart key={url} url={url} position={index + 1} fetchChart={fetchChart} />
      ))}
      {trace.attempts.length > 0 ? (
        <details className={styles.drawer} data-testid="code-drawer">
          <summary data-testid="code-drawer-toggle">{drawerLabel(locale)}</summary>
          {trace.attempts.map((attempt) => (
            <AttemptSection key={attempt.attempt_id} attempt={attempt} trace={trace} />
          ))}
        </details>
      ) : null}
    </div>
  );
}
