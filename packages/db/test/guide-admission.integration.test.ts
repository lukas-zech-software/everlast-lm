import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "../src/testing.ts";
import {
  createNotebook,
  admitOnDemandGuide,
  finishOnDemandGuide,
  recoverOnDemandGuides,
  createDatabase,
  claimPrimaryGuideLanguage,
  deleteNotebook,
} from "../src/index.ts";
/** [008-studio-text-reports] T072 — FR-SI-02/FR-ST-11/NFR-SEC-02, real PostgreSQL admission. */
let db: TestDatabase;
let dropDb: (() => Promise<void>) | undefined;
beforeAll(async () => {
  db = await createTestDatabase();
  dropDb = () => db.drop();
});
afterAll(async () => {
  await dropDb?.();
});
async function fixture() {
  const owner = await createTestUser(db.pool);
  const { notebook } = await createNotebook(createDatabase(db.pool), owner, {});
  const source = await seedReadySource(db.pool, owner, notebook.id, {
    title: "facts",
    mediaType: "text/plain",
    pages: ["A fact in 2020."],
    embed: (texts) => Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0))),
  });
  return { notebook_id: notebook.id, user_id: owner, source_id: source.sourceId, revision: 1 };
}
it("serializes concurrent admissions, charges duplicates once and releases failed slots", async () => {
  const f = await fixture();
  const inputs = Array.from({ length: 12 }, (_, i) => ({ ...f, output_language: `test-${i}` }));
  const results = await Promise.all(inputs.map((input) => admitOnDemandGuide(db.pool, input)));
  expect(results.filter((r) => r.state === "started")).toHaveLength(2);
  expect(results.filter((r) => r.state === "concurrency")).toHaveLength(10);
  const idx = results.findIndex((r) => r.state === "started"),
    input = inputs[idx]!;
  expect((await admitOnDemandGuide(db.pool, input)).state).toBe("deduplicated");
  const started = results[idx]!;
  if (started.state !== "started") throw new Error("not admitted");
  await finishOnDemandGuide(db.pool, started.id);
  expect((await admitOnDemandGuide(db.pool, { ...f, output_language: "new" })).state).toBe(
    "started",
  );
});
it("counts failed starts in a rolling hour, including across restart and boundary", async () => {
  const f = await fixture();
  const now = new Date("2026-11-07T12:59:59Z");
  for (let i = 0; i < 20; i++) {
    const r = await admitOnDemandGuide(db.pool, { ...f, output_language: `variant-${i}` }, { now });
    expect(r.state).toBe("started");
    if (r.state === "started") await finishOnDemandGuide(db.pool, r.id);
  }
  expect(
    (
      await admitOnDemandGuide(
        db.pool,
        { ...f, output_language: "blocked" },
        { now: new Date(now.getTime() + 2000) },
      )
    ).state,
  ).toBe("rate");
  await recoverOnDemandGuides(createDatabase(db.pool));
  expect(
    (
      await admitOnDemandGuide(
        db.pool,
        { ...f, output_language: "still-blocked" },
        { now: new Date(now.getTime() + 3000) },
      )
    ).state,
  ).toBe("rate");
  expect(
    (
      await admitOnDemandGuide(
        db.pool,
        { ...f, output_language: "hour-later" },
        { now: new Date(now.getTime() + 3600000) },
      )
    ).state,
  ).toBe("started");
  await recoverOnDemandGuides(createDatabase(db.pool));
  expect(
    (
      await db.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM guide_admissions WHERE notebook_id=$1 AND finished_at IS NULL",
        [f.notebook_id],
      )
    ).rows[0]?.n,
  ).toBe(0);
  expect(
    (
      await db.pool.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM guide_admissions WHERE notebook_id=$1",
        [f.notebook_id],
      )
    ).rows[0]?.n,
  ).toBe(1);
});
it("honors configuration and rejects foreign ownership or stale scope without charging", async () => {
  const f = await fixture();
  const foreign = await createTestUser(db.pool);
  await expect(
    admitOnDemandGuide(db.pool, { ...f, user_id: foreign, output_language: "fr-FR" }),
  ).rejects.toThrow();
  await expect(
    admitOnDemandGuide(db.pool, { ...f, revision: 2, output_language: "fr-FR" }),
  ).rejects.toThrow();
  const options = { maxConcurrent: 1, maxStartsPerHour: 1 };
  const r = await admitOnDemandGuide(db.pool, { ...f, output_language: "fr-FR" }, options);
  expect(r.state).toBe("started");
  if (r.state === "started") await finishOnDemandGuide(db.pool, r.id);
  expect(
    (await admitOnDemandGuide(db.pool, { ...f, output_language: "de-DE" }, options)).state,
  ).toBe("rate");
});

type Fixture = Awaited<ReturnType<typeof fixture>>;
/**
 * FR-SI-02 / FR-GC-01 / FR-WM-01: owner-serializing operations must not deadlock a chat write. The FK checks
 * of a chat insert take KEY SHARE on the notebook row and then on the owner row, so hold the first, let the
 * operation queue on the notebook, then take the second.
 */
it.each<[string, (f: Fixture) => Promise<unknown>]>([
  ["on-demand admission", (f) => admitOnDemandGuide(db.pool, { ...f, output_language: "en-US" })],
  [
    "primary language claim",
    (f) => claimPrimaryGuideLanguage(db.pool, { ...f, output_language: "en-US" }),
  ],
  ["notebook deletion", (f) => deleteNotebook(createDatabase(db.pool), f.user_id, f.notebook_id)],
])("%s does not deadlock a concurrent chat write", async (_name, operation) => {
  const f = await fixture();
  const writer = await db.pool.connect();
  try {
    await writer.query("BEGIN");
    // The locking side retries a deadlock; the chat write does not, so let the writer detect it first.
    await writer.query("SET LOCAL deadlock_timeout = '100ms'");
    await writer.query("SELECT 1 FROM notebooks WHERE id=$1 FOR KEY SHARE", [f.notebook_id]);
    const outcome = Promise.allSettled([operation(f)]);
    await vi.waitFor(async () => {
      const waiting = await db.pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'",
      );
      expect(waiting.rowCount).toBe(1);
    });
    await writer.query("SELECT 1 FROM users WHERE id=$1 FOR KEY SHARE", [f.user_id]);
    await writer.query("COMMIT");
    expect(await outcome).toMatchObject([{ status: "fulfilled" }]);
  } finally {
    await writer.query("ROLLBACK");
    writer.release();
  }
});
