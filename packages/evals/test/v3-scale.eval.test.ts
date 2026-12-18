import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import type { VisibleChatMessageDto } from "@everlast-lm/contracts";
import { createDatabase, createNotebook } from "@everlast-lm/db";
import { createTestDatabase, seedReadySource, type TestDatabase } from "@everlast-lm/db/testing";
import { createTestApp, verifyDraft, type TestApp } from "@everlast-lm/api/testing";
import {
  checkScaleAnswer,
  checkScaleResponses,
  loadScaleFixture,
  scaleQualityMetadata,
  type ScaleFixture,
} from "../src/v3-scale-fixture.ts";
import { judgeMetric, ratio } from "../src/metrics.ts";

/**
 * [019-multimodal-analytics] T062 (NFR-PERF-01, NFR-EVAL-02/04, D27/DEV-09): the local 100,000-token scale eval.
 * Fixture and threshold checks ported from v4.0-legacy; the needle run uses the real ChatService through
 * `createTestApp` with a deterministic model that answers only from the chunks it is given.
 */

const raw = JSON.parse(
  readFileSync(new URL("../fixtures/v3/scale-manifest.json", import.meta.url), "utf8"),
) as ScaleFixture;
describe("NFR-PERF-01 NFR-EVAL-02/04 scaled fixture", () => {
  it("pins schema-valid needle and exact 40-source selection excluding decoy", () => {
    const f = loadScaleFixture(raw);
    expect(f.active_source_ids).toHaveLength(40);
    expect(f.active_source_ids).not.toContain(f.decoy_source_id);
    expect(f.boundaries).toEqual([99999, 100000, 100001]);
    expect(() => loadScaleFixture({ ...raw, active_source_ids: [raw.decoy_source_id] })).toThrow();
    expect(() => loadScaleFixture({ ...raw, fixture_hash: "0".repeat(64) })).toThrow();
  });
  it("requires exact original needle citation and audits every supplied context channel", () => {
    const f = loadScaleFixture(raw);
    const result = {
      answer: "142.8 bar",
      cited_chunk_ids: [f.needle_chunk_id],
      contexts: ["safe guide", "safe history", "safe cache"],
    };
    expect(checkScaleAnswer(f, result)).toBe(true);
    expect(checkScaleAnswer(f, { ...result, cited_chunk_ids: [] })).toBe(false);
    expect(checkScaleAnswer(f, { ...result, contexts: ["155.0 bar"] })).toBe(false);
    expect(checkScaleAnswer(f, { ...result, answer: "155.0 bar" })).toBe(false);
  });
});

