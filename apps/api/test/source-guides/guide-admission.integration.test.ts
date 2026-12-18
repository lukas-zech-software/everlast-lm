import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import { createDatabase, patchNotebookPreferences } from "@everlast-lm/db";
import { createTestDatabase, seedReadySource, type TestDatabase } from "@everlast-lm/db/testing";
import { DeterministicStructuredModel } from "../../src/testing/index.ts";
import type { StructuredModel } from "../../src/cloud/tokens.ts";
import { ReadyWatcherService } from "../../src/source-guides/ready-watcher.service.ts";
import { readJson, startTestApi, type TestApi } from "../support.ts";

/**
 * [018-curation-text-studio] T038 — on-demand Source Guide language variants (FR-SI-02, FR-UI-02, D16), ported from
 * v4.0-legacy `apps/api/test/guide-admission.integration.test.ts` and `source-guide-sync.test.ts`. A held TEST
 * DOUBLE makes running generations observable. Pending variants answer `200 GuidePending` (4.5.3 contract).
 */

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const deterministic = new DeterministicStructuredModel();

/** The deterministic double with a replaced guide call; the other structured calls stay bound to it. */
function withGuide(generateSourceGuide: StructuredModel["generateSourceGuide"]): StructuredModel {
  return {
    generateOverview: deterministic.generateOverview.bind(deterministic),
    generateFollowUps: deterministic.generateFollowUps.bind(deterministic),
    generateReportSuggestions: deterministic.generateReportSuggestions.bind(deterministic),
    generateSourceGuide,
  };
}

function heldModel() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const state = { calls: 0, release: () => release() };
  const model = withGuide(async (input) => {
    state.calls += 1;
    await gate;
    return deterministic.generateSourceGuide(input);
  });
  return { model, state };
}

const waitFor = async (check: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200 && !(await check()); i++) await new Promise((r) => setTimeout(r, 10));
};

