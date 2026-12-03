import { describe, expect, it } from "vitest";
import * as contracts from "@everlast-lm/contracts";
import * as local from "../src/lib/v2-contracts.ts";

/** The SPA's browser copies (no bundler) must stay equal to packages/contracts (FR-UI-02, FR-GC-07, FR-NM-01..04). */
describe("browser contract copies match packages/contracts", () => {
  it("keeps constants and the supported language list identical", () => {
    expect(local.SUPPORTED_OUTPUT_LANGUAGES).toEqual(contracts.SUPPORTED_OUTPUT_LANGUAGES);
    expect(local.NOTE_ASSISTANT_MAX_NOTES).toBe(contracts.NOTE_ASSISTANT_MAX_NOTES);
    expect(local.SOURCE_LIMIT_REACHED_MESSAGE).toBe(contracts.SOURCE_LIMIT_REACHED_MESSAGE);
    expect(local.NOTE_AUTOSAVE_DEBOUNCE_MS).toBe(contracts.NOTE_AUTOSAVE_DEBOUNCE_MS);
    expect(local.SAVED_TO_NOTES_MESSAGE).toBe(contracts.SAVED_TO_NOTES_MESSAGE);
    expect(local.NOTE_SOURCE_MEDIA_TYPE).toBe(contracts.NOTE_SOURCE_MEDIA_TYPE);
    expect(local.NOTE_ERROR_MESSAGES).toEqual(contracts.NOTE_ERROR_MESSAGES);
    // Package 2.4 (FR-ST-10, FR-ST-11)
    expect(local.CUSTOM_REPORT_PROMPT_MAX).toBe(contracts.CUSTOM_REPORT_PROMPT_MAX);
    expect([...local.REPORT_TEMPLATE_TYPES]).toEqual(contracts.ReportTemplateTypeSchema.options);
  });

  it.each([
    [
      "NotebookViewModeSchema",
      local.NotebookViewModeSchema,
      contracts.NotebookViewModeSchema,
      ["grid", "list", "table", null],
    ],
    [
      "NotebookSortOrderSchema",
      local.NotebookSortOrderSchema,
      contracts.NotebookSortOrderSchema,
      ["recent", "title_asc", "created_desc", "oldest"],
    ],
    [
      "NotebookThemeSchema",
      local.NotebookThemeSchema,
      contracts.NotebookThemeSchema,
      ["light", "dark", "system", "blue"],
    ],
    [
      "InputLanguageSchema",
      local.InputLanguageSchema,
      contracts.InputLanguageSchema,
      ["auto", "fr-FR", "xx-XX", " de-DE", "", 5],
    ],
    [
      "OutputLanguageSchema",
      local.OutputLanguageSchema,
      contracts.OutputLanguageSchema,
      ["de-DE", "xx-XX", null],
    ],
    [
      "NullableOutputLanguageSchema",
      local.NullableOutputLanguageSchema,
      contracts.NullableOutputLanguageSchema,
      ["de-DE", null, "xx-XX"],
    ],
  ] as const)(
    "%s accepts exactly what the contract accepts",
    (name, localSchema, contractSchema, samples) => {
      for (const value of samples) {
        expect(localSchema.safeParse(value).success, `${name}(${JSON.stringify(value)})`).toBe(
          contractSchema.safeParse(value).success,
        );
      }
    },
  );

  it("resolves the output language like resolveOutputLanguage (FR-UI-02, FR-012)", () => {
    const cases = [
      {},
      { browserLocale: "de-DE" },
      { browserLocale: "pt-PT" },
      { browserLocale: "de-de" },
      { browserLocale: "not a tag" },
      { userDefault: "fr-FR", browserLocale: "de-DE" },
      { notebookDefault: "it-IT", userDefault: "fr-FR", browserLocale: "de-DE" },
      { jobLanguage: "ja-JP", notebookDefault: "it-IT" },
      { userDefault: null, browserLocale: null },
    ];
    for (const input of cases) {
      expect(local.resolveOutputLanguage(input), JSON.stringify(input)).toBe(
        contracts.resolveOutputLanguage(input),
      );
    }
  });

  it("validates chat configuration like ChatConfigurationSchema", () => {
    const samples = [
      { style: "default", response_length: "default" },
      { style: "custom", custom_instructions: "  Be brief  ", response_length: "shorter" },
      { style: "custom", custom_instructions: "  ", response_length: "default" },
      { style: "analyst", custom_instructions: "x", response_length: "default" },
      { style: "custom", custom_instructions: "x".repeat(5001), response_length: "default" },
      { style: "bogus", response_length: "default" },
      { style: "default", response_length: "default", extra: true },
      {},
    ];
    for (const value of samples) {
      const expected = contracts.ChatConfigurationSchema.safeParse(value);
      const actual = local.ChatConfigurationSchema.safeParse(value);
      expect(actual.success, JSON.stringify(value)).toBe(expected.success);
      if (actual.success && expected.success) expect(actual.data).toEqual(expected.data);
    }
  });
});
