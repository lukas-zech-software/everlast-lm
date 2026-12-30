import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import {
  createTestDatabase,
  createTestUser,
  explainScopedRetrieval,
  seedReadySource,
  type PlanNode,
  type TestDatabase,
} from "../src/testing.ts";
import { createNotebook } from "../src/workspace/notebook-repository.ts";
import { createDatabase } from "../src/kysely.ts";
import { captureScopeSnapshot } from "../src/scope-guard.ts";

/**
 * [025-exact-vector-search] FR-001..FR-003 (D1, D35, C-02, NFR-EVAL-04): vector search is exact. It ranks every chunk in
 * scope, and no approximate index exists that could suggest otherwise. The plans come from the statement that
 * `retrieveScopedChunks` really sends, on 20,000 chunks.
 */

const CHUNKS_PER_SOURCE = 500;
const LARGE_SOURCES = 30;
const OTHER_SOURCES = 10;

let db: TestDatabase;
let owner: string;
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await createTestUser(db.pool);
});
afterAll(async () => {
  await db.drop();
});

/** Ready sources whose chunks are copied in SQL with random embeddings, because 20,000 real ones would be slow. */
async function notebookWith(sources: number) {
  const { notebook } = await createNotebook(createDatabase(db.pool), owner, {});
  const ids: string[] = [];
  for (let i = 0; i < sources; i++) {
    const seeded = await seedReadySource(db.pool, owner, notebook.id, {
      pages: ["Reactor coolant pressure"],
      embed: (texts) => embedder.embed(texts),
    });
    ids.push(seeded.sourceId);
  }
  await db.pool.query(
    `INSERT INTO chunks (chunk_id, notebook_id, source_id, revision, sequence, text, token_count, locator, embedding, anchor_page)
     SELECT overlay(gen_random_uuid()::text placing '7' from 15 for 1)::uuid, $1, s, 1, g, 'Pump note ' || g, 3,
            '{"page_number":1,"start_offset":0,"end_offset":10}'::jsonb,
            (SELECT array_agg(random() - 0.5) FROM generate_series(1, 768) WHERE g > 0 AND s IS NOT NULL)::real[]::vector, 1
     FROM unnest($2::uuid[]) s, generate_series(1, $3::int) g`,
    [notebook.id, ids, CHUNKS_PER_SOURCE - 1],
  );
  return { notebookId: notebook.id, ids };
}

const nodes = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodes)];

async function vectorRanking(notebookId: string, sourceIds: string[]) {
  const snapshot = await captureScopeSnapshot(db.pool, owner, notebookId, sourceIds);
  const [queryEmbedding] = await embedder.embed(["coolant pressure"]);
  const { plan, settings, chunks } = await explainScopedRetrieval(db.pool, snapshot, {
    queryText: "coolant pressure",
    queryEmbedding: queryEmbedding!,
  });
  const sort = nodes(plan).find(
    (node) =>
      node["Node Type"].includes("Sort") && node["Sort Key"]?.some((key) => key.includes("<=>")),
  );
  return { all: nodes(plan), sort, settings, chunks };
}

describe("[025-exact-vector-search] exact vector search (D35)", () => {
  it("PLAN-01: the schema has no approximate vector index", async () => {
    const indexes = await db.pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE tablename = 'chunks' AND indexdef ~* 'hnsw|ivfflat'",
    );
    expect(indexes.rows).toEqual([]);
  });

  it("PLAN-02: the search changes no settings of an approximate index", async () => {
    const { notebook } = await createNotebook(createDatabase(db.pool), owner, {});
    const source = await seedReadySource(db.pool, owner, notebook.id, {
      pages: ["Reactor coolant pressure"],
      embed: (texts) => embedder.embed(texts),
    });
    const { settings } = await vectorRanking(notebook.id, [source.sourceId]);
    expect(settings).toEqual([]);
  });

  it("PLAN-03: it ranks every chunk in scope, and finds a small scope by index", async () => {
    const large = await notebookWith(LARGE_SOURCES);
    await notebookWith(OTHER_SOURCES);
    await db.pool.query("ANALYZE chunks");

    const whole = await vectorRanking(large.notebookId, large.ids);
    expect(whole.sort?.Plans?.[0]?.["Actual Rows"]).toBe(LARGE_SOURCES * CHUNKS_PER_SOURCE);
    expect(whole.chunks).toHaveLength(12);

    const single = await vectorRanking(large.notebookId, large.ids.slice(0, 1));
    expect(single.sort?.Plans?.[0]?.["Actual Rows"]).toBe(CHUNKS_PER_SOURCE);
    expect(single.all.map((node) => node["Index Name"])).toContain("chunks_sequence_unique");
  }, 180_000);
});
