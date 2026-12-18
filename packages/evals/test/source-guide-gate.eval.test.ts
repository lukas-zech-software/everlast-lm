// Ported from v4.0-legacy:packages/evals/test/source-guide-gate.eval.test.ts ([018-curation-text-studio] T039).
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import type { OutputLanguage } from "@everlast-lm/contracts";
import { createDatabase, patchNotebookPreferences } from "@everlast-lm/db";
import { createTestDatabase, seedReadySource, type TestDatabase } from "@everlast-lm/db/testing";
import {
  createTestApp,
  DeterministicStructuredModel,
  type StructuredModel,
} from "@everlast-lm/api/testing";
import { buildCorpus } from "../src/corpus.ts";

/**
 * Gate v2.0 #1 (SRS §5.4, FR-SI-02, NFR-EVAL-02/04), deterministic part: every golden-corpus source that reaches
 * `Ready` gets its Source Guide asynchronously through the real API, Ready watcher, C-02 singleton read and
 * PostgreSQL, in two output languages (20 samples). Supporting chunk IDs stay inside their source (precision 1.0,
 * leakage 0) and the full text stays readable while the guide is pending or failed. The model is a TEST DOUBLE;
 * the live Flash-Lite `≤ 30.0 s` P95 run (DEV-07) is UNAVAILABLE here and belongs to the Gate v4.5 run (4.5.5).
 */

const GATE_P95_MS = 30_000;
const LANGUAGES = ["en-US", "de-DE"] as const;
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const deterministic = new DeterministicStructuredModel();

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.drop());

function withGuide(generateSourceGuide: StructuredModel["generateSourceGuide"]): StructuredModel {
  return {
    generateOverview: deterministic.generateOverview.bind(deterministic),
    generateFollowUps: deterministic.generateFollowUps.bind(deterministic),
    generateReportSuggestions: deterministic.generateReportSuggestions.bind(deterministic),
    generateSourceGuide,
  };
}

interface GuideBody {
  guide: { status: string; language: string; supporting_chunk_ids?: string[] };
}

async function harness(model: StructuredModel) {
  const app = await createTestApp({
    databaseUrl: db.url,
    overrides: { embedder, structuredModel: model, curationLimits: { readyWatcherIntervalMs: 25 } },
  });
  const subject = `guide-eval-${randomUUID()}`;
  const call = (path: string, init: RequestInit = {}) =>
    fetch(`${app.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${app.token(subject)}`,
        "content-type": "application/json",
      },
    });
  const notebook = async (language: OutputLanguage) => {
    const res = await call("/api/notebooks", { method: "POST", body: "{}" });
    const nb = ((await res.json()) as { notebook: { id: string } }).notebook.id;
    const owner = (
      await db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [subject])
    ).rows[0]!.id;
    await patchNotebookPreferences(createDatabase(db.pool), owner, nb, {
      output_language: language,
    });
    return { nb, owner };
  };
  /** Polls the public route until the guide leaves `GuidePending` (bounded). */
  const settle = async (nb: string, sourceId: string): Promise<GuideBody["guide"]> => {
    for (let i = 0; i < 400; i++) {
      const res = await call(`/api/notebooks/${nb}/sources/${sourceId}/guide`);
      const { guide } = (await res.json()) as GuideBody;
      if (guide.status !== "GuidePending") return guide;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("guide did not settle");
  };
  return { app, call, notebook, settle };
}

const p95 = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? 0;
};

describe("Gate v2.0 #1 Source Guide (deterministic, real API)", () => {
  it("guides all 10 corpus sources in en-US and de-DE with in-source chunk IDs; text readable while pending", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const h = await harness(
      withGuide(async (input) => {
        await gate;
        return deterministic.generateSourceGuide(input);
      }),
    );
    try {
      const samples: Array<{
        nb: string;
        sourceId: string;
        chunkIds: string[];
        language: string;
        readyAt: number;
      }> = [];
      for (const language of LANGUAGES) {
        const { nb, owner } = await h.notebook(language);
        for (const doc of buildCorpus()) {
          const seeded = await seedReadySource(db.pool, owner, nb, {
            title: doc.title,
            mediaType: doc.mediaType,
            pages: doc.pages,
            embed: (t) => embedder.embed(t),
          });
          samples.push({ nb, language, ...seeded, readyAt: performance.now() });
        }
      }
      // Inspector not blocked: the full text is readable while every guide is still pending.
      const first = samples[0]!;
      const pending = (await (
        await h.call(`/api/notebooks/${first.nb}/sources/${first.sourceId}/guide`)
      ).json()) as GuideBody;
      expect(pending.guide.status).toBe("GuidePending");
      expect(
        (await h.call(`/api/notebooks/${first.nb}/sources/${first.sourceId}/content`)).status,
      ).toBe(200);
      release();

      const results = await Promise.all(
        samples.map(async (s) => {
          const guide = await h.settle(s.nb, s.sourceId);
          return { ...s, guide, fromReadyMs: performance.now() - s.readyAt };
        }),
      );
      expect(results).toHaveLength(20);
      const ready = results.filter((r) => r.guide.status === "GuideReady");
      expect(ready.length / results.length).toBe(1);
      for (const r of results) {
        expect(r.guide.language).toBe(r.language);
        const cited = r.guide.supporting_chunk_ids ?? [];
        expect(cited.length).toBeGreaterThan(0);
        // NFR-EVAL-02 precision 1.0 and NFR-EVAL-04 leakage 0 for guide support.
        expect(cited.every((id) => r.chunkIds.includes(id))).toBe(true);
      }
      expect(p95(results.map((r) => r.fromReadyMs))).toBeLessThan(GATE_P95_MS);
    } finally {
      release();
      await h.app.close();
    }
  });

  it("fails honestly: support outside the source ends GuideFailed and the text stays readable", async () => {
    const h = await harness(
      withGuide(async (input) => ({
        ...(await deterministic.generateSourceGuide(input)),
        supporting_chunk_ids: [randomUUID()],
      })),
    );
    try {
      const { nb, owner } = await h.notebook("en-US");
      const doc = buildCorpus()[0]!;
      const seeded = await seedReadySource(db.pool, owner, nb, {
        title: doc.title,
        mediaType: doc.mediaType,
        pages: doc.pages,
        embed: (t) => embedder.embed(t),
      });
      const guide = await h.settle(nb, seeded.sourceId);
      expect(guide).toEqual({ status: "GuideFailed", language: "en-US", revision: 1 });
      expect((await h.call(`/api/notebooks/${nb}/sources/${seeded.sourceId}/content`)).status).toBe(
        200,
      );
    } finally {
      await h.app.close();
    }
  });
});
