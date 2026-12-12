import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ReportSuggestionsResultSchema,
  type ReportSuggestionsResult,
} from "@everlast-lm/contracts";
import { createDatabase, saveSourceGuide } from "@everlast-lm/db";
import type { StructuredModel } from "../src/cloud/tokens.ts";
import { DeterministicStructuredModel } from "../src/testing/index.ts";
import { HISTORY_TEXT, startStudioApi, type StudioApi } from "./studio-support.ts";

/**
 * [018-curation-text-studio] T071 — ported from v4.0-legacy apps/api/test/studio-suggestions.test.ts (FR-ST-11,
 * FR-SI-02, C-02, C-03, SC-006) on real PostgreSQL through `POST .../studio/report-suggestions`. Ported changes
 * (DEV-08): the states are the contract's `SuggestionsLoading` / `SuggestionsReady` / `SuggestionsUnavailable`;
 * suggestions read the Source Guides of the captured revisions in any language (the Ready guide preferred) and never
 * start an on-demand guide, so a missing or pending guide answers `SuggestionsLoading` and a failed one
 * `SuggestionsUnavailable`; the cache is the in-process scope-key cache of `ReportSuggestionService` (D16).
 */

class CountingStructuredModel extends DeterministicStructuredModel {
  suggestionCalls = 0;
  mode: "ok" | "two" | "throw" = "ok";

  override async generateReportSuggestions(
    input: Parameters<StructuredModel["generateReportSuggestions"]>[0],
  ) {
    this.suggestionCalls += 1;
    if (this.mode === "throw") throw new Error("upstream failure");
    const out = await super.generateReportSuggestions(input);
    return this.mode === "two" ? { suggestions: out.suggestions.slice(0, 2) } : out;
  }
}

const OWNER = "suggest-owner";
const structured = new CountingStructuredModel();
let s: StudioApi;

beforeAll(async () => {
  s = await startStudioApi({
    structuredModel: structured,
    curationLimits: { readyWatcherIntervalMs: 3_600_000 },
  });
});
afterAll(async () => {
  await s.close();
});
beforeEach(() => {
  structured.mode = "ok";
});

async function guide(
  nb: string,
  sourceId: string,
  status: "GuideReady" | "GuidePending" | "GuideFailed",
  topic = "Westphalia",
) {
  await saveSourceGuide(createDatabase(s.api.db.pool), {
    notebook_id: nb,
    source_id: sourceId,
    revision: 1,
    output_language: "en-US",
    status,
    ...(status === "GuideReady"
      ? {
          summary_md: `About ${topic}.`,
          key_topics: [topic],
          generated_at: new Date().toISOString(),
        }
      : {}),
    ...(status === "GuideFailed" ? { failure_code: "GenerationFailed" } : {}),
  });
}

async function suggestions(nb: string, ids: string[], as = OWNER) {
  const r = await s.call(as, "POST", `/api/notebooks/${nb}/studio/report-suggestions`, {
    active_source_ids: ids,
  });
  return r as { status: number; json: ReportSuggestionsResult & { error?: { code: string } } };
}

