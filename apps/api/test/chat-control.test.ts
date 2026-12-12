import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { countCodePoints } from "@everlast-lm/contracts";
import type { StructuredModel } from "../src/cloud/tokens.ts";
import { DeterministicStructuredModel } from "../src/testing/index.ts";
import { startNotesApi, type NotesApi } from "./notes-support.ts";

/**
 * [018-curation-text-studio] T063 — ported from the overview/follow-up/feedback cases of v4.0-legacy
 * apps/api/test/source-guides/package-v2-2*.test.ts and package-v2-2*.test.ts (FR-GC-04, FR-GC-05, FR-GC-09, C-02,
 * D13) on real PostgreSQL through the HTTP routes. Ported changes (DEV-08): pipelines run on request in the API
 * (`POST .../overview`, `POST .../chat/messages/:id/follow-ups`), an overview with fewer than 3 supported starter
 * prompts is not shown (`503 RetryableFailure`, never padded), and unknown or user messages answer
 * `404 MessageNotFound`.
 */

type Mode = "ok" | "unsupported" | "few" | "throw";

class ControlledStructuredModel implements StructuredModel {
  private readonly inner = new DeterministicStructuredModel();
  mode: Mode = "ok";
  overviewCalls: Array<{ output_language: string; source_ids: string[] }> = [];
  followUpCalls = 0;

  generateSourceGuide(input: Parameters<StructuredModel["generateSourceGuide"]>[0]) {
    return this.inner.generateSourceGuide(input);
  }

  async generateOverview(input: Parameters<StructuredModel["generateOverview"]>[0]) {
    this.overviewCalls.push({
      output_language: input.output_language,
      source_ids: input.sources.map((s) => s.source_id),
    });
    if (this.mode === "throw") throw new Error("upstream secret: Water freezes");
    const out = await this.inner.generateOverview(input);
    if (this.mode === "unsupported") return { ...out, supporting_chunk_ids: [randomUUID()] };
    if (this.mode === "few") return { ...out, starter_prompts: out.starter_prompts.slice(0, 2) };
    return out;
  }

  generateFollowUps(input: Parameters<StructuredModel["generateFollowUps"]>[0]) {
    this.followUpCalls += 1;
    // One chip per source: each chip cites a chunk of its own source.
    return Promise.resolve({
      suggested_followups: input.sources.slice(0, 3).map((s, i) => ({
        text: `Follow-up ${i + 1} about ${s.title}?`.slice(0, 100),
        supporting_chunk_ids: s.chunks.slice(0, 1).map((c) => c.chunk_id),
      })),
    });
  }

  generateReportSuggestions(input: Parameters<StructuredModel["generateReportSuggestions"]>[0]) {
    return this.inner.generateReportSuggestions(input);
  }
}

const OWNER = "control-owner";
const structured = new ControlledStructuredModel();
let n: NotesApi;

beforeAll(async () => {
  n = await startNotesApi({ structuredModel: structured });
});
afterAll(async () => {
  await n.close();
});
beforeEach(() => {
  structured.mode = "ok";
  structured.overviewCalls = [];
  structured.followUpCalls = 0;
});

interface OverviewBody {
  overview: {
    overview_md: string;
    starter_prompts: string[];
    supporting_chunk_ids: string[];
    source_revisions: Array<{ source_id: string; revision: number }>;
    output_language: string;
  };
}
const codeOf = (json: unknown) => (json as { error: { code: string } }).error.code;

