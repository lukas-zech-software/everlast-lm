"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { useOutputLanguageVersion } from "../preferences/language-events.ts";
import type { NotebookOverviewDto } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import styles from "./chat-control.module.css";

/**
 * Overview hero (FR-GC-04, C-02; [018-curation-text-studio] T069): overview and `3–5` starter prompts for the
 * current selection only. A scope change hides the previous result immediately; an empty selection asks for a
 * source and sends no request.
 */
export function NotebookOverview({
  notebookId,
  activeSourceIds,
  onPrompt,
  onGenerateMindmap,
}: {
  notebookId: string;
  activeSourceIds: readonly string[];
  onPrompt: (prompt: string) => void;
  onGenerateMindmap?: (() => void) | undefined;
}): ReactElement {
  const { api } = useSignedInSession();
  const scopeKey = [...activeSourceIds].sort().join(",");
  const language = useOutputLanguageVersion();
  const requestKey = `${scopeKey}|${String(language)}`;
  const [result, setResult] = useState<{ key: string; overview: NotebookOverviewDto } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    if (scopeKey === "") return;
    let live = true;
    api
      .call("getNotebookOverview", {
        params: { notebookId },
        body: { active_source_ids: scopeKey.split(",") },
      })
      .then(({ overview }) => {
        if (live) setResult({ key: requestKey, overview });
      })
      .catch((error: unknown) => {
        if (live) setFailure({ key: requestKey, message: messageOf(error) });
      });
    return () => {
      live = false;
    };
  }, [api, notebookId, scopeKey, requestKey]);

  if (scopeKey === "") {
    return (
      <div className={styles.overviewEmpty}>
        <span className="brand-mark" aria-hidden="true">
          E
        </span>
        <h3 data-testid="overview-empty">Add a source to get started</h3>
        <p>Import a file, paste text, or add a link to ask questions about it.</p>
      </div>
    );
  }
  const overview = result?.key === requestKey ? result.overview : null;
  if (!overview) {
    const message = failure?.key === requestKey ? failure.message : null;
    return (
      <p className={styles.overviewPending} data-testid="overview-pending" role="status">
        {message ?? "Preparing an overview of the selected sources…"}
      </p>
    );
  }
  return (
    <section
      className={styles.overview}
      data-testid="notebook-overview"
      aria-label="Notebook overview"
    >
      <p className={styles.overviewText}>{overview.overview_md}</p>
      <div className={styles.promptList}>
        {overview.starter_prompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className={styles.prompt}
            data-testid="starter-prompt"
            onClick={() => {
              onPrompt(prompt);
            }}
          >
            {prompt}
          </button>
        ))}
        {onGenerateMindmap ? (
          <button
            type="button"
            className={styles.prompt}
            data-testid="overview-generate-mindmap"
            onClick={onGenerateMindmap}
          >
            Mind Map
          </button>
        ) : null}
      </div>
    </section>
  );
}
