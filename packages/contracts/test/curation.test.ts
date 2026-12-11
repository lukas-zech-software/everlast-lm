import { describe, expect, it } from "vitest";
import {
  AppErrorCodeSchema,
  ChatConfigurationBodySchema,
  ConvertNotesToSourceBodySchema,
  CreateReportArtifactBodySchema,
  ENDPOINTS,
  FollowUpsResponseSchema,
  MessageFeedbackBodySchema,
  NoteAssistantBodySchema,
  NotebookOverviewResponseSchema,
  NotebookWorkspaceMetadataSchema,
  PatchNotebookPreferencesBodySchema,
  PatchUserPreferencesBodySchema,
  ReportSuggestionsResultSchema,
  SetNotebookIconBodySchema,
  SourceGuideResponseSchema,
  SUPPORTED_OUTPUT_LANGUAGE_TAGS,
  pickSupportedOutputLanguage,
  UpdateNoteBodySchema,
  CreateNoteBodySchema,
} from "../src/index.ts";

/**
 * [018-curation-text-studio] T016 — HTTP contracts of package 4.5.3 (FR-PL-01, FR-WM-02/03, FR-UI-02, FR-SI-02,
 * FR-GC-04/05/07/09, FR-NM-01..04, FR-ST-10/11; contracts/http-api.md).
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = (count: number) => Array.from({ length: count }, (_, i) => id(i + 1));
const now = new Date().toISOString();
const words = (count: number) => Array.from({ length: count }, () => "w").join(" ");

describe("workspace and preferences (FR-WM-02, FR-WM-03, FR-UI-02)", () => {
  it("describes the notebook card metadata", () => {
    const meta = {
      icon_emoji: "👩‍💻",
      icon_source: "custom",
      ready_source_count: 2,
      is_pinned: true,
      last_opened_at: now,
    };
    expect(NotebookWorkspaceMetadataSchema.parse(meta)).toEqual(meta);
    expect(NotebookWorkspaceMetadataSchema.safeParse({ ...meta, icon_emoji: "ab" }).success).toBe(
      false,
    );
    expect(
      NotebookWorkspaceMetadataSchema.safeParse({ ...meta, last_opened_at: null }).success,
    ).toBe(true);
  });

  it("accepts exactly one emoji grapheme as icon", () => {
    expect(SetNotebookIconBodySchema.safeParse({ icon_emoji: "👍🏽" }).success).toBe(true);
    expect(SetNotebookIconBodySchema.safeParse({ icon_emoji: "📓📓" }).success).toBe(false);
  });

  it("accepts the 40 output tags, auto input and the theme enum", () => {
    expect(SUPPORTED_OUTPUT_LANGUAGE_TAGS).toHaveLength(40);
    for (const tag of SUPPORTED_OUTPUT_LANGUAGE_TAGS) {
      expect(PatchUserPreferencesBodySchema.safeParse({ output_language: tag }).success).toBe(true);
    }
    expect(PatchUserPreferencesBodySchema.safeParse({ output_language: "xx-XX" }).success).toBe(
      false,
    );
    expect(PatchUserPreferencesBodySchema.safeParse({ input_language: "auto" }).success).toBe(true);
    expect(PatchUserPreferencesBodySchema.safeParse({ theme: "sepia" }).success).toBe(false);
    expect(PatchUserPreferencesBodySchema.safeParse({}).success).toBe(false);
  });

  it("picks the first supported Accept-Language tag by weight", () => {
    expect(pickSupportedOutputLanguage("de-DE,de;q=0.9,en;q=0.8")).toBe("de-DE");
    expect(pickSupportedOutputLanguage("xx-YY, fr;q=0.8, ja;q=0.9")).toBe("ja-JP");
    expect(pickSupportedOutputLanguage("*")).toBeNull();
    expect(pickSupportedOutputLanguage("en;q=0")).toBeNull();
    expect(pickSupportedOutputLanguage(undefined)).toBeNull();
  });

  it("patches notebook preferences with at least one field", () => {
    expect(PatchNotebookPreferencesBodySchema.safeParse({ is_pinned: true }).success).toBe(true);
    expect(PatchNotebookPreferencesBodySchema.safeParse({ output_language: null }).success).toBe(
      true,
    );
    expect(PatchNotebookPreferencesBodySchema.safeParse({}).success).toBe(false);
    expect(
      PatchNotebookPreferencesBodySchema.safeParse({ personal_override: "de-DE" }).success,
    ).toBe(false);
  });
});

describe("Source Guide and chat control (FR-SI-02, FR-GC-04, FR-GC-05, FR-GC-07, FR-GC-09)", () => {
  const readyGuide = {
    status: "GuideReady",
    language: "en-US",
    revision: 1,
    summary_md: "A summary.",
    key_topics: ["Topic"],
    supporting_chunk_ids: [id(9)],
    source_word_count: 120,
  };

  it("bounds a ready guide to 350 words and 1–10 topics of ≤ 60 code points", () => {
    expect(SourceGuideResponseSchema.safeParse({ guide: readyGuide }).success).toBe(true);
    expect(
      SourceGuideResponseSchema.safeParse({
        guide: { status: "GuidePending", language: "en-US", revision: 1 },
      }).success,
    ).toBe(true);
    const tooLong = { ...readyGuide, summary_md: words(351) };
    expect(SourceGuideResponseSchema.safeParse({ guide: tooLong }).success).toBe(false);
    const topics = { ...readyGuide, key_topics: Array.from({ length: 11 }, (_, i) => `t${i}`) };
    expect(SourceGuideResponseSchema.safeParse({ guide: topics }).success).toBe(false);
    const longTopic = { ...readyGuide, key_topics: ["x".repeat(61)] };
    expect(SourceGuideResponseSchema.safeParse({ guide: longTopic }).success).toBe(false);
  });

  it("returns 3–5 starter prompts of ≤ 120 characters", () => {
    const overview = {
      overview_md: "Overview",
      starter_prompts: ["a", "b", "c"],
      supporting_chunk_ids: [id(1)],
      source_revisions: [{ source_id: id(2), revision: 1 }],
      output_language: "en-US",
      generated_at: now,
    };
    expect(NotebookOverviewResponseSchema.safeParse({ overview }).success).toBe(true);
    expect(
      NotebookOverviewResponseSchema.safeParse({
        overview: { ...overview, starter_prompts: ["a", "b"] },
      }).success,
    ).toBe(false);
    const long = { ...overview, starter_prompts: ["a", "b", "x".repeat(121)] };
    expect(NotebookOverviewResponseSchema.safeParse({ overview: long }).success).toBe(false);
  });

  it("returns 0–3 follow-ups of ≤ 100 characters", () => {
    const chip = (text: string) => ({ text, supporting_chunk_ids: [id(1)] });
    expect(FollowUpsResponseSchema.safeParse({ follow_ups: [] }).success).toBe(true);
    expect(
      FollowUpsResponseSchema.safeParse({ follow_ups: [chip("a"), chip("b"), chip("c")] }).success,
    ).toBe(true);
    expect(
      FollowUpsResponseSchema.safeParse({
        follow_ups: [chip("a"), chip("b"), chip("c"), chip("d")],
      }).success,
    ).toBe(false);
    expect(FollowUpsResponseSchema.safeParse({ follow_ups: [chip("x".repeat(101))] }).success).toBe(
      false,
    );
  });

  it("validates custom instructions at 5,000 code points and rejects empty Custom", () => {
    const custom = (custom_instructions: string) => ({
      style: "custom",
      custom_instructions,
      response_length: "default",
    });
    expect(ChatConfigurationBodySchema.safeParse(custom("😀".repeat(5000))).success).toBe(true);
    expect(ChatConfigurationBodySchema.safeParse(custom("😀".repeat(5001))).success).toBe(false);
    expect(ChatConfigurationBodySchema.safeParse(custom("   ")).success).toBe(false);
    expect(
      ChatConfigurationBodySchema.safeParse({ style: "analyst", response_length: "shorter" })
        .success,
    ).toBe(true);
  });

  it("bounds the feedback comment at 1,000 code points and requires a category for down", () => {
    const down = { rating: "down", category: "other" };
    expect(
      MessageFeedbackBodySchema.safeParse({ ...down, comment: "x".repeat(1000) }).success,
    ).toBe(true);
    expect(
      MessageFeedbackBodySchema.safeParse({ ...down, comment: "x".repeat(1001) }).success,
    ).toBe(false);
    expect(MessageFeedbackBodySchema.safeParse({ rating: "down" }).success).toBe(false);
    expect(MessageFeedbackBodySchema.safeParse({ rating: "up" }).success).toBe(true);
  });
});

describe("notes (FR-NM-01..04)", () => {
  it("bounds titles to 1–200 code points and bodies to 100,000 words", () => {
    expect(CreateNoteBodySchema.parse({}).title).toBe("New note");
    expect(UpdateNoteBodySchema.safeParse({ title: "😀".repeat(200), revision: 1 }).success).toBe(
      true,
    );
    expect(UpdateNoteBodySchema.safeParse({ title: "😀".repeat(201), revision: 1 }).success).toBe(
      false,
    );
    expect(
      UpdateNoteBodySchema.safeParse({ content_md: words(100_000), revision: 1 }).success,
    ).toBe(true);
    expect(
      UpdateNoteBodySchema.safeParse({ content_md: words(100_001), revision: 1 }).success,
    ).toBe(false);
    expect(UpdateNoteBodySchema.safeParse({ title: "x" }).success).toBe(false);
    expect(UpdateNoteBodySchema.safeParse({ revision: 1 }).success).toBe(false);
  });

  it("converts selected or all notes with a request id", () => {
    expect(
      ConvertNotesToSourceBodySchema.safeParse({ note_ids: [id(1)], request_id: id(2) }).success,
    ).toBe(true);
    expect(ConvertNotesToSourceBodySchema.safeParse({ all: true, request_id: id(2) }).success).toBe(
      true,
    );
    expect(
      ConvertNotesToSourceBodySchema.safeParse({ note_ids: [], request_id: id(2) }).success,
    ).toBe(false);
    expect(ConvertNotesToSourceBodySchema.safeParse({ note_ids: [id(1)] }).success).toBe(false);
  });

  it("runs the assistant on 1–50 notes with one of four actions", () => {
    const base = { action: "outline", active_source_ids: [], request_id: id(99) };
    expect(NoteAssistantBodySchema.safeParse({ ...base, note_ids: ids(1) }).success).toBe(true);
    expect(NoteAssistantBodySchema.safeParse({ ...base, note_ids: ids(50) }).success).toBe(true);
    expect(NoteAssistantBodySchema.safeParse({ ...base, note_ids: ids(51) }).success).toBe(false);
    expect(NoteAssistantBodySchema.safeParse({ ...base, note_ids: [] }).success).toBe(false);
    expect(
      NoteAssistantBodySchema.safeParse({ ...base, note_ids: ids(1), action: "translate" }).success,
    ).toBe(false);
  });
});

describe("Studio reports (FR-ST-10, FR-ST-11, C-03)", () => {
  const base = { plugin_type: "report", active_source_ids: [id(1)], request_id: id(2) };

  it("accepts only report jobs and bounds custom prompts to 1–5,000 code points", () => {
    expect(CreateReportArtifactBodySchema.safeParse({ ...base, subtype: "faq" }).success).toBe(
      true,
    );
    expect(
      CreateReportArtifactBodySchema.safeParse({
        ...base,
        subtype: "custom",
        custom_prompt: "😀".repeat(5000),
      }).success,
    ).toBe(true);
    expect(
      CreateReportArtifactBodySchema.safeParse({
        ...base,
        subtype: "custom",
        custom_prompt: "😀".repeat(5001),
      }).success,
    ).toBe(false);
    expect(CreateReportArtifactBodySchema.safeParse({ ...base, subtype: "custom" }).success).toBe(
      false,
    );
    expect(
      CreateReportArtifactBodySchema.safeParse({ ...base, subtype: "faq", custom_prompt: "x" })
        .success,
    ).toBe(false);
    expect(
      CreateReportArtifactBodySchema.safeParse({
        ...base,
        plugin_type: "mindmap",
        subtype: "default",
      }).success,
    ).toBe(false);
    expect(
      CreateReportArtifactBodySchema.safeParse({ ...base, active_source_ids: [], subtype: "faq" })
        .success,
    ).toBe(false);
  });

  it("describes the three suggestion states", () => {
    expect(ReportSuggestionsResultSchema.safeParse({ state: "SuggestionsLoading" }).success).toBe(
      true,
    );
    expect(
      ReportSuggestionsResultSchema.safeParse({ state: "SuggestionsUnavailable", reason: "x" })
        .success,
    ).toBe(true);
    const s = { title: "T", description: "D", prompt_template: "P" };
    expect(
      ReportSuggestionsResultSchema.safeParse({ state: "SuggestionsReady", suggestions: [s, s] })
        .success,
    ).toBe(false);
  });
});

describe("error codes and endpoint manifest (FR-PL-01)", () => {
  it("adds the curation error codes", () => {
    for (const code of [
      "NoteNotFound",
      "NoteReadOnly",
      "RevisionConflict",
      "MessageNotFound",
      "ArtifactNotFound",
      "RetryNotAllowed",
      "EmptyNoteContent",
    ]) {
      expect(AppErrorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it("lists every curation endpoint without PUT", () => {
    const keys = [
      "setNotebookIcon",
      "recordNotebookOpened",
      "getNotebookPreferences",
      "patchNotebookPreferences",
      "getUserPreferences",
      "patchUserPreferences",
      "getSourceGuide",
      "getNotebookOverview",
      "getChatConfiguration",
      "patchChatConfiguration",
      "getMessageFollowUps",
      "rateMessage",
      "clearMessageRating",
      "saveMessageAsNote",
      "listNotes",
      "createNote",
      "getNote",
      "updateNote",
      "deleteNote",
      "convertNoteToEditable",
      "convertNotesToSource",
      "listStudioArtifacts",
      "createStudioArtifact",
      "getStudioArtifact",
      "deleteStudioArtifact",
      "retryStudioArtifact",
      "convertArtifactToSource",
      "getReportSuggestions",
    ] as const;
    const manifest = ENDPOINTS as Record<string, { method: string; path: string }>;
    for (const key of keys) {
      expect(manifest[key], key).toBeDefined();
    }
    expect(Object.values(manifest).some((e) => e.method === "PUT")).toBe(false);
    expect(manifest.updateNote?.method).toBe("PATCH");
  });
});
