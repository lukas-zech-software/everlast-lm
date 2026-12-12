import type { Selectable } from "kysely";
import {
  InputLanguageSchema,
  NotebookThemeSchema,
  NullableOutputLanguageSchema,
  type NotebookTheme,
  type OutputLanguage,
} from "@everlast-lm/contracts";
import type { NotebookUserPreferences, UserPreferences } from "../generated/db.ts";

/**
 * Typed preference mappers (FR-PL-03, FR-UI-02, FR-WM-03; [018-curation-text-studio] T022). The CHECK constraints of
 * migration 0015 and the validated writes keep these parses total; a failing parse is a data-integrity bug.
 */

export interface StoredUserPreferences {
  theme: NotebookTheme;
  input_language: string;
  output_language: OutputLanguage | null;
}

export interface StoredNotebookPreferences {
  is_pinned: boolean;
  last_opened_at: string | null;
  input_language: string | null;
  output_language: OutputLanguage | null;
}

export type UserPreferencesRow = Pick<
  Selectable<UserPreferences>,
  "theme" | "input_language" | "output_language"
>;
export type NotebookPreferencesRow = Pick<
  Selectable<NotebookUserPreferences>,
  "is_pinned" | "last_opened_at" | "input_language" | "output_language"
>;

export const DEFAULT_USER_PREFERENCES: StoredUserPreferences = {
  theme: "system",
  input_language: "auto",
  output_language: null,
};

export const DEFAULT_NOTEBOOK_PREFERENCES: StoredNotebookPreferences = {
  is_pinned: false,
  last_opened_at: null,
  input_language: null,
  output_language: null,
};

export function toStoredUserPreferences(row: UserPreferencesRow): StoredUserPreferences {
  return {
    theme: NotebookThemeSchema.parse(row.theme),
    input_language: InputLanguageSchema.parse(row.input_language),
    output_language: NullableOutputLanguageSchema.parse(row.output_language),
  };
}

export function toStoredNotebookPreferences(
  row: NotebookPreferencesRow,
): StoredNotebookPreferences {
  return {
    is_pinned: row.is_pinned,
    last_opened_at: row.last_opened_at ? row.last_opened_at.toISOString() : null,
    input_language:
      row.input_language === null ? null : InputLanguageSchema.parse(row.input_language),
    output_language: NullableOutputLanguageSchema.parse(row.output_language),
  };
}
