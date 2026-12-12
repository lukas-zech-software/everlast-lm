"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { SourceGuideDto } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { isRetryLater } from "../../lib/api/errors.ts";
import styles from "./source-guide-card.module.css";

/**
 * Source Guide card (FR-SI-02, FR-PL-02; [018-curation-text-studio] T045): collapsible, above the inspector text.
 * Polls a pending guide at a bounded interval; a failed guide never blocks reading the source. Topic chips send a
 * grounded turn only while the inspected source is selected (binding scope rule); otherwise the card asks to
 * select it first and never changes the selection on its own.
 */

const DEFAULT_POLL_MS = 2_000;
/** About three minutes at the default interval; after that the card stops polling and keeps "pending". */
const MAX_PENDING_POLLS = 90;

export interface SourceGuideCardProps {
  notebookId: string;
  sourceId: string;
  revision: number;
  /** Whether the inspected source is in the current chat selection. */
  selected: boolean;
  onTopic: (topic: string) => void;
  /** Adds the inspected source to the selection (offered by the select-sources prompt). */
  onSelectSource?: (() => void) | undefined;
  pollMs?: number | undefined;
}

type View =
  | { kind: "loading" }
  | { kind: "guide"; guide: SourceGuideDto }
  | { kind: "limited" }
  | { kind: "error" };

/** Plain paragraphs with `**bold**` emphasis as React nodes: no HTML is ever injected. */
function renderSummary(markdown: string): ReactNode {
  return markdown
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph, p) => (
      <p key={p}>
        {paragraph
          .split(/\*\*(.+?)\*\*/u)
          .map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part))}
      </p>
    ));
}

function toggleLabel(view: View): string {
  if (view.kind === "guide" && view.guide.status === "GuideReady") return "Source guide";
  if (view.kind === "error" || (view.kind === "guide" && view.guide.status === "GuideFailed")) {
    return "Source guide unavailable";
  }
  return "Source guide (preparing)";
}

export function SourceGuideCard({
  notebookId,
  sourceId,
  revision,
  selected,
  onTopic,
  onSelectSource,
  pollMs = DEFAULT_POLL_MS,
}: SourceGuideCardProps): ReactNode {
  const { api } = useSignedInSession();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [expanded, setExpanded] = useState(true);
  const [promptVisible, setPromptVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    setView({ kind: "loading" });
    setPromptVisible(false);
    const load = async () => {
      try {
        const { guide } = await api.call("getSourceGuide", { params: { notebookId, sourceId } });
        if (cancelled) return;
        setView({ kind: "guide", guide });
        if (guide.status === "GuidePending" && ++polls < MAX_PENDING_POLLS) {
          timer = setTimeout(() => void load(), pollMs);
        }
      } catch (err) {
        if (!cancelled) setView(isRetryLater(err) ? { kind: "limited" } : { kind: "error" });
      }
    };
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, notebookId, sourceId, revision, pollMs]);

  const status = view.kind === "guide" ? view.guide.status : view.kind;
  return (
    <section className={styles.card} data-testid="source-guide" data-status={status}>
      <button
        type="button"
        className={styles.toggle}
        data-testid="source-guide-toggle"
        aria-expanded={expanded}
        onClick={() => {
          setExpanded((value) => !value);
        }}
      >
        {toggleLabel(view)}
      </button>
      {expanded && (
        <div className={styles.body}>
          {(view.kind === "loading" ||
            (view.kind === "guide" && view.guide.status === "GuidePending")) && (
            <p className={styles.muted} data-testid="source-guide-pending" role="status">
              Preparing the source guide…
            </p>
          )}
          {(view.kind === "error" ||
            (view.kind === "guide" && view.guide.status === "GuideFailed")) && (
            <p className={styles.muted} data-testid="source-guide-failed" role="status">
              The source guide is unavailable. The full text below stays readable.
            </p>
          )}
          {view.kind === "limited" && (
            <p className={styles.muted} data-testid="source-guide-limited" role="status">
              Too many source guides are being prepared. Try again later.
            </p>
          )}
          {view.kind === "guide" && view.guide.status === "GuideReady" && (
            <>
              <div className={styles.summary} data-testid="source-guide-summary">
                {renderSummary(view.guide.summary_md)}
              </div>
              <ul className={styles.topics} aria-label="Key topics">
                {view.guide.key_topics.map((topic) => (
                  <li key={topic}>
                    <button
                      type="button"
                      className={styles.chip}
                      data-testid="topic-chip"
                      onClick={() => {
                        if (selected) onTopic(topic);
                        else setPromptVisible(true);
                      }}
                    >
                      {topic}
                    </button>
                  </li>
                ))}
              </ul>
              {promptVisible && !selected && (
                <p className={styles.prompt} data-testid="select-sources-prompt" role="status">
                  Select this source to ask about its topics.
                  {onSelectSource && (
                    <button
                      type="button"
                      className={styles.selectBtn}
                      data-testid="select-inspected-source"
                      onClick={onSelectSource}
                    >
                      Select this source
                    </button>
                  )}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
