import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import {
  createDatabase,
  createNotebook,
  deletePendingSourceGuide,
  deleteSourceGuides,
  getSourceGuide,
  saveSourceGuide,
  sweepOrphanedSourceGuides,
  toSourceGuideDto,
  type Database,
  type SaveSourceGuideInput,
} from "@everlast-lm/db";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "@everlast-lm/db/testing";

/**
 * [018-curation-text-studio] T041 — Source Guide repository over the recreated `source_guides` (PK
 * `(source_id, revision, output_language)`) with an explicit `Kysely<DB>` (FR-SI-02, FR-UI-02, FR-PL-03, D16).
 * Ported from the guide case of v4.0-legacy `packages/db/test/package-v2-2.pg.integration.test.ts`.
 */
let testDb: TestDatabase;
let db: Database;
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = createDatabase(testDb.pool);
});
afterAll(() => testDb.drop());

async function readySource() {
  const owner = await createTestUser(testDb.pool);
  const notebook = (await createNotebook(db, owner, {})).notebook.id;
  const seeded = await seedReadySource(testDb.pool, owner, notebook, {
    pages: ["Port 8080 requires mTLS client certificates."],
    embed: (t) => embedder.embed(t),
  });
  return { owner, notebook, sourceId: seeded.sourceId, chunkId: seeded.chunkIds[0]! };
}

const ready = (
  notebook: string,
  sourceId: string,
  chunkId: string,
  language: string,
): SaveSourceGuideInput => ({
  notebook_id: notebook,
  source_id: sourceId,
  revision: 1,
  output_language: language,
  status: "GuideReady",
  summary_md: "Port 8080 requires mTLS.",
  key_topics: ["mTLS"],
  supporting_chunk_ids: [chunkId],
  source_word_count: 6,
  ready_at: "2026-12-11T10:00:00.000Z",
  generated_at: "2026-12-11T10:00:05.000Z",
});

describe("[018] T041 Source Guide repository (FR-SI-02, FR-UI-02)", () => {
  it("keys guides by (source, revision, language) and prefers a Ready guide for any-language reads", async () => {
    const { notebook, sourceId, chunkId } = await readySource();
    await saveSourceGuide(db, {
      notebook_id: notebook,
      source_id: sourceId,
      revision: 1,
      output_language: "de-DE",
      status: "GuidePending",
    });
    await saveSourceGuide(db, ready(notebook, sourceId, chunkId, "en-US"));

    expect(await getSourceGuide(db, notebook, sourceId, 1, "en-US")).toMatchObject({
      status: "GuideReady",
      key_topics: ["mTLS"],
      supporting_chunk_ids: [chunkId],
      ready_at: "2026-12-11T10:00:00.000Z",
    });
    expect(await getSourceGuide(db, notebook, sourceId, 1, "de-DE")).toMatchObject({
      status: "GuidePending",
      summary_md: null,
    });
    expect(await getSourceGuide(db, notebook, sourceId, 1, "fr-FR")).toBeNull();
    expect(await getSourceGuide(db, notebook, sourceId, 2, "en-US")).toBeNull();
    expect(await getSourceGuide(db, notebook, sourceId, 1)).toMatchObject({ status: "GuideReady" });
    expect(await getSourceGuide(db, randomUUID(), sourceId, 1, "en-US")).toBeNull();
  });

  it("upserts per identity, deletes per source and maps to the API DTO", async () => {
    const { notebook, sourceId, chunkId } = await readySource();
    await saveSourceGuide(db, ready(notebook, sourceId, chunkId, "en-US"));
    await saveSourceGuide(db, {
      ...ready(notebook, sourceId, chunkId, "en-US"),
      summary_md: "Updated.",
    });
    const stored = (await getSourceGuide(db, notebook, sourceId, 1, "en-US"))!;
    expect(stored.summary_md).toBe("Updated.");
    expect(toSourceGuideDto(stored)).toEqual({
      status: "GuideReady",
      language: "en-US",
      revision: 1,
      summary_md: "Updated.",
      key_topics: ["mTLS"],
      supporting_chunk_ids: [chunkId],
      source_word_count: 6,
    });
    await deleteSourceGuides(db, notebook, sourceId);
    expect(await getSourceGuide(db, notebook, sourceId, 1)).toBeNull();
  });

  it("stores a failure as a sanitized code only and maps it to GuideFailed (NFR-SEC-01)", async () => {
    const { notebook, sourceId } = await readySource();
    await saveSourceGuide(db, {
      notebook_id: notebook,
      source_id: sourceId,
      revision: 1,
      output_language: "en-US",
      status: "GuideFailed",
      failure_code: "GuideGenerationFailed",
    });
    const failed = (await getSourceGuide(db, notebook, sourceId, 1, "en-US"))!;
    expect(failed).toMatchObject({ status: "GuideFailed", failure_code: "GuideGenerationFailed" });
    expect(toSourceGuideDto(failed)).toEqual({
      status: "GuideFailed",
      language: "en-US",
      revision: 1,
    });
  });

  it("never stores a guide for a deleted source or a non-current revision", async () => {
    const { notebook, sourceId, chunkId } = await readySource();
    await saveSourceGuide(db, { ...ready(notebook, sourceId, chunkId, "en-US"), revision: 2 });
    expect(await getSourceGuide(db, notebook, sourceId, 2, "en-US")).toBeNull();
    await testDb.pool.query("DELETE FROM sources WHERE id = $1", [sourceId]);
    await saveSourceGuide(db, ready(notebook, sourceId, chunkId, "en-US"));
    expect(await getSourceGuide(db, notebook, sourceId, 1, "en-US")).toBeNull();
  });

  it("D16 restart sweep drops orphaned GuidePending rows only", async () => {
    const { notebook, sourceId, chunkId } = await readySource();
    await saveSourceGuide(db, ready(notebook, sourceId, chunkId, "en-US"));
    await saveSourceGuide(db, {
      notebook_id: notebook,
      source_id: sourceId,
      revision: 1,
      output_language: "de-DE",
      status: "GuidePending",
    });
    await testDb.pool.query(
      "UPDATE source_guides SET updated_at = now() - interval '1 second' WHERE source_id = $1",
      [sourceId],
    );
    expect(await sweepOrphanedSourceGuides(db)).toBeGreaterThanOrEqual(1);
    expect(await getSourceGuide(db, notebook, sourceId, 1, "de-DE")).toBeNull();
    expect(await getSourceGuide(db, notebook, sourceId, 1, "en-US")).not.toBeNull();
  });

  it("[027-fair-guest-allowance] drops exactly one pending guide and never a finished one (FR-GA-05)", async () => {
    const { notebook, sourceId, chunkId } = await readySource();
    const identity = { notebook_id: notebook, source_id: sourceId, revision: 1 };
    await saveSourceGuide(db, ready(notebook, sourceId, chunkId, "en-US"));
    for (const output_language of ["de-DE", "fr-FR"]) {
      await saveSourceGuide(db, { ...identity, output_language, status: "GuidePending" });
    }
    await deletePendingSourceGuide(db, { ...identity, output_language: "de-DE" });
    await deletePendingSourceGuide(db, { ...identity, output_language: "en-US" });
    expect(await getSourceGuide(db, notebook, sourceId, 1, "de-DE")).toBeNull();
    expect(await getSourceGuide(db, notebook, sourceId, 1, "fr-FR")).not.toBeNull();
    expect(await getSourceGuide(db, notebook, sourceId, 1, "en-US")).not.toBeNull();
  });
});
