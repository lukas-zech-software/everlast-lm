import { z } from "zod";
import { NotebookSchema } from "./workspace.ts";

export const PACKAGE_V2_1_CONTRACT_VERSION = "2.1.0" as const;
export const DEFAULT_NOTEBOOK_ICON = "📓";
export const DEFAULT_NOTEBOOK_ICON_SOURCE = "default" as const;

export const SUPPORTED_OUTPUT_LANGUAGES = [
  { tag: "ar-SA", name: "Arabic" },
  { tag: "bg-BG", name: "Bulgarian" },
  { tag: "bn-BD", name: "Bangla" },
  { tag: "cs-CZ", name: "Czech" },
  { tag: "da-DK", name: "Danish" },
  { tag: "de-DE", name: "German" },
  { tag: "el-GR", name: "Greek" },
  { tag: "en-US", name: "English (United States)" },
  { tag: "es-ES", name: "Spanish" },
  { tag: "et-EE", name: "Estonian" },
  { tag: "fa-IR", name: "Persian" },
  { tag: "fi-FI", name: "Finnish" },
  { tag: "fr-FR", name: "French" },
  { tag: "he-IL", name: "Hebrew" },
  { tag: "hi-IN", name: "Hindi" },
  { tag: "hr-HR", name: "Croatian" },
  { tag: "hu-HU", name: "Hungarian" },
  { tag: "id-ID", name: "Indonesian" },
  { tag: "it-IT", name: "Italian" },
  { tag: "ja-JP", name: "Japanese" },
  { tag: "ko-KR", name: "Korean" },
  { tag: "lt-LT", name: "Lithuanian" },
  { tag: "lv-LV", name: "Latvian" },
  { tag: "ms-MY", name: "Malay" },
  { tag: "nl-NL", name: "Dutch" },
  { tag: "no-NO", name: "Norwegian" },
  { tag: "pl-PL", name: "Polish" },
  { tag: "pt-BR", name: "Portuguese (Brazil)" },
  { tag: "ro-RO", name: "Romanian" },
  { tag: "ru-RU", name: "Russian" },
  { tag: "sk-SK", name: "Slovak" },
  { tag: "sl-SI", name: "Slovenian" },
  { tag: "sv-SE", name: "Swedish" },
  { tag: "th-TH", name: "Thai" },
  { tag: "tr-TR", name: "Turkish" },
  { tag: "uk-UA", name: "Ukrainian" },
  { tag: "ur-PK", name: "Urdu" },
  { tag: "vi-VN", name: "Vietnamese" },
  { tag: "zh-CN", name: "Chinese (Simplified)" },
  { tag: "zh-TW", name: "Chinese (Traditional)" },
] as const;

export const SUPPORTED_OUTPUT_LANGUAGE_TAGS = SUPPORTED_OUTPUT_LANGUAGES.map(({ tag }) => tag) as [
  (typeof SUPPORTED_OUTPUT_LANGUAGES)[number]["tag"],
  ...Array<(typeof SUPPORTED_OUTPUT_LANGUAGES)[number]["tag"]>,
];

const outputLanguageSet = new Set<string>(SUPPORTED_OUTPUT_LANGUAGE_TAGS);
const emojiPresentation = /\p{Extended_Pictographic}/u;
const regionalFlag = /^\p{Regional_Indicator}{2}$/u;
const keycap = /^[#*0-9]\uFE0F?\u20E3$/u;

export function isSingleEmojiGrapheme(value: string): boolean {
  if (value.length === 0 || value.trim() !== value || value.endsWith("\u200d")) return false;
  const segments = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)];
  return (
    segments.length === 1 &&
    (emojiPresentation.test(value) || regionalFlag.test(value) || keycap.test(value))
  );
}

export const NotebookIconSchema = z.string().refine(isSingleEmojiGrapheme, {
  error: "Icon must be exactly one valid Unicode emoji grapheme cluster",
});
export const NotebookIconSourceSchema = z.enum(["default", "topic", "custom"]);
export const NotebookViewModeSchema = z.enum(["grid", "list"]);
export const NotebookSortOrderSchema = z.enum(["recent", "title_asc", "created_desc"]);
export const NotebookThemeSchema = z.enum(["light", "dark", "system"]);