async function overview(
  nb: string,
  ids: string[] | undefined,
  headers: Record<string, string> = {},
) {
  const res = await n.api.fetch(`/api/notebooks/${nb}/overview`, {
    method: "POST",
    as: OWNER,
    headers,
    json: ids === undefined ? {} : { active_source_ids: ids },
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null, text };
}

async function chunkIdsOf(sourceId: string): Promise<string[]> {
  const rows = await n.api.db.pool.query<{ chunk_id: string }>(
    "SELECT chunk_id FROM chunks WHERE source_id = $1",
    [sourceId],
  );
  return rows.rows.map((r) => r.chunk_id);
}

describe("FR-GC-04: notebook overview", () => {
  it("returns 3–5 starter prompts (≤ 120 chars) supported by the selected sources and caches per scope key", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.addText(OWNER, nb, "Water freezes at zero degrees Celsius.", "Physics");
    const first = await overview(nb, [src]);
    expect(first.status).toBe(200);
    const body = first.json as OverviewBody;
    expect(body.overview.starter_prompts.length).toBeGreaterThanOrEqual(3);
    expect(body.overview.starter_prompts.length).toBeLessThanOrEqual(5);
    expect(body.overview.starter_prompts.every((p) => countCodePoints(p) <= 120)).toBe(true);
    const chunks = await chunkIdsOf(src);
    expect(body.overview.supporting_chunk_ids.every((id) => chunks.includes(id))).toBe(true);
    expect(body.overview.source_revisions).toEqual([{ source_id: src, revision: 1 }]);
    expect(body.overview.output_language).toBe("en-US");

    expect((await overview(nb, [src])).json).toEqual(first.json);
    expect(structured.overviewCalls).toHaveLength(1);
    const german = await overview(nb, [src], { "accept-language": "de-DE" });
    expect((german.json as OverviewBody).overview.output_language).toBe("de-DE");
    expect(structured.overviewCalls).toHaveLength(2);
  });

  it("is keyed to the exact selection and source revisions", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Alpha text about rivers.", "Alpha");
    const b = await n.addText(OWNER, nb, "Beta text about mountains.", "Beta");
    await overview(nb, [a]);
    await overview(nb, [a, b]);
    await overview(nb, [b, a]);
    expect(structured.overviewCalls.map((c) => c.source_ids.length)).toEqual([1, 2]);
    await n.api.db.pool.query(
      "UPDATE sources SET active_revision = active_revision + 1 WHERE id = $1",
      [a],
    );
    // A new active revision is a new scope key (the model is asked again).
    await overview(nb, [a]);
    expect(structured.overviewCalls).toHaveLength(3);
  });

  it("an empty or omitted selection answers 400 EmptyScope; a foreign source 403", async () => {
    const nb = await n.notebook(OWNER);
    expect(codeOf((await overview(nb, [])).json)).toBe("EmptyScope");
    expect(codeOf((await overview(nb, undefined)).json)).toBe("EmptyScope");
    const other = await n.notebook(OWNER);
    const foreign = await n.addText(OWNER, other, "Elsewhere.");
    expect((await overview(nb, [foreign])).status).toBe(403);
    expect(structured.overviewCalls).toHaveLength(0);
  });

  it("fails closed on unsupported chunk IDs or fewer than 3 prompts and never leaks model errors", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.addText(OWNER, nb, "Water freezes at zero degrees Celsius.");
    for (const mode of ["unsupported", "few", "throw"] as const) {
      structured.mode = mode;
      const res = await overview(nb, [src]);
      expect(res.status).toBe(503);
      expect(codeOf(res.json)).toBe("RetryableFailure");
      expect(res.text).not.toContain("upstream secret");
    }
    structured.mode = "ok";
    expect((await overview(nb, [src])).status).toBe(200);
  });
});

async function answer(nb: string, sources: string[]) {
  const turn = await n.turn(OWNER, nb, "Where does water freeze and boil?", sources);
  const assistant = turn.messages.find((m) => m.role === "assistant");
  const user = turn.messages.find((m) => m.role === "user");
  return { assistantId: assistant?.id ?? "", userId: user?.id ?? "" };
}

