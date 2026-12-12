import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import { createDatabase, patchNotebookPreferences } from "@everlast-lm/db";
import { seedReadySource } from "@everlast-lm/db/testing";
import { DeterministicStructuredModel } from "../../src/testing/index.ts";
import type { StructuredModel } from "../../src/cloud/tokens.ts";
import { ReadyWatcherService } from "../../src/source-guides/ready-watcher.service.ts";
import { readJson, startTestApi, type TestApi } from "../support.ts";

/**
 * [018-curation-text-studio] T037 — Source Guide on every `Ready` transition through the real NestJS API and
 * PostgreSQL (FR-SI-02, FR-UI-02, C-02, D16, NFR-SEC-01). Ported from v4.0-legacy `package-v2-2.test.ts` /
 * `package-v2-2-runtime.test.ts` / `ready-hooks-logging.test.ts` guide cases. Deterministic structured double.
 */

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const deterministic = new DeterministicStructuredModel();
let failNext = false;
const model: StructuredModel = {
  ...Object.fromEntries(
    (["generateOverview", "generateFollowUps", "generateReportSuggestions"] as const).map((k) => [
      k,
      deterministic[k].bind(deterministic),
    ]),
  ),
  generateSourceGuide: vi.fn((input: Parameters<StructuredModel["generateSourceGuide"]>[0]) => {
    if (failNext) return Promise.reject(new Error("upstream said SECRET-DETAIL"));
    return deterministic.generateSourceGuide(input);
  }),
} as unknown as StructuredModel;

let api: TestApi;
let watcher: ReadyWatcherService;

beforeAll(async () => {
  api = await startTestApi({
    overrides: {
      embedder,
      structuredModel: model,
      // A page of 2 exercises the keyset cursor across pages in every watcher test.
      curationLimits: { readyWatcherIntervalMs: 3_600_000, readyWatcherBatchSize: 2 },
    },
  });
  watcher = api.app.app.get(ReadyWatcherService);
});
afterAll(async () => {
  await (api as TestApi | undefined)?.close();
});