function validBcp47(value: string): boolean {
  if (value.length === 0 || value.trim() !== value) return false;
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

export const InputLanguageSchema = z
  .string()
  .refine((value) => value === "auto" || validBcp47(value), {
    error: "Input language must be auto or a valid BCP-47 tag",
  });
export const OutputLanguageSchema = z.enum(SUPPORTED_OUTPUT_LANGUAGE_TAGS, {
  error: "Output language is not in the supported locale set",
});
export const NullableOutputLanguageSchema = OutputLanguageSchema.nullable();
export type OutputLanguage = z.infer<typeof OutputLanguageSchema>;

export const NotebookMetadataSchema = z
  .object({
    icon_emoji: NotebookIconSchema.default(DEFAULT_NOTEBOOK_ICON),
    icon_source: NotebookIconSourceSchema.default(DEFAULT_NOTEBOOK_ICON_SOURCE),
    ready_source_count: z.number().int().nonnegative().default(0),
    topic_selection_attempted: z.boolean().default(false),
  })
  .strict();

export const NotebookOverviewItemSchema = NotebookSchema.extend({
  icon_emoji: NotebookIconSchema,
  icon_source: NotebookIconSourceSchema,
  ready_source_count: z.number().int().nonnegative(),
  is_pinned: z.boolean(),
  last_opened_at: z.iso.datetime().nullable(),
  owner_role: z.literal("Owner"),
}).strict();

/**
 * Server-side owner display preferences (FR-UI-02). View mode and sort order are not here: they live only in
 * the browser's localStorage (FR-WM-03). The theme is kept both here and in localStorage.
 */
export const OwnerWorkspacePreferencesSchema = z
  .object({
    owner_id: z.string().min(1),
    theme: NotebookThemeSchema.default("system"),
    input_language: InputLanguageSchema.default("auto"),
    output_language: NullableOutputLanguageSchema.default(null),
  })
  .strict();

export const OwnerWorkspacePreferencesPatchSchema = z
  .object({
    theme: NotebookThemeSchema.optional(),
    input_language: InputLanguageSchema.optional(),
    output_language: NullableOutputLanguageSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    error: "At least one preference field is required",
  });

/**
 * Owner's per-notebook state (FR-WM-03, FR-UI-02): pin, last opened, and the notebook language the Owner sets
 * in v1–v5. Personal per-notebook language overrides start in v6.0 and are rejected until then (FR-015).
 */
export const OwnerNotebookPreferencesSchema = z
  .object({
    owner_id: z.string().min(1),
    notebook_id: z.string().min(1),
    is_pinned: z.boolean().default(false),
    last_opened_at: z.iso.datetime().nullable().default(null),
    notebook_input_language: InputLanguageSchema.nullable().default(null),
    notebook_output_language: NullableOutputLanguageSchema.default(null),
  })
  .strict();

export const OwnerNotebookPreferencesPatchSchema = z
  .object({
    is_pinned: z.boolean().optional(),
    notebook_input_language: InputLanguageSchema.nullable().optional(),
    notebook_output_language: NullableOutputLanguageSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    error: "At least one preference field is required",
  });

// ---- HTTP contracts of package 4.5.3 (specs/018 contracts/http-api.md; FR-WM-02, FR-WM-03, FR-UI-02) ----------

/** Workspace fields of a notebook card: icon, `Ready` source count, pin and last opened (FR-WM-02, FR-WM-03). */
export const NotebookWorkspaceMetadataSchema = z
  .object({
    icon_emoji: NotebookIconSchema,
    icon_source: NotebookIconSourceSchema,
    ready_source_count: z.number().int().nonnegative(),
    is_pinned: z.boolean(),
    last_opened_at: z.iso.datetime().nullable(),
  })
  .strict();
export type NotebookWorkspaceMetadata = z.infer<typeof NotebookWorkspaceMetadataSchema>;

/** `PATCH /api/notebooks/:notebookId/icon`: a custom icon is never overwritten by the topic selector. */
export const SetNotebookIconBodySchema = z.object({ icon_emoji: NotebookIconSchema }).strict();
export type SetNotebookIconBody = z.infer<typeof SetNotebookIconBodySchema>;

export const SupportedOutputLanguageSchema = z
  .object({ tag: OutputLanguageSchema, name: z.string().min(1) })
  .strict();

export const UserPreferencesDtoSchema = z
  .object({
    theme: NotebookThemeSchema,
    input_language: InputLanguageSchema,
    output_language: NullableOutputLanguageSchema,
    supported_output_languages: z.array(SupportedOutputLanguageSchema),
  })
  .strict();
export type UserPreferencesDto = z.infer<typeof UserPreferencesDtoSchema>;

export const UserPreferencesResponseSchema = z
  .object({ preferences: UserPreferencesDtoSchema })
  .strict();

/** `PATCH /api/preferences`: at least one field; view mode and sort order stay in the browser (FR-WM-03). */
export const PatchUserPreferencesBodySchema = OwnerWorkspacePreferencesPatchSchema;
export type PatchUserPreferencesBody = z.infer<typeof PatchUserPreferencesBodySchema>;

/** Owner per-notebook state; `effective_output_language` applies the resolver below (FR-UI-02). */
export const NotebookPreferencesDtoSchema = z
  .object({
    is_pinned: z.boolean(),
    input_language: InputLanguageSchema.nullable(),
    output_language: NullableOutputLanguageSchema,
    effective_output_language: OutputLanguageSchema,
  })
  .strict();
export type NotebookPreferencesDto = z.infer<typeof NotebookPreferencesDtoSchema>;

export const NotebookPreferencesResponseSchema = z
  .object({ preferences: NotebookPreferencesDtoSchema })
  .strict();

/** `PATCH /api/notebooks/:notebookId/preferences`: personal overrides start in v6.0 and are rejected (FR-UI-02). */
export const PatchNotebookPreferencesBodySchema = z
  .object({
    is_pinned: z.boolean().optional(),
    input_language: InputLanguageSchema.nullable().optional(),
    output_language: NullableOutputLanguageSchema.optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    error: "At least one preference field is required",
  });
export type PatchNotebookPreferencesBody = z.infer<typeof PatchNotebookPreferencesBodySchema>;

export interface OutputLanguageResolutionInput {
  jobLanguage?: string | null;
  /** Personal per-notebook override; unused until v6.0 (FR-UI-02). */
  personalOverride?: string | null;
  notebookDefault?: string | null;
  userDefault?: string | null;
  browserLocale?: string | null;
}

export function resolveOutputLanguage(
  input: OutputLanguageResolutionInput,
): (typeof SUPPORTED_OUTPUT_LANGUAGE_TAGS)[number] {
  const candidates = [
    input.jobLanguage,
    input.personalOverride,
    input.notebookDefault,
    input.userDefault,
    input.browserLocale,
    "en-US",
  ];
  for (const candidate of candidates) {
    if (candidate && validBcp47(candidate)) {
      const canonical = Intl.getCanonicalLocales(candidate)[0];
      if (canonical && outputLanguageSet.has(canonical)) {
        return canonical as (typeof SUPPORTED_OUTPUT_LANGUAGE_TAGS)[number];
      }
    }
  }
  return "en-US";
}

export type NotebookIconSource = z.infer<typeof NotebookIconSourceSchema>;
export type NotebookViewMode = z.infer<typeof NotebookViewModeSchema>;
export type NotebookSortOrder = z.infer<typeof NotebookSortOrderSchema>;
export type NotebookTheme = z.infer<typeof NotebookThemeSchema>;
export type NotebookMetadata = z.infer<typeof NotebookMetadataSchema>;
export type NotebookOverviewItem = z.infer<typeof NotebookOverviewItemSchema>;
export type OwnerWorkspacePreferences = z.infer<typeof OwnerWorkspacePreferencesSchema>;
export type OwnerNotebookPreferences = z.infer<typeof OwnerNotebookPreferencesSchema>;

/**
 * The first supported output language of an `Accept-Language` header by q-weight (FR-UI-02): an exact supported tag
 * wins, otherwise the first supported tag with the same primary language subtag (`fr` → `fr-FR`); `null` when none.
 */
export function pickSupportedOutputLanguage(
  header: string | null | undefined,
): OutputLanguage | null {
  if (!header) return null;
  const ranked = header
    .split(",")
    .slice(0, 32)
    .map((part, index) => {
      const [rawTag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q === undefined ? 1 : Number.parseFloat(q.slice(2));
      return { tag: rawTag.trim(), weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter((entry) => entry.tag !== "" && entry.tag !== "*" && entry.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { tag } of ranked) {
    if (!validBcp47(tag)) continue;
    const canonical = Intl.getCanonicalLocales(tag)[0];
    if (canonical && outputLanguageSet.has(canonical)) return canonical as OutputLanguage;
    const primary = canonical?.split("-")[0]?.toLowerCase();
    const match = SUPPORTED_OUTPUT_LANGUAGE_TAGS.find((t) => t.split("-")[0] === primary);
    if (match) return match;
  }
  return null;
}
