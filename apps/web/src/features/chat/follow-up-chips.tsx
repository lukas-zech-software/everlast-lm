"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { useOutputLanguageVersion } from "../preferences/language-events.ts";
import type { FollowUpChip } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import styles from "./chat-control.module.css";

/**
 * Follow-up chips (FR-GC-05, C-02; [018-curation-text-studio] T069): `0–3` chips for the latest answer, requested
 * for the current selection; hidden while a turn streams and immediately after a scope change. A failed request
 * shows nothing (the chips are optional).
 */
export function FollowUpChips({
  notebookId,
  messageId,
  activeSourceIds,
  streaming,
  onPick,
}: {
  notebookId: string;
  messageId: string;
  activeSourceIds: readonly string[];
  streaming: boolean;
  onPick: (text: string) => void;
}): ReactElement | null {
  const { api } = useSignedInSession();
  const language = useOutputLanguageVersion();
  const key = `${messageId}|${[...activeSourceIds].sort().join(",")}|${String(language)}`;
  const [result, setResult] = useState<{ key: string; chips: FollowUpChip[] } | null>(null);

  useEffect(() => {
    if (streaming || activeSourceIds.length === 0) return;
    let live = true;
    const [, scope = ""] = key.split("|");
    api
      .call("getMessageFollowUps", {
        params: { notebookId, messageId },
        body: { active_source_ids: scope.split(",") },
      })
      .then(({ follow_ups }) => {
        if (live) setResult({ key, chips: follow_ups });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, notebookId, messageId, key, streaming, activeSourceIds.length]);

  if (streaming || result?.key !== key || result.chips.length === 0) return null;
  return (
    <div className={styles.followUps} aria-label="Suggested follow-up questions">
      {result.chips.map((chip) => (
        <button
          key={chip.text}
          type="button"
          className={styles.prompt}
          data-testid="follow-up-chip"
          onClick={() => {
            onPick(chip.text);
          }}
        >
          {chip.text}
        </button>
      ))}
    </div>
  );
}
