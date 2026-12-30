import { describe, expect, it, vi } from "vitest";
import { captureLogLines } from "@everlast-lm/testkit/telemetry";
import { createVertexStructuredGenerationFromEnv, type GenAiFactory } from "@everlast-lm/cloud";
import { AppError } from "@everlast-lm/contracts";
import type { SaveSourceGuideInput } from "@everlast-lm/db";
import type { StructuredModel, StructuredSourceMaterial } from "../../src/cloud/tokens.ts";
import {
  countSentences,
  runGuidePipeline,
  type GuideReader,
} from "../../src/source-guides/guide-generator.ts";

/**
 * [018-curation-text-studio] T037 — Source Guide pipeline, ported from v4.0-legacy
 * `apps/api/test/source-guides/package-v2-2.test.ts` guide cases (FR-SI-02, C-02, D13, DEV-07, NFR-SEC-01).
 * TEST DOUBLES: reader, store and structured model.
 */

const NB = "11111111-1111-4111-8111-111111111111";
const SRC = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const C1 = "018f6b40-0001-7000-8000-000000000001";
const C2 = "018f6b40-0001-7000-8000-000000000002";
const FOREIGN = "018f6b40-0001-7000-8000-0000000000ff";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

function material(wordCount = 120): StructuredSourceMaterial {
  return {
    source_id: SRC,
    revision: 1,
    title: "Spec.pdf",
    word_count: wordCount,
    chunks: [
      { chunk_id: C1, text: "Port 8080 requires mTLS.", source_id: SRC, revision: 1 },
      { chunk_id: C2, text: "Server Alpha runs there.", source_id: SRC, revision: 1 },
    ],
  };
}

function harness(
  generate: StructuredModel["generateSourceGuide"],
  options: { wordCount?: number; verify?: () => Promise<void> } = {},
) {
  const saved: SaveSourceGuideInput[] = [];
  const dropped: string[] = [];
  const reads: Array<{ sourceId: string; revision: number }> = [];
  const reader: GuideReader = {
    read: (input) => {
      reads.push({ sourceId: input.sourceId, revision: input.revision });
      return Promise.resolve(material(options.wordCount));
    },
    verify: options.verify ?? (() => Promise.resolve()),
  };
  const sleeps: number[] = [];
  const model = { generateSourceGuide: vi.fn(generate) } as unknown as StructuredModel;
  const run = () =>
    runGuidePipeline(
      {
        reader,
        model,
        store: {
          save: (g) => Promise.resolve(void saved.push(g)),
          dropPending: (g) => Promise.resolve(void dropped.push(g.source_id)),
        },
        sleep: (ms) => Promise.resolve(void sleeps.push(ms)),
      },
      {
        notebookId: NB,
        ownerId: OWNER,
        sourceId: SRC,
        revision: 1,
        outputLanguage: "en-US",
        readyAt: "2026-12-11T10:00:00.000Z",
      },
    );
  return { run, saved, dropped, reads, sleeps, model };
}

const transient = () => Object.assign(new Error("429 upstream detail SECRET"), { transient: true });

