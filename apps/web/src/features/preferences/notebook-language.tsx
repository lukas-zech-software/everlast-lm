"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import { OutputLanguageSchema, SUPPORTED_OUTPUT_LANGUAGES } from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { notifyOutputLanguageChanged } from "./language-events.ts";

/**
 * Notebook output language (FR-UI-02; [018-curation-text-studio] T082): the Owner's notebook-level language; empty
 * falls back to the user default and the browser locale (`effective_output_language`).
 */
export function NotebookLanguage({ notebookId }: { notebookId: string }): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [value, setValue] = useState<string | null>(null);
  const [effective, setEffective] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .call("getNotebookPreferences", { params: { notebookId } })
      .then(({ preferences }) => {
        if (!live) return;
        setValue(preferences.output_language);
        setEffective(preferences.effective_output_language);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api, notebookId]);

  async function change(raw: string) {
    const parsed = OutputLanguageSchema.safeParse(raw);
    try {
      const { preferences } = await api.call("patchNotebookPreferences", {
        params: { notebookId },
        body: { output_language: parsed.success ? parsed.data : null },
      });
      setValue(preferences.output_language);
      setEffective(preferences.effective_output_language);
      notifyOutputLanguageChanged();
    } catch (error) {
      toast(messageOf(error));
    }
  }

  return (
    <label title={effective ? `Answers in ${effective}` : undefined}>
      <select
        data-testid="notebook-output-language"
        aria-label="Notebook language"
        value={value ?? ""}
        onChange={(event) => void change(event.target.value)}
      >
        <option value="">Default language</option>
        {SUPPORTED_OUTPUT_LANGUAGES.map((l) => (
          <option key={l.tag} value={l.tag}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