async function owned(api: TestApi, as: string) {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const nb = (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  return { nb, owner };
}

const seed = (api: TestApi, owner: string, nb: string, i: number) =>
  seedReadySource(api.db.pool, owner, nb, {
    title: `Vendor${i}.txt`,
    mediaType: "text/plain",
    pages: [`Vendor ${i} recorded a proposal in 2020.`],
    embed: (t) => embedder.embed(t),
  });

const admissions = async (api: TestApi, nb: string, active = false) =>
  (
    await api.db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM guide_admissions WHERE notebook_id = $1${active ? " AND finished_at IS NULL" : ""}`,
      [nb],
    )
  ).rows[0]!.n;

describe("[018] T038 on-demand guide admission (FR-SI-02, FR-UI-02)", () => {
  let api: TestApi;
  let watcher: ReadyWatcherService;
  const held = heldModel();
  beforeAll(async () => {
    api = await startTestApi({
      overrides: {
        embedder,
        structuredModel: held.model,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    watcher = api.app.app.get(ReadyWatcherService);
  });
  afterAll(async () => {
    held.state.release();
    await watcher.idle();
    await api.close();
  });

  it("limits concurrent variants to 2 (429 GuideAdmissionLimited), deduplicates and lets Ready guides bypass the ledger", async () => {
    const { nb, owner } = await owned(api, "guide-limit");
    const sources = [];
    for (let i = 0; i < 5; i++) sources.push(await seed(api, owner, nb, i));
    const path = (id: string) => `/api/notebooks/${nb}/sources/${id}/guide?language=fr-FR`;

    const responses = await Promise.all(
      sources.map((s) => api.fetch(path(s.sourceId), { as: "guide-limit" })),
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(2);
    expect(statuses.filter((s) => s === 429)).toHaveLength(3);
    const limited = responses.find((r) => r.status === 429)!;
    expect((await readJson<{ error: { code: string } }>(limited)).error.code).toBe(
      "GuideAdmissionLimited",
    );
    await waitFor(() => held.state.calls >= 2);
    expect(held.state.calls).toBe(2);

    const admitted = sources[statuses.indexOf(200)]!;
    const repeats = await Promise.all(
      Array.from({ length: 5 }, () => api.fetch(path(admitted.sourceId), { as: "guide-limit" })),
    );
    expect(repeats.every((r) => r.status === 200)).toBe(true);
    expect(held.state.calls).toBe(2);

    // Ordinary Ready-triggered guides (primary language) bypass the on-demand ledger even while both slots are busy.
    await watcher.tick();
    await waitFor(() => held.state.calls >= 7);
    expect(held.state.calls).toBe(7);
    expect(await admissions(api, nb)).toBe(2);

    held.state.release();
    await watcher.idle();
    await waitFor(async () => (await admissions(api, nb, true)) === 0);
    const retry = await api.fetch(path(sources[statuses.indexOf(429)]!.sourceId), {
      as: "guide-limit",
    });
    expect(retry.status).toBe(200);
  });

  it("does not charge a request for the primary language; another notebook language is a charged variant", async () => {
    const { nb, owner } = await owned(api, "guide-primary-lang");
    const src = await seed(api, owner, nb, 9);
    const path = (lang: string) =>
      `/api/notebooks/${nb}/sources/${src.sourceId}/guide?language=${lang}`;
    await Promise.all(
      Array.from({ length: 4 }, () => api.fetch(path("en-US"), { as: "guide-primary-lang" })),
    );
    await watcher.idle();
    expect(await admissions(api, nb)).toBe(0);

    await patchNotebookPreferences(createDatabase(api.db.pool), owner, nb, {
      output_language: "de-DE",
    });
    const variant = await api.fetch(path("de-DE"), { as: "guide-primary-lang" });
    expect(variant.status).toBe(200);
    await watcher.idle();
    // The primary language of (source, revision) stays frozen; de-DE is an on-demand variant.
    expect(await admissions(api, nb)).toBe(1);
  });
});

describe("[018] T038 D16 restart recovery (FR-SI-02, D16)", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.drop());

  it("drops orphaned GuidePending rows and releases admissions keeping start times; Ready guides are reused", async () => {
    const first = await startTestApi({
      db,
      overrides: {
        embedder,
        structuredModel: deterministic,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    const { nb, owner } = await owned(first, "guide-restart");
    const src = await seed(first, owner, nb, 1);
    await first.app.app.get(ReadyWatcherService).tick();
    await first.app.app.get(ReadyWatcherService).idle();
    await db.pool.query(
      `INSERT INTO source_guides (source_id, revision, output_language, notebook_id, status, updated_at)
       VALUES ($1, 1, 'it-IT', $2, 'GuidePending', now() - interval '1 minute')`,
      [src.sourceId, nb],
    );
    await db.pool.query(
      `INSERT INTO guide_admissions (id, notebook_id, source_id, revision, output_language, started_at)
       VALUES (gen_random_uuid(), $1, $2, 1, 'it-IT', now() - interval '5 minutes')`,
      [nb, src.sourceId],
    );
    await first.close();

    let calls = 0;
    const counting = withGuide((input) => {
      calls += 1;
      return deterministic.generateSourceGuide(input);
    });
    const second = await startTestApi({
      db,
      overrides: {
        embedder,
        structuredModel: counting,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    try {
      const pending = await db.pool.query(
        "SELECT 1 FROM source_guides WHERE status = 'GuidePending'",
      );
      expect(pending.rowCount).toBe(0);
      const ledger = await db.pool.query<{ finished: boolean; started_at: Date }>(
        "SELECT finished_at IS NOT NULL AS finished, started_at FROM guide_admissions WHERE notebook_id = $1",
        [nb],
      );
      expect(ledger.rows).toHaveLength(1);
      expect(ledger.rows[0]!.finished).toBe(true);
      expect(Date.now() - ledger.rows[0]!.started_at.getTime()).toBeGreaterThan(4 * 60_000);
      const w = second.app.app.get(ReadyWatcherService);
      await w.tick();
      await w.idle();
      expect(calls).toBe(0);
    } finally {
      await second.close();
    }
  });
  it("generates a guide from a durable publication event older than the poll lookback and closes the event", async () => {
    const api = await startTestApi({
      db,
      overrides: {
        embedder,
        structuredModel: deterministic,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    try {
      const { nb, owner } = await owned(api, "guide-event");
      const src = await seed(api, owner, nb, 7);
      // Published an hour ago: outside the 30 s keyset lookback, so only its durable event (recorded with the Ready
      // publication) can trigger the guide.
      await db.pool.query(
        "UPDATE sources SET updated_at = now() - interval '1 hour' WHERE id = $1",
        [src.sourceId],
      );
      const w = api.app.app.get(ReadyWatcherService);
      await w.tick();
      await w.idle();
      await w.tick();
      const guide = await db.pool.query<{ status: string }>(
        "SELECT status FROM source_guides WHERE source_id = $1",
        [src.sourceId],
      );
      expect(guide.rows.map((r) => r.status)).toEqual(["GuideReady"]);
      const events = await db.pool.query<{ status: string }>(
        "SELECT status FROM source_publication_events WHERE source_id = $1",
        [src.sourceId],
      );
      expect(events.rows.length).toBeGreaterThan(0);
      expect(events.rows.every((r) => r.status === "Done")).toBe(true);
    } finally {
      await api.close();
    }
  });
});