async function followUps(nb: string, messageId: string, ids: string[]) {
  const res = await n.api.fetch(`/api/notebooks/${nb}/chat/messages/${messageId}/follow-ups`, {
    method: "POST",
    as: OWNER,
    json: { active_source_ids: ids },
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

describe("FR-GC-05: follow-up chips", () => {
  it("returns 0–3 chips (≤ 100 chars) with chunk IDs, cached per message and language", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Water freezes at zero degrees.", "Freezing");
    const b = await n.addText(OWNER, nb, "Water boils at one hundred degrees.", "Boiling");
    const { assistantId } = await answer(nb, [a, b]);
    const res = await followUps(nb, assistantId, [a, b]);
    expect(res.status).toBe(200);
    const chips = (
      res.json as { follow_ups: Array<{ text: string; supporting_chunk_ids: string[] }> }
    ).follow_ups;
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.length).toBeLessThanOrEqual(3);
    expect(
      chips.every((c) => countCodePoints(c.text) <= 100 && c.supporting_chunk_ids.length > 0),
    ).toBe(true);
    await followUps(nb, assistantId, [a, b]);
    expect(structured.followUpCalls).toBe(1);
  });

  it("drops only chips whose support lies outside the current scope (C-02)", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Water freezes at zero degrees.", "Freezing");
    const b = await n.addText(OWNER, nb, "Water boils at one hundred degrees.", "Boiling");
    const { assistantId } = await answer(nb, [a, b]);
    const all = (await followUps(nb, assistantId, [a, b])).json as {
      follow_ups: Array<{ supporting_chunk_ids: string[] }>;
    };
    const onlyA = (await followUps(nb, assistantId, [a])).json as {
      follow_ups: Array<{ supporting_chunk_ids: string[] }>;
    };
    const aChunks = await chunkIdsOf(a);
    expect(onlyA.follow_ups.length).toBeLessThan(all.follow_ups.length);
    expect(
      onlyA.follow_ups.every((c) => c.supporting_chunk_ids.every((id) => aChunks.includes(id))),
    ).toBe(true);
  });

  it("unknown or user messages answer 404 MessageNotFound; an empty scope 400", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Water freezes at zero degrees.", "Freezing");
    const { userId, assistantId } = await answer(nb, [a]);
    expect(codeOf((await followUps(nb, randomUUID(), [a])).json)).toBe("MessageNotFound");
    expect(codeOf((await followUps(nb, userId, [a])).json)).toBe("MessageNotFound");
    expect(codeOf((await followUps(nb, assistantId, [])).json)).toBe("EmptyScope");
  });
});

describe("FR-GC-09: feedback", () => {
  const rate = (nb: string, id: string, json: unknown) =>
    n.call(OWNER, "POST", `/api/notebooks/${nb}/chat/messages/${id}/feedback`, json);

  it("keeps one record per user and message: re-rating replaces, DELETE clears, history shows the caller's rating", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Water freezes at zero degrees.", "Freezing");
    const { assistantId } = await answer(nb, [a]);
    const up = await rate(nb, assistantId, { rating: "up" });
    expect(up.status).toBe(200);
    expect(up.json).toMatchObject({
      feedback: { message_id: assistantId, rating: "up", category: null },
    });
    const down = await rate(nb, assistantId, {
      rating: "down",
      category: "wrong_citation",
      comment: "Badge 1 points elsewhere",
    });
    expect(down.json).toMatchObject({
      feedback: { rating: "down", category: "wrong_citation", comment: "Badge 1 points elsewhere" },
    });
    const history = (await n.call(OWNER, "GET", `/api/notebooks/${nb}/chat`)).json as {
      messages: Array<{ id: string; feedback?: unknown }>;
    };
    expect(history.messages.find((m) => m.id === assistantId)?.feedback).toEqual({
      rating: "down",
      category: "wrong_citation",
    });
    const cleared = await n.call(
      OWNER,
      "DELETE",
      `/api/notebooks/${nb}/chat/messages/${assistantId}/feedback`,
    );
    expect(cleared.status).toBe(204);
    const after = (await n.call(OWNER, "GET", `/api/notebooks/${nb}/chat`)).json as {
      messages: Array<{ id: string; feedback?: unknown }>;
    };
    expect(after.messages.find((m) => m.id === assistantId)?.feedback).toBeNull();
  });

  it("validates category and comment and rejects messages that are not the caller's answers", async () => {
    const nb = await n.notebook(OWNER);
    const a = await n.addText(OWNER, nb, "Water freezes at zero degrees.", "Freezing");
    const { assistantId, userId } = await answer(nb, [a]);
    expect((await rate(nb, assistantId, { rating: "down" })).status).toBe(422);
    expect((await rate(nb, assistantId, { rating: "up", category: "other" })).status).toBe(422);
    expect(
      (
        await rate(nb, assistantId, {
          rating: "down",
          category: "other",
          comment: "x".repeat(1001),
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await rate(nb, assistantId, {
          rating: "down",
          category: "other",
          comment: "x".repeat(1000),
        })
      ).status,
    ).toBe(200);
    expect(codeOf((await rate(nb, userId, { rating: "up" })).json)).toBe("MessageNotFound");
    expect(codeOf((await rate(nb, randomUUID(), { rating: "up" })).json)).toBe("MessageNotFound");
  });
});
