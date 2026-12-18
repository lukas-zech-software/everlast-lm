"use client";
import type { ReactElement } from "react";
import { useEffect, useState } from "react";
import {
  OutputLanguageSchema,
  type NotebookTheme,
  type PatchUserPreferencesBody,
} from "@everlast-lm/contracts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { useToast } from "../../components/toast.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { applyTheme } from "./theme.ts";
import { notifyOutputLanguageChanged } from "./language-events.ts";
import styles from "./preferences.module.css";

/**
 * Settings menu (FR-UI-02; [018-curation-text-studio] T082): theme (applied at once, kept locally and on the
 * server), the default output language (40 supported tags or the browser locale) and the input language. The
 * server value replaces the locally remembered theme once loaded.
 */

interface UserPreferences {
  theme: NotebookTheme;
  input_language: string;
  output_language: string | null;
  supported_output_languages: Array<{ tag: string; name: string }>;
}

const THEMES: ReadonlyArray<{ value: NotebookTheme; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function SettingsMenu(): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);

  useEffect(() => {
    let live = true;
    api
      .call("getUserPreferences", {})
      .then(({ preferences }) => {
        if (!live) return;
        setPrefs(preferences);
        applyTheme(preferences.theme);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [api]);

  async function save(body: PatchUserPreferencesBody) {
    try {
      const { preferences } = await api.call("patchUserPreferences", { body });
      setPrefs(preferences);
      if ("output_language" in body) notifyOutputLanguageChanged();
    } catch (error) {
      toast(messageOf(error));
    }
  }

  return (
    <div className={styles.menuAnchor}>
      <button
        type="button"
        data-testid="settings-menu"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Settings
      </button>
      {open ? (
        <div
          className={styles.menu}
          role="dialog"
          aria-label="Settings"
          data-testid="settings-panel"
        >
          <fieldset className={styles.fieldset}>
            <legend>Theme</legend>
            {THEMES.map((t) => (
              <button
                key={t.value}
                type="button"
                data-testid={`theme-${t.value}`}
                aria-pressed={prefs?.theme === t.value}
                onClick={() => {
                  applyTheme(t.value);
                  setPrefs((current) => (current ? { ...current, theme: t.value } : current));
                  void save({ theme: t.value });
                }}
              >
                {t.label}
              </button>
            ))}
          </fieldset>
          <label className={styles.field}>
            Output language
            <select
              data-testid="output-language"
              value={prefs?.output_language ?? ""}
              onChange={(event) => {
                const parsed = OutputLanguageSchema.safeParse(event.target.value);
                void save({ output_language: parsed.success ? parsed.data : null });
              }}
            >
              <option value="">Browser default</option>
              {prefs?.supported_output_languages.map((l) => (
                <option key={l.tag} value={l.tag}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Input language
            <select
              data-testid="input-language"
              value={prefs?.input_language ?? "auto"}
              onChange={(event) => void save({ input_language: event.target.value })}
            >
              <option value="auto">Detect automatically</option>
              {prefs?.supported_output_languages.map((l) => (
                <option key={l.tag} value={l.tag}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}
    </div>
  );
}
