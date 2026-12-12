"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import {
  countCodePoints,
  type ReportSuggestionsResult,
  type ReportTemplateType,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import styles from "./studio.module.css";

/**
 * Create-report modal (FR-ST-11, C-02; [018-curation-text-studio] T074): the four standard formats, `3–4`
 * suggestions for the current selection (refreshed while the Source Guides are pending), a pencil that copies a
 * suggestion's template into the editable prompt, and a custom prompt (`1–5,000` characters). Standard formats and
 * the custom prompt stay usable while suggestions load or are unavailable.
 */

export type ReportRequest =
  { subtype: ReportTemplateType } | { subtype: "dynamic" | "custom"; custom_prompt: string };

export const REPORT_TEMPLATES: ReadonlyArray<{ subtype: ReportTemplateType; label: string }> = [
  { subtype: "briefing_doc", label: "Briefing doc" },
  { subtype: "study_guide", label: "Study guide" },
  { subtype: "faq", label: "FAQ" },
  { subtype: "timeline", label: "Timeline" },
];

const PROMPT_LIMIT = 5000;

function useSuggestions(
  notebookId: string,
  activeSourceIds: readonly string[],
  pollMs: number,
): ReportSuggestionsResult | null {
  const { api } = useSignedInSession();
  const [result, setResult] = useState<ReportSuggestionsResult | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    api
      .call("getReportSuggestions", {
        params: { notebookId },
        body: { active_source_ids: [...activeSourceIds] },
      })
      .then((next) => {
        if (live) setResult(next);
      })
      .catch((error: unknown) => {
        if (live) setResult({ state: "SuggestionsUnavailable", reason: messageOf(error) });
      });
    return () => {
      live = false;
    };
  }, [api, notebookId, activeSourceIds, round]);
  useEffect(() => {
    if (result?.state !== "SuggestionsLoading") return undefined;
    const timer = setTimeout(() => setRound((n) => n + 1), pollMs);
    return () => clearTimeout(timer);
  }, [result, pollMs]);
  return result;
}

function Suggestions({
  result,
  onGenerate,
  onEdit,
}: {
  result: ReportSuggestionsResult | null;
  onGenerate: (prompt: string) => void;
  onEdit: (prompt: string) => void;
}): ReactElement {
  if (result === null || result.state === "SuggestionsLoading") {
    return (
      <p className={styles.hint} data-testid="suggestions-loading" role="status">
        Suggested formats appear once the source guides are ready…
      </p>
    );
  }
  if (result.state === "SuggestionsUnavailable") {
    return (
      <p className={styles.hint} data-testid="suggestions-unavailable">
        {result.reason}
      </p>
    );
  }
  return (
    <ul className={styles.suggestions}>
      {result.suggestions.map((s) => (
        <li key={s.title} className={styles.suggestion} data-testid="report-suggestion">
          <button
            type="button"
            className={styles.suggestionMain}
            onClick={() => onGenerate(s.prompt_template)}
          >
            <strong>{s.title}</strong>
            <span>{s.description}</span>
          </button>
          <button
            type="button"
            data-testid="suggestion-edit"
            aria-label={`Edit prompt of ${s.title}`}
            onClick={() => onEdit(s.prompt_template)}
          >
            ✎
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CreateReportModal({
  notebookId,
  activeSourceIds,
  pollMs,
  onSubmit,
  onClose,
}: {
  notebookId: string;
  activeSourceIds: readonly string[];
  pollMs: number;
  onSubmit: (request: ReportRequest) => Promise<boolean>;
  onClose: () => void;
}): ReactElement {
  const suggestions = useSuggestions(notebookId, activeSourceIds, pollMs);
  const [prompt, setPrompt] = useState("");
  const [fromSuggestion, setFromSuggestion] = useState(false);
  const [busy, setBusy] = useState(false);
  const promptValid = prompt.trim() !== "" && countCodePoints(prompt) <= PROMPT_LIMIT;

  async function submit(request: ReportRequest) {
    if (busy) return;
    setBusy(true);
    const ok = await onSubmit(request);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <div className={styles.backdrop}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Create report"
        data-testid="report-modal"
      >
        <h2>Create report</h2>
        <h3>Formats</h3>
        <div className={styles.tiles} role="group" aria-label="Standard formats">
          {REPORT_TEMPLATES.map((t) => (
            <button
              key={t.subtype}
              type="button"
              data-testid={`modal-report-${t.subtype}`}
              disabled={busy}
              onClick={() => void submit({ subtype: t.subtype })}
            >
              {t.label}
            </button>
          ))}
        </div>
        <h3>Suggested formats</h3>
        <Suggestions
          result={suggestions}
          onGenerate={(template) => void submit({ subtype: "dynamic", custom_prompt: template })}
          onEdit={(template) => {
            setPrompt(template);
            setFromSuggestion(true);
          }}
        />
        <label className={styles.field}>
          Describe your report
          <textarea
            data-testid="custom-report-prompt"
            rows={4}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <span className={styles.hint}>
            {countCodePoints(prompt)} / {PROMPT_LIMIT}
          </span>
        </label>
        <div className={styles.actions}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            data-testid="generate-report"
            disabled={busy || !promptValid}
            onClick={() =>
              void submit({
                subtype: fromSuggestion ? "dynamic" : "custom",
                custom_prompt: prompt.trim(),
              })
            }
          >
            Generate
          </button>
        </div>
      </div>
    </div>
  );
}