describe("[018] T037 Source Guide pipeline (FR-SI-02, C-02, D13)", () => {
  it("reads the singleton scope [source_id], retries transient errors after 100 ms then 200 ms and publishes Ready", async () => {
    let calls = 0;
    const h = harness(() => {
      calls += 1;
      if (calls < 3) return Promise.reject(transient());
      return Promise.resolve({
        summary_md: "Port 8080 requires mTLS for Server Alpha.",
        key_topics: ["mTLS", "Server Alpha"],
        supporting_chunk_ids: [C1, C2],
      });
    });
    const outcome = await h.run();
    expect(outcome.status).toBe("GuideReady");
    expect(h.reads[0]).toEqual({ sourceId: SRC, revision: 1 });
    expect(h.sleeps).toEqual([100, 200]);
    expect(h.saved.map((g) => g.status)).toEqual(["GuidePending", "GuideReady"]);
    expect(h.saved[1]).toMatchObject({
      output_language: "en-US",
      supporting_chunk_ids: [C1, C2],
      key_topics: ["mTLS", "Server Alpha"],
      source_word_count: 120,
      ready_at: "2026-12-11T10:00:00.000Z",
    });
  });

  it("gives up after 3 transient attempts and stores GuideFailed with a sanitized code only", async () => {
    const h = harness(() => Promise.reject(transient()));
    const outcome = await h.run();
    expect(outcome.status).toBe("GuideFailed");
    expect(h.model.generateSourceGuide).toHaveBeenCalledTimes(3);
    const failed = h.saved.at(-1)!;
    expect(failed).toMatchObject({ status: "GuideFailed", failure_code: "GuideGenerationFailed" });
    expect(JSON.stringify(h.saved)).not.toContain("SECRET");
  });

  it("stores no failure when the call does not fit into a guest's tokens, so the guide can follow later (FR-GA-05)", async () => {
    const refused = new AppError("GuestQuotaExceeded", 429, "does not fit");
    const h = harness(() => Promise.reject(refused));
    await expect(h.run()).rejects.toBe(refused);
    expect(h.model.generateSourceGuide).toHaveBeenCalledTimes(1);
    expect(h.saved.map((g) => g.status)).toEqual(["GuidePending"]);
    expect(h.dropped).toEqual([SRC]);
  });

  it("does not retry non-transient errors", async () => {
    const h = harness(() => Promise.reject(new Error("schema mismatch")));
    expect((await h.run()).status).toBe("GuideFailed");
    expect(h.model.generateSourceGuide).toHaveBeenCalledTimes(1);
    expect(h.sleeps).toEqual([]);
  });

  it("fails closed when supporting chunks are missing or outside the source (D13)", async () => {
    for (const ids of [[], [FOREIGN]]) {
      const h = harness(() =>
        Promise.resolve({ summary_md: "A summary.", key_topics: ["A"], supporting_chunk_ids: ids }),
      );
      expect((await h.run()).status).toBe("GuideFailed");
    }
  });

  it("rejects, never truncates, over-long output (DEV-07)", async () => {
    const cases = [
      { summary_md: `${words(351)}.`, key_topics: ["A"] },
      { summary_md: "Fine.", key_topics: Array.from({ length: 11 }, (_, i) => `T${i}`) },
      { summary_md: "Fine.", key_topics: ["x".repeat(61)] },
      { summary_md: "Fine.", key_topics: [] },
    ];
    for (const c of cases) {
      const h = harness(() => Promise.resolve({ ...c, supporting_chunk_ids: [C1] }));
      expect((await h.run()).status, JSON.stringify(c).slice(0, 60)).toBe("GuideFailed");
    }
    const exact = harness(() =>
      Promise.resolve({
        summary_md: `${words(350)}.`,
        key_topics: Array.from({ length: 10 }, () => "🌱".repeat(60)),
        supporting_chunk_ids: [C1],
      }),
    );
    expect((await exact.run()).status).toBe("GuideReady");
  });

  it("sources under 50 words need exactly one sentence and 1–3 topics", async () => {
    const ok = harness(
      () =>
        Promise.resolve({
          summary_md: "Port 8080 requires mTLS, e.g. for Server Alpha.",
          key_topics: ["mTLS", "Ports", "Alpha"],
          supporting_chunk_ids: [C1],
        }),
      { wordCount: 8 },
    );
    expect((await ok.run()).status).toBe("GuideReady");
    for (const bad of [
      { summary_md: "Port 8080 requires mTLS. Alpha runs there.", key_topics: ["mTLS"] },
      { summary_md: "One sentence.", key_topics: ["A", "B", "C", "D"] },
    ]) {
      const h = harness(() => Promise.resolve({ ...bad, supporting_chunk_ids: [C1] }), {
        wordCount: 8,
      });
      expect((await h.run()).status).toBe("GuideFailed");
    }
  });

  it("rejects reader material outside the requested (source, revision) before storing anything (C-02)", async () => {
    const saved: SaveSourceGuideInput[] = [];
    const foreign = material();
    foreign.chunks[1] = { ...foreign.chunks[1]!, revision: 2 };
    const run = runGuidePipeline(
      {
        reader: { read: () => Promise.resolve(foreign), verify: () => Promise.resolve() },
        model: { generateSourceGuide: vi.fn() } as unknown as StructuredModel,
        store: {
          save: (g) => Promise.resolve(void saved.push(g)),
          dropPending: () => Promise.resolve(),
        },
      },
      { notebookId: NB, ownerId: OWNER, sourceId: SRC, revision: 1, outputLanguage: "en-US" },
    );
    await expect(run).rejects.toMatchObject({ code: "SourceSnapshotInvalid" });
    expect(saved).toEqual([]);
  });

  it("stores nothing when the snapshot is no longer current before publication (C-02)", async () => {
    const h = harness(
      () => Promise.resolve({ summary_md: "A.", key_topics: ["A"], supporting_chunk_ids: [C1] }),
      { verify: () => Promise.reject(new Error("revision replaced")) },
    );
    const outcome = await h.run();
    expect(outcome.status).toBe("GuideFailed");
    expect(h.saved.some((g) => g.status === "GuideReady")).toBe(false);
  });
});