async function owned(as: string) {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const nb = (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  return { nb, owner };
}

async function seed(owner: string, nb: string, text: string, title = "Spec.md") {
  return seedReadySource(api.db.pool, owner, nb, {
    title,
    pages: [text],
    embed: (t) => embedder.embed(t),
    mediaType: "text/markdown",
  });
}

const getGuide = (as: string, nb: string, sourceId: string, language?: string) =>
  api.fetch(
    `/api/notebooks/${nb}/sources/${sourceId}/guide${language ? `?language=${language}` : ""}`,
    { as },
  );

const LONG = Array.from({ length: 80 }, (_, i) => `Fact ${i} about port 8080 and mTLS.`).join(" ");

describe("[018] T037 guide on Ready (FR-SI-02, D16)", () => {
  it("generates one guide per Ready (source, revision) through the singleton scope and serves it", async () => {
    const { nb, owner } = await owned("guide-ready");
    const a = await seed(owner, nb, LONG);
    const b = await seed(owner, nb, "Another source about Server Alpha.", "Other.md");
    vi.mocked(model.generateSourceGuide).mockClear();

    await watcher.tick();
    await watcher.idle();
    await watcher.tick();
    await watcher.idle();

    const calls = vi.mocked(model.generateSourceGuide).mock.calls.map((c) => c[0].source);
    const forA = calls.filter((s) => s.source_id === a.sourceId);
    expect(forA).toHaveLength(1);
    expect(forA[0]!.chunks.every((c) => c.source_id === a.sourceId && c.revision === 1)).toBe(true);
    expect(calls.some((s) => s.source_id === b.sourceId)).toBe(true);

    const res = await getGuide("guide-ready", nb, a.sourceId);
    expect(res.status).toBe(200);
    const { guide } = await readJson<{
      guide: { status: string; language: string; revision: number; supporting_chunk_ids: string[] };
    }>(res);
    expect(guide).toMatchObject({ status: "GuideReady", language: "en-US", revision: 1 });
    expect(guide.supporting_chunk_ids.every((id) => a.chunkIds.includes(id))).toBe(true);
    // Latency is timed from the observed Ready transition, not from the generation start (Gate v2.0 #1).
    const stored = await api.db.pool.query<{ ready_at: Date | null; updated_at: Date }>(
      `SELECT g.ready_at, s.updated_at FROM source_guides g JOIN sources s ON s.id = g.source_id
        WHERE g.source_id = $1`,
      [a.sourceId],
    );
    expect(stored.rows[0]!.ready_at?.getTime()).toBe(stored.rows[0]!.updated_at.getTime());
  });

  it("dispatches every source that became Ready at the same instant exactly once across keyset pages", async () => {
    const { nb, owner } = await owned("guide-batch");
    const ids: string[] = [];
    for (let i = 0; i < 5; i++)
      ids.push((await seed(owner, nb, `Batch source ${i}.`, `B${i}.md`)).sourceId);
    await api.db.pool.query("UPDATE sources SET updated_at = now() WHERE id = ANY($1::uuid[])", [
      ids,
    ]);
    // Only the keyset poll may trigger here: the durable events are closed.
    await api.db.pool.query(
      "UPDATE source_publication_events SET status = 'Done' WHERE source_id = ANY($1::uuid[])",
      [ids],
    );
    vi.mocked(model.generateSourceGuide).mockClear();
    await watcher.tick();
    await watcher.idle();
    await watcher.tick();
    await watcher.idle();
    const calls = vi.mocked(model.generateSourceGuide).mock.calls.map((c) => c[0].source.source_id);
    for (const id of ids) expect(calls.filter((c) => c === id)).toHaveLength(1);
  });

  it("generates the Ready guide in the notebook's effective output language, not en-US (FR-UI-02)", async () => {
    const { nb, owner } = await owned("guide-lang");
    await patchNotebookPreferences(createDatabase(api.db.pool), owner, nb, {
      output_language: "de-DE",
    });
    const src = await seed(owner, nb, LONG);
    await watcher.tick();
    await watcher.idle();
    const { guide } = await readJson<{ guide: { status: string; language: string } }>(
      await getGuide("guide-lang", nb, src.sourceId),
    );
    expect(guide).toMatchObject({ status: "GuideReady", language: "de-DE" });
  });

  it("keeps GuideFailed readable without leaking upstream details (NFR-SEC-01)", async () => {
    const { nb, owner } = await owned("guide-failed");
    const src = await seed(owner, nb, LONG);
    const logs: string[] = [];
    const spy = vi
      .spyOn(console, "warn")
      .mockImplementation((...args) => void logs.push(args.join(" ")));
    const spyErr = vi
      .spyOn(console, "error")
      .mockImplementation((...args) => void logs.push(args.join(" ")));
    failNext = true;
    try {
      await watcher.tick();
      await watcher.idle();
    } finally {
      failNext = false;
      spy.mockRestore();
      spyErr.mockRestore();
    }
    const res = await getGuide("guide-failed", nb, src.sourceId);
    const body = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(body)).toEqual({
      guide: { status: "GuideFailed", language: "en-US", revision: 1 },
    });
    expect(body).not.toContain("SECRET");
    expect(logs.join("\n")).not.toContain("SECRET-DETAIL");
    // A failing guide is logged (names only), never swallowed (LOG-HOOK-01).
    expect(logs.join("\n")).toContain("source_guide.generate");
    const content = await api.fetch(`/api/notebooks/${nb}/sources/${src.sourceId}/content`, {
      as: "guide-failed",
    });
    expect(content.status).toBe(200);
  });
});

describe("[018] T044 getSourceGuide route (FR-SI-02, FR-PL-01, FR-WM-04)", () => {
  it("answers 403 for a foreign notebook, 404 for an unknown source and 409 SourceNotReady", async () => {
    const { nb, owner } = await owned("guide-route");
    const src = await seed(owner, nb, LONG);
    expect((await getGuide("guide-intruder", nb, src.sourceId)).status).toBe(403);
    const unknown = await getGuide("guide-route", nb, randomUUID());
    expect(unknown.status).toBe(404);
    await api.db.pool.query("UPDATE sources SET status = 'Processing' WHERE id = $1", [
      src.sourceId,
    ]);
    const notReady = await getGuide("guide-route", nb, src.sourceId);
    expect(notReady.status).toBe(409);
    expect((await readJson<{ error: { code: string } }>(notReady)).error.code).toBe(
      "SourceNotReady",
    );
    expect((await getGuide("guide-route", nb, src.sourceId, "xx-INVALID")).status).toBe(422);
  });

  it("serves the primary language without admission and polls a missing primary guide as pending", async () => {
    const { nb, owner } = await owned("guide-primary");
    const src = await seed(owner, nb, LONG);
    const first = await getGuide("guide-primary", nb, src.sourceId);
    expect(first.status).toBe(200);
    expect((await readJson<{ guide: { status: string } }>(first)).guide.status).toMatch(
      /GuidePending|GuideReady/,
    );
    await watcher.idle();
    const again = await readJson<{ guide: { status: string } }>(
      await getGuide("guide-primary", nb, src.sourceId),
    );
    expect(again.guide.status).toBe("GuideReady");
    const admissions = await api.db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM guide_admissions WHERE notebook_id = $1",
      [nb],
    );
    expect(admissions.rows[0]!.n).toBe(0);
  });
});
