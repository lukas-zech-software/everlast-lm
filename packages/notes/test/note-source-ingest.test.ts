import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { UnifiedDocumentChunkSchema } from "@everlast-lm/contracts";
import {
  countOccupiedSources,
  createNotebook,
  getSourceById,
  reserveSources,
  createDatabase,
} from "@everlast-lm/db";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";
import { HashingTestEmbedder, LocalObjectStorage, type Embedder } from "@everlast-lm/cloud";
import { ingestNoteSource } from "../src/note-source-ingest.ts";

interface Harness {
  db: TestDatabase;
  storage: LocalObjectStorage;
  embedder: HashingTestEmbedder;
  ownerId: string;
  notebookId: string;
  close: () => Promise<void>;
}
async function createHarness(): Promise<Harness> {
  const db = await createTestDatabase();
  const dir = await mkdtemp(join(tmpdir(), "everlast-notes-ingest-"));
  const ownerId = await createTestUser(db.pool);
  const notebookId = (await createNotebook(createDatabase(db.pool), ownerId, {})).notebook.id;
  return {
    db,
    storage: new LocalObjectStorage({ root: dir, publicBaseUrl: "http://localhost" }),
    embedder: new HashingTestEmbedder({ NODE_ENV: "test" }),
    ownerId,
    notebookId,
    close: async () => {
      await db.drop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/**
 * [007-notes-pinboard-lifecycle] T017 rewritten for the owner decision 2026-10-20 — a note-source runs the v1
 * Markdown ingestion at once (FR-SI-01, FR-NM-03, C-01, FR-WM-07). Real PostgreSQL and local storage.
 */

interface ChunkRow {
  chunk_id: string;
  source_id: string;
  revision: number;
  locator: unknown;
  token_count: number;
  text: string;
}

let h: Harness | undefined;
function getHarness(): Harness {
  if (!h) {
    throw new Error("Harness not initialized");
  }
  return h;
}
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h?.close();
});

async function reserve(markdown: string) {
  const harness = getHarness();
  const [admitted] = await reserveSources(harness.db.pool, harness.ownerId, harness.notebookId, [
    {
      attempt_id: randomUUID(),
      title: "Combined notes",
      media_type: "note_markdown",
      declared_bytes: Buffer.byteLength(markdown),
    },
  ]);
  expect(admitted?.admitted).toBe(true);
  if (!admitted?.source) {
    throw new Error("Expected admitted source");
  }
  return admitted.source;
}

describe("FR-SI-01, C-01, FR-NM-03: note-source ingestion over the v1 pipeline", () => {
  it("publishes Ready C-01 chunks with Markdown sections and embeddings", async () => {
    const harness = getHarness();
    const markdown =
      "# Raw data\n\nProject codename is TITAN-77.\n\n# Second note\n\nAnother finding.";
    const source = await reserve(markdown);
    const outcome = await ingestNoteSource(
      { pool: harness.db.pool, storage: harness.storage, embedder: harness.embedder },
      { source, markdown },
    );
    expect(outcome.status).toBe("ready");
    const ready = await getSourceById(harness.db.pool, source.id);
    expect(ready).toMatchObject({
      status: "Ready",
      media_type: "note_markdown",
      active_revision: 1,
      word_count: 12,
    });
    const rows = (
      await harness.db.pool.query<ChunkRow>(
        "SELECT chunk_id, source_id, revision, locator, token_count, text FROM chunks WHERE source_id = $1 ORDER BY sequence",
        [source.id],
      )
    ).rows;
    expect(rows.map((r) => r.text)).toEqual([
      "# Raw data\n\nProject codename is TITAN-77.",
      "# Second note\n\nAnother finding.",
    ]);
    for (const r of rows) {
      expect(UnifiedDocumentChunkSchema.safeParse(r).success).toBe(true);
    }
  });

  it("marks the source Failed and releases its slot when ingestion fails, without retrying later", async () => {
    const harness = getHarness();
    const failing: Embedder = {
      model: harness.embedder.model,
      embed: () => Promise.reject(new Error("upstream detail")),
    };
    const before = await countOccupiedSources(harness.db.pool, harness.notebookId);
    const markdown = "# Note\n\nBody";
    const source = await reserve(markdown);
    expect(await countOccupiedSources(harness.db.pool, harness.notebookId)).toBe(before + 1);
    const outcome = await ingestNoteSource(
      { pool: harness.db.pool, storage: harness.storage, embedder: failing },
      { source, markdown },
    );
    expect(outcome.status).toBe("failed");
    expect((await getSourceById(harness.db.pool, source.id))?.status).toBe("Failed");
    expect(await countOccupiedSources(harness.db.pool, harness.notebookId)).toBe(before);
    expect(
      await harness.storage.listVersions(`notebooks/${harness.notebookId}/sources/${source.id}/`),
    ).toHaveLength(0);
  });
});