describe("[018] T037 Vertex adapter inside the pipeline (FR-SI-02, D23, NFR-SEC-01)", () => {
  it("stores GuideFailed without upstream text when the real adapter rejects; never retries a 400", async () => {
    const calls: unknown[] = [];
    const factory: GenAiFactory = () => ({
      models: {
        generateContent: (request) => {
          calls.push(request);
          return Promise.reject(
            Object.assign(new Error("secret-detail from upstream"), {
              name: "ApiError",
              status: 400,
            }),
          );
        },
      },
    });
    const logs = captureLogLines();
    try {
      const model = createVertexStructuredGenerationFromEnv({ VERTEX_PROJECT: "p" }, factory)!;
      const saved: SaveSourceGuideInput[] = [];
      const outcome = await runGuidePipeline(
        {
          reader: { read: () => Promise.resolve(material()), verify: () => Promise.resolve() },
          model,
          store: {
            save: (g) => Promise.resolve(void saved.push(g)),
            dropPending: () => Promise.resolve(),
          },
          sleep: () => Promise.resolve(),
        },
        { notebookId: NB, ownerId: OWNER, sourceId: SRC, revision: 1, outputLanguage: "en-US" },
      );
      expect(outcome.status).toBe("GuideFailed");
      expect(calls).toHaveLength(1);
      expect(saved.at(-1)).toMatchObject({
        status: "GuideFailed",
        failure_code: "GuideGenerationFailed",
      });
      expect(JSON.stringify(saved)).not.toContain("secret-detail");
      // The pipeline's own log carries names only; the adapter's server-side warning is its documented exception.
      const adapterWarning = "Vertex AI structured generation failed";
      const own = logs.entries().filter((e) => e.message !== adapterWarning);
      expect(own.length).toBeGreaterThan(0);
      expect(JSON.stringify(own)).not.toContain("secret-detail");
      expect(
        logs
          .lines()
          .filter((l) => !l.includes(adapterWarning))
          .join("\n"),
      ).not.toContain("secret-detail");
    } finally {
      logs.restore();
    }
  });
});

describe("[018] T037 sentence counting (FR-SI-02, live Gate v2.0 #1)", () => {
  it("counts one sentence across line breaks, abbreviations and ordinals; two sentences stay two", () => {
    expect(countSentences("Der Vertrag gilt z. B. ab dem 10. Mai für Fr. Meyer.")).toBe(1);
    expect(countSentences("The **policy**\napplies e.g. to staff.")).toBe(1);
    expect(countSentences("First sentence. Second sentence.")).toBe(2);
    expect(countSentences("Intro:\n- item one\n- item two")).toBe(3);
    expect(countSentences("Really? Yes!")).toBe(2);
    expect(countSentences("")).toBe(0);
  });
});
