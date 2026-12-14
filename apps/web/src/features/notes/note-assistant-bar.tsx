"use client";

import { useState, type ReactElement } from "react";
import type { NoteAssistantAction, NoteAssistantFinalEvent } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import styles from "./notes.module.css";

/**
 * Note Assistant bar (FR-NM-04; [018-curation-text-studio] T062): four actions on 1–50 selected notes, labelled as
 * creating a source snapshot. Related ideas and Critique need a comparison source from the Left Panel selection
 * (C-02) and send nothing without one. Conversion and synthesis are shown as separate phases; the validated chat
 * turn is handed to the chat thread.
 */

const ACTIONS: ReadonlyArray<{
  action: NoteAssistantAction;
  testId: string;
  label: string;
  compares: boolean;
}> = [
  { action: "summarize", testId: "assistant-summarize", label: "Summarize", compares: false },
  { action: "outline", testId: "assistant-outline", label: "Outline", compares: false },
  { action: "related_ideas", testId: "assistant-related", label: "Related ideas", compares: true },
  { action: "critique", testId: "assistant-critique", label: "Critique", compares: true },
];

const PHASE_TEXT = {
  converting: "Converting notes to a source…",
  synthesizing: "Synthesizing…",
} as const;

export function NoteAssistantBar({
  notebookId,
  noteIds,
  activeSourceIds,
  onResult,
  beforeRun,
}: {
  notebookId: string;
  noteIds: readonly string[];
  activeSourceIds: readonly string[];
  onResult: (result: NoteAssistantFinalEvent) => void;
  beforeRun?: () => Promise<boolean>;
}): ReactElement {
  const { api } = useSignedInSession();
  const [phase, setPhase] = useState<keyof typeof PHASE_TEXT | null>(null);
  const [prompt, setPrompt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = noteIds.length === 1 ? "1 note" : `${noteIds.length} notes`;

  async function run(action: NoteAssistantAction, compares: boolean) {
    if (phase) return;
    setError(null);
    if (compares && activeSourceIds.length === 0) {
      setPrompt(true);
      return;
    }
    setPrompt(false);
    setPhase("converting");
    try {
      if (beforeRun && !(await beforeRun())) return;
      const result = await api.streamNoteAssistant(
        notebookId,
        {
          note_ids: [...noteIds],
          action,
          active_source_ids: compares ? [...activeSourceIds] : [],
          request_id: globalThis.crypto.randomUUID(),
        },
        { onStatus: (event) => setPhase(event.phase) },
      );
      onResult(result);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setPhase(null);
    }
  }

  return (
    <section
      className={styles.assistant}
      data-testid="note-assistant-bar"
      aria-label="Note Assistant"
    >
      <p className={styles.assistantHint}>Each action creates a source snapshot of {count}.</p>
      <div className={styles.actions}>
        {ACTIONS.map((a) => (
          <button
            key={a.action}
            type="button"
            data-testid={a.testId}
            disabled={phase !== null}
            onClick={() => void run(a.action, a.compares)}
          >
            {a.label}
          </button>
        ))}
      </div>
      {phase ? (
        <p data-testid="assistant-phase" role="status">
          {PHASE_TEXT[phase]}
        </p>
      ) : null}
      {prompt ? <p data-testid="select-sources-prompt">Select a comparison source first</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