describe("FR-ST-11: report suggestions", () => {
  it("returns 3–4 suggestions with title, description and prompt template within 3.0 s", async () => {
    const nb = await s.notebook(OWNER);
    const src = await s.addText(OWNER, nb, HISTORY_TEXT, "History");
    await guide(nb, src, "GuideReady");
    const started = performance.now();
    const r = await suggestions(nb, [src]);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(r.status).toBe(200);
    const parsed = ReportSuggestionsResultSchema.parse(r.json);
    expect(parsed.state).toBe("SuggestionsReady");
    if (parsed.state !== "SuggestionsReady") return;
    expect(parsed.suggestions.length).toBeGreaterThanOrEqual(3);
    expect(parsed.suggestions.length).toBeLessThanOrEqual(4);
    expect(parsed.suggestions[0]?.title).toContain("Westphalia");
    for (const suggestion of parsed.suggestions) {
      expect(suggestion.description.length).toBeGreaterThan(0);
      expect(suggestion.prompt_template.length).toBeGreaterThan(0);
    }
  });

  it("caches per scope key: the same selection reuses the result, another selection asks again", async () => {
    const nb = await s.notebook(OWNER);
    const a = await s.addText(OWNER, nb, HISTORY_TEXT, "A");
    const b = await s.addText(OWNER, nb, HISTORY_TEXT, "B");
    await guide(nb, a, "GuideReady");
    await guide(nb, b, "GuideReady", "Vienna");
    const before = structured.suggestionCalls;
    await suggestions(nb, [a]);
    await suggestions(nb, [a]);
    expect(structured.suggestionCalls - before).toBe(1);
    await suggestions(nb, [a, b]);
    expect(structured.suggestionCalls - before).toBe(2);
  });

  it("answers SuggestionsLoading for a missing or pending guide and does not cache it", async () => {
    const nb = await s.notebook(OWNER);
    const src = await s.addText(OWNER, nb, HISTORY_TEXT, "Pending");
    expect((await suggestions(nb, [src])).json).toEqual({ state: "SuggestionsLoading" });
    await guide(nb, src, "GuidePending");
    expect((await suggestions(nb, [src])).json).toEqual({ state: "SuggestionsLoading" });
    await guide(nb, src, "GuideReady");
    expect((await suggestions(nb, [src])).json.state).toBe("SuggestionsReady");
  });

  it("answers SuggestionsUnavailable for a failed guide, invalid output or a model failure", async () => {
    const nb = await s.notebook(OWNER);
    const failed = await s.addText(OWNER, nb, HISTORY_TEXT, "Failed");
    await guide(nb, failed, "GuideFailed");
    const r = await suggestions(nb, [failed]);
    expect(r.json.state).toBe("SuggestionsUnavailable");
    expect(r.json).toHaveProperty("reason");

    for (const mode of ["two", "throw"] as const) {
      const other = await s.addText(OWNER, nb, `${HISTORY_TEXT} ${mode}`, `Mode ${mode}`);
      await guide(nb, other, "GuideReady");
      structured.mode = mode;
      expect((await suggestions(nb, [other])).json.state).toBe("SuggestionsUnavailable");
    }
  });

  it("rejects an empty scope (400) and a foreign source (403)", async () => {
    const nb = await s.notebook(OWNER);
    expect((await suggestions(nb, [])).json.error?.code).toBe("EmptyScope");
    const other = await s.notebook("suggest-other");
    const foreign = await s.addText("suggest-other", other, HISTORY_TEXT, "Foreign");
    expect((await suggestions(nb, [foreign])).status).toBe(403);
  });
});

describe("FR-ST-11: dynamic and custom reports", () => {
  it("records subtype dynamic/custom with the prompt; 5,000 code points accepted, 5,001 rejected", async () => {
    const nb = await s.notebook(OWNER);
    const src = await s.addText(OWNER, nb, HISTORY_TEXT, "History");
    for (const subtype of ["dynamic", "custom"] as const) {
      const created = await s.createReport(OWNER, nb, {
        subtype,
        custom_prompt: "Write a short briefing about the Peace of Westphalia.",
        active_source_ids: [src],
      });
      expect(created.status).toBe(202);
      expect(created.json.artifact).toMatchObject({ plugin_type: "report", subtype });
      const settled = await s.settle(OWNER, nb, created.json.artifact.id);
      expect(settled.status).toBe("Completed");
    }
    const ok = await s.createReport(OWNER, nb, {
      subtype: "custom",
      custom_prompt: "é".repeat(5000),
      active_source_ids: [src],
    });
    expect(ok.status).toBe(202);
    await s.settle(OWNER, nb, ok.json.artifact.id);
    for (const prompt of ["é".repeat(5001), "   "]) {
      const rejected = await s.createReport(OWNER, nb, {
        subtype: "custom",
        custom_prompt: prompt,
        active_source_ids: [src],
      });
      expect(rejected.status).toBe(422);
    }
    const missing = await s.createReport(OWNER, nb, {
      subtype: "dynamic",
      active_source_ids: [src],
    });
    expect(missing.status).toBe(422);
    const extra = await s.createReport(OWNER, nb, {
      subtype: "faq",
      custom_prompt: "Not allowed",
      active_source_ids: [src],
    });
    expect(extra.status).toBe(422);
  });
});
