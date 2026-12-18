import { describe, expect, it } from "vitest";
import { AppErrorCodeSchema, CreateStudioArtifactBodySchema, ENDPOINTS } from "../src/index.ts";

/** [020-active-learning-cutover] T002 — create variants and learning endpoints (FR-PL-01/03, FR-ST-12..17, C-03). */

const base = {
  subtype: "default",
  active_source_ids: ["0194b1a0-0000-7000-8000-000000000002"],
  request_id: "0194b1a0-0000-7000-8000-000000000003",
};
const accepts = (body: Record<string, unknown>) =>
  CreateStudioArtifactBodySchema.safeParse({ ...base, ...body }).success;

describe("Package 4.5.5 shared contracts", () => {
  it("accepts the five new create variants with their options (FR-ST-12..17)", () => {
    expect(accepts({ plugin_type: "flashcards", difficulty: "hard", card_count: "fewer" })).toBe(
      true,
    );
    expect(accepts({ plugin_type: "quiz", question_count: 25, focus_prompt: "x" })).toBe(true);
    expect(accepts({ plugin_type: "learning_overview", section_count: 3 })).toBe(true);
    expect(accepts({ plugin_type: "slide_deck", slide_count: 20 })).toBe(true);
    expect(accepts({ plugin_type: "infographic", style: "process_flow" })).toBe(true);
  });

  it("rejects out-of-range counts and foreign options without truncation (FR-ST-13..17)", () => {
    for (const body of [
      { plugin_type: "quiz", question_count: 4 },
      { plugin_type: "quiz", question_count: 26 },
      { plugin_type: "learning_overview", section_count: 2 },
      { plugin_type: "learning_overview", section_count: 7 },
      { plugin_type: "slide_deck", slide_count: 4 },
      { plugin_type: "slide_deck", slide_count: 21 },
      { plugin_type: "flashcards", question_count: 10 },
      { plugin_type: "infographic", slide_count: 8 },
    ]) {
      expect(accepts(body), JSON.stringify(body)).toBe(false);
    }
  });

  it("limits focus prompts in code points after trimming (FR-ST-13, FR-ST-16, FR-ST-17)", () => {
    const text = (n: number) => `  ${"😀".repeat(n)}  `;
    for (const [plugin_type, max] of [
      ["flashcards", 1000],
      ["quiz", 1000],
      ["learning_overview", 1000],
      ["slide_deck", 2000],
      ["infographic", 1000],
    ] as const) {
      expect(accepts({ plugin_type, focus_prompt: text(max) }), plugin_type).toBe(true);
      expect(accepts({ plugin_type, focus_prompt: text(max + 1) }), plugin_type).toBe(false);
    }
  });

  it("exposes the learning and export routes (FR-ST-14, FR-ST-15, FR-ST-17)", () => {
    for (const key of [
      "getLearningProgress",
      "recordLearningProgress",
      "resetLearningProgress",
      "gradeQuizAnswer",
      "explainLearningItem",
      "exportInfographic",
    ]) {
      expect(ENDPOINTS).toHaveProperty(key);
    }
    expect(AppErrorCodeSchema.safeParse("SupportingSourcesRequired").success).toBe(true);
  });
});