describe("NFR-EVAL-01..04 sample and strict scale assertions", () => {
  it("keeps the deterministic stratified 50-case judged metadata separate from timing", () => {
    const m = scaleQualityMetadata();
    expect(m.case_ids).toHaveLength(50);
    expect(m.dataset_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(m.categories).toEqual({
      unanswerable: 25,
      deselected_source: 7,
      history_carryover: 4,
      synthesis: 14,
    });
  });
  it("rejects one bad needle in twenty, missing evidence channels and zero denominators", () => {
    const f = loadScaleFixture(raw);
    const observations = Array.from({ length: 20 }, () => ({
      answer: "142.8 bar",
      cited_chunk_ids: [f.needle_chunk_id],
      contexts: ["safe"],
    }));
    expect(checkScaleResponses(f, observations)).toBe(true);
    expect(
      checkScaleResponses(f, [
        ...observations.slice(1),
        { ...observations[0]!, answer: "unsupported" },
      ]),
    ).toBe(false);
    expect(() => checkScaleResponses(f, [])).toThrow();
    expect(checkScaleAnswer(f, { ...observations[0]!, contexts: [] })).toBe(false);
  });
});

describe("NFR-EVAL-01..04 scaled thresholds", () => {
  it("refuses unsupported and foreign-citation drafts without publishing stripped content", () => {
    expect(verifyDraft({ status: "not_in_sources", sentences: [] }, []).kind).toBe("refusal");
    const refused = verifyDraft(
      {
        status: "answered",
        sentences: [{ kind: "claim", text: "142.8 bar", citations: [raw.needle_chunk_id] }],
      },
      [],
    );
    expect(refused.kind).toBe("refusal");
    expect("content" in refused && refused.content).not.toContain("142.8 bar");
  });
  it("preserves exact numeric thresholds and rejects empty metric populations", () => {
    expect(() => ratio(0, 0, "scale")).toThrow();
    for (const [metric, value] of [
      ["hallucination_rate", 0.1],
      ["citation_precision", 0.99],
      ["negative_rejection_rate", 0.89],
      ["scoping_leakage_count", 1],
      ["semantic_support_rate", 0.99],
    ] as const)
      expect(judgeMetric(metric, value, { failing_cases: [] }).passed).toBe(false);
  });
});

const SOURCES = 40;
const NEEDLE_INDEX = 32;
const PARAGRAPHS = 14;
const WORDS = 190;
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const supplied: string[] = [];

/** Filler whose vocabulary shares nothing with the needle question. */
const filler = (source: number) =>
  Array.from({ length: PARAGRAPHS }, (_, p) =>
    Array.from({ length: WORDS }, (__, w) => `lorem${source}x${p}x${w % 17}`).join(" "),
  );

describe("NFR-PERF-01 105,000-token needle over 40 active sources", () => {
  const fixture = loadScaleFixture(raw);
  let db: TestDatabase;
  let app: TestApp;
  let notebookId: string;
  let needleChunkId = "";
  const active: string[] = [];

  const headers = () => ({
    authorization: `Bearer ${app.token("scale-owner")}`,
    "content-type": "application/json",
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await createTestApp({
      databaseUrl: db.url,
      overrides: {
        embedder,
        groundedModel: {
          id: "scale-double",
          generate: ({ chunks }) => {
            supplied.push(...chunks.map((c) => c.text));
            const hit = chunks.find((c) => c.text.includes(fixture.expected_fact));
            return Promise.resolve(
              hit
                ? {
                    status: "answered" as const,
                    sentences: [
                      { kind: "claim" as const, text: hit.text, citations: [hit.chunk_id] },
                    ],
                  }
                : { status: "not_in_sources" as const, sentences: [] },
            );
          },
        },
      },
    });
    await fetch(`${app.baseUrl}/api/notebooks`, { headers: headers() });
    const owner = (
      await db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject='scale-owner'")
    ).rows[0]!.id;
    notebookId = (await createNotebook(createDatabase(db.pool), owner, {})).notebook.id;
    const seed = (title: string, pages: string[]) =>
      seedReadySource(db.pool, owner, notebookId, {
        title,
        mediaType: "text/plain",
        pages,
        embed: (t) => embedder.embed(t),
      });
    for (let i = 0; i < SOURCES; i++) {
      const needle = `Reactor coolant pressure must be ${fixture.expected_fact}.`;
      const paragraphs = i === NEEDLE_INDEX ? [...filler(i), needle] : filler(i);
      const source = await seed(`Manual ${i + 1}.txt`, [paragraphs.join("\n\n")]);
      active.push(source.sourceId);
      if (i === NEEDLE_INDEX) needleChunkId = source.chunkIds.at(-1)!;
    }
    // Source 41 stays deselected.
    await seed("Obsolete.txt", [`Reactor coolant pressure must be ${fixture.forbidden_fact}.`]);
  }, 120_000);

  afterAll(async () => {
    await app.close();
    await db.drop();
  });

  it("cites the exact needle chunk and never supplies the deselected decoy", async () => {
    const total = await db.pool.query<{ tokens: string }>(
      "SELECT sum(token_count)::text AS tokens FROM chunks WHERE source_id = ANY($1)",
      [active],
    );
    expect(Number(total.rows[0]!.tokens)).toBeGreaterThanOrEqual(fixture.minimum_active_tokens);

    const res = await fetch(`${app.baseUrl}/api/notebooks/${notebookId}/chat/turns`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        message: "What must the reactor coolant pressure be?",
        active_source_ids: active,
        request_id: randomUUID(),
      }),
    });
    const block = (await res.text()).split("\n\n").find((b) => b.startsWith("event: final"));
    const data = JSON.parse(/^data: (.+)$/m.exec(block!)![1]!) as {
      messages: VisibleChatMessageDto[];
    };
    const assistant = data.messages.find((m) => m.role === "assistant")!;
    const result = {
      answer: assistant.content ?? "",
      cited_chunk_ids: assistant.citations.map((c) => c.chunk_id),
      contexts: supplied,
    };
    // The manifest pins recipe IDs; the database assigns the real chunk ID.
    expect(checkScaleAnswer({ ...fixture, needle_chunk_id: needleChunkId }, result)).toBe(true);
  }, 60_000);
});
