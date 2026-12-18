import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uuidv7 } from "@everlast-lm/contracts";
import {
  claimSourceOperation,
  commitSyncReplacement,
  createDatabase,
  getSourceGuide,
  requestSourceSync,
} from "@everlast-lm/db";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import type { StructuredModel } from "../src/cloud/tokens.ts";
import { ReadyWatcherService } from "../src/source-guides/ready-watcher.service.ts";
import { createTestApp, DeterministicStructuredModel } from "../src/testing/index.ts";

/**
 * [019-multimodal-analytics] T020 — Ported from v4.0-legacy `apps/api/test/source-guide-sync.test.ts` (FR-SI-02/05,
 * C-02, D16, DEV-08). Verifies `ReadyWatcherService` drains durable `source_publication_events` across restarts.
 */

let db: TestDatabase;
let owner: string;
const vec = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
const calls: Array<{ source_id: string; revision: number }> = [];
const deterministic = new DeterministicStructuredModel();
const model: StructuredModel = {
  generateSourceGuide({ source, output_language }) {
    calls.push({ source_id: source.source_id, revision: source.revision });
    return deterministic.generateSourceGuide({ source, output_language });
  },
  generateOverview: (input) => deterministic.generateOverview(input),
  generateFollowUps: (input) => deterministic.generateFollowUps(input),
  generateReportSuggestions: (input) => deterministic.generateReportSuggestions(input),
};

beforeAll(async () => {
  db = await createTestDatabase();
  owner = await createTestUser(db.pool);
});
afterAll(async () => {
  await db.drop();
});

async function syncedSource() {
  const nb = (
    await db.pool.query<{ id: string }>(
      "INSERT INTO notebooks (id, owner_id, title) VALUES ($1, $2, 'NB') RETURNING id",
      [randomUUID(), owner],
    )
  ).rows[0]!.id;
  const { sourceId } = await seedReadySource(db.pool, owner, nb, {
    pages: ["Release v1 in May."],
    embed: (t) => Promise.resolve(t.map(() => vec)),
    mediaType: "text/plain",
  });
  await db.pool.query(
    "UPDATE sources SET link_kind = 'web', external_url = 'https://intranet.corp/r', media_type = 'text/html' WHERE id = $1",
    [sourceId],
  );
  await db.pool.query("UPDATE source_publication_events SET status = 'Done' WHERE source_id = $1", [
    sourceId,
  ]);
  const { operation } = await requestSourceSync(db.pool, owner, nb, sourceId, {
    attemptId: randomUUID(),
    trigger: "manual",
  });
  const claim = (await claimSourceOperation(db.pool, operation.operation_id, {
    leaseSeconds: 60,
  })) as { fencingToken: number };
  const text = "Release v1 in June.";
  await commitSyncReplacement(db.pool, {
    operationId: operation.operation_id,
    fencingToken: claim.fencingToken,
    sourceId,
    expectedRevision: 1,
    byteSize: text.length,
    wordCount: 4,
    pageCount: 1,
    embeddingModel: "t",
    contentHash: "h2",
    pages: [{ page_number: 1, text }],
    chunks: [
      {
        chunk: {
          chunk_id: uuidv7(),
          source_id: sourceId,
          revision: 2,
          locator: { page_number: 1, start_offset: 0, end_offset: text.length },
          token_count: 4,
          text,
        },
        embedding: vec,
      },
    ],
  });
  await db.pool.query("UPDATE sources SET updated_at = now() - interval '2 hours' WHERE id = $1", [
    sourceId,
  ]);
  return { nb, sourceId };
}

describe("durable Guide regeneration after re-sync (FR-SI-02, D16)", () => {
  it("GUIDE-RT-01: a freshly started API drains durable publication events and generates rev 2 guide once", async () => {
    const { nb, sourceId } = await syncedSource();
    const app = await createTestApp({
      databaseUrl: db.url,
      overrides: {
        embedder: new HashingTestEmbedder({ NODE_ENV: "test" }),
        structuredModel: model,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    try {
      const watcher = app.app.get(ReadyWatcherService);
      await watcher.tick();
      await watcher.idle();
      await watcher.tick();
      await watcher.idle();
      const guide = await getSourceGuide(createDatabase(db.pool), nb, sourceId, 2, "en-US");
      expect(guide).toMatchObject({
        status: "GuideReady",
        revision: 2,
      });
      expect(calls.filter((c) => c.source_id === sourceId)).toEqual([
        { source_id: sourceId, revision: 2 },
      ]);
      const events = await db.pool.query(
        "SELECT revision, status FROM source_publication_events WHERE source_id = $1 AND revision = 2",
        [sourceId],
      );
      expect(events.rows).toEqual([{ revision: 2, status: "Done" }]);
    } finally {
      await app.close();
    }
  });

  it("GUIDE-RT-02: after another restart the existing Ready guide is reused, not regenerated", async () => {
    const { sourceId } = await syncedSource();
    const first = await createTestApp({
      databaseUrl: db.url,
      overrides: {
        embedder: new HashingTestEmbedder({ NODE_ENV: "test" }),
        structuredModel: model,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    try {
      const w1 = first.app.get(ReadyWatcherService);
      await w1.tick();
      await w1.idle();
    } finally {
      await first.close();
    }
    const second = await createTestApp({
      databaseUrl: db.url,
      overrides: {
        embedder: new HashingTestEmbedder({ NODE_ENV: "test" }),
        structuredModel: model,
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
      },
    });
    try {
      const w2 = second.app.get(ReadyWatcherService);
      await w2.tick();
      await w2.idle();
    } finally {
      await second.close();
    }
    expect(calls.filter((c) => c.source_id === sourceId)).toEqual([
      { source_id: sourceId, revision: 2 },
    ]);
  });
});
