import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, createNotebook, PostgresStudioArtifactRepository } from "@everlast-lm/db";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createDurableStudioRunner } from "../src/durable-runner.ts";

/**
 * [018-curation-text-studio] T009 — the durable runner works on an explicit pool without the v2 ambient store
 * selection: the owner comes from the artifact row and the notebook modification time is written through the pool
 * (C-03, D16, FR-PL-03, FR-WM-03).
 */
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.drop());

describe("[018-curation-text-studio] T009 durable Studio runner on an explicit pool", () => {
  it("completes a queued mindmap and touches notebooks.updated_at without runWithV2Persistence", async () => {
    const owner = await createTestUser(db.pool);
    const nb = (await createNotebook(createDatabase(db.pool), owner, { title: "Durable" })).notebook
      .id;
    const src = await seedReadySource(db.pool, owner, nb, {
      title: "Consensus.txt",
      mediaType: "text/plain",
      pages: ["Raft uses leader leases. Paxos uses ballots. Both reach consensus among replicas."],
      embed: (texts) => Promise.resolve(texts.map(() => new Array<number>(768).fill(0.01))),
    });
    const before = await db.pool.query<{ updated_at: Date }>(
      "SELECT updated_at FROM notebooks WHERE id = $1",
      [nb],
    );
    const repo = new PostgresStudioArtifactRepository(db.pool);
    const row = await repo.createQueued({
      notebook_id: nb,
      owner_id: owner,
      plugin_type: "mindmap",
      subtype: "default",
      title: "Map",
      params_json: {},
      snapshot: [{ source_id: src.sourceId, revision: 1 }],
    });

    const result = await createDurableStudioRunner(db.pool).run(row.id);

    expect(result.status).toBe("Completed");
    const after = await db.pool.query<{ updated_at: Date }>(
      "SELECT updated_at FROM notebooks WHERE id = $1",
      [nb],
    );
    expect(after.rows[0]!.updated_at.getTime()).toBeGreaterThan(
      before.rows[0]!.updated_at.getTime(),
    );
  });
});
