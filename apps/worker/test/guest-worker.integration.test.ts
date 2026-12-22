import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GcsGuestGateStorage, LocalObjectStorage, reportTokenUsage } from "@everlast-lm/cloud";
import {
  acceptReceivedSource,
  createDatabase,
  createNotebook,
  reserveSources,
  type Pool,
} from "@everlast-lm/db";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createWorkerHandler } from "../src/server.ts";

/**
 * [022-guest-invitation-access] T024 — Worker guest source byte/word limits, embedding quota
 * enforcement, and GCS activity watermark updates on job completion (FR-GA-04, FR-GA-05, SC-005).
 */
describe("Worker guest quotas & activity watermark (FR-GA-04, FR-GA-05)", () => {
  let db: TestDatabase;
  let pool: Pool;
  let storageRoot: string;
  let storage: LocalObjectStorage;
  let gate: GcsGuestGateStorage;

  beforeAll(async () => {
    db = await createTestDatabase();
    pool = db.pool;
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-worker-guest-"));
    storage = new LocalObjectStorage({ root: storageRoot, publicBaseUrl: "http://127.0.0.1:8080" });
    gate = new GcsGuestGateStorage(storage, { activityThrottleMs: 0 });
  });

  afterAll(async () => {
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  async function enqueueTextSource(userId: string, notebookId: string, text: string) {
    const attemptId = randomUUID();
    const [reserved] = await reserveSources(pool, userId, notebookId, [
      {
        attempt_id: attemptId,
        title: "doc.txt",
        media_type: "text/plain",
        declared_bytes: Buffer.byteLength(text, "utf8"),
      },
    ]);
    const source = reserved!.source!;
    const objectName = `notebooks/${notebookId}/sources/${source.id}/raw`;
    const written = await storage.write(objectName, Buffer.from(text, "utf8"), "text/plain");
    await acceptReceivedSource(pool, {
      sourceId: source.id,
      attemptId,
      actualBytes: written.size,
      objectName,
      objectGeneration: written.generation,
    });
    return source.id;
  }

  it("enforces guest word/byte caps, deducts embedding quota, rejects exhausted guest ingestion, and touches GCS activity", async () => {
    const seeded = await seedTestGuestInvitation(pool, {
      maxAiRequests: 1,
      maxTotalTokens: 10_000,
      maxSourceBytes: 10_000,
      maxSourceWords: 120,
    });
    await pool.query(
      `UPDATE users SET guest_status = 'active', guest_activated_at = now(), guest_expires_at = now() + interval '24 hours' WHERE id = $1`,
      [seeded.guestUserId],
    );
    const database = createDatabase(pool);
    const { notebook } = await createNotebook(database, seeded.guestUserId, { title: "Guest NB" });

    let embedCalls = 0;
    const worker = createWorkerHandler(
      {
        pool,
        storage,
        embedder: {
          model: "test-embedder",
          embed(texts) {
            embedCalls += 1;
            reportTokenUsage({ inputTokens: 75 });
            return Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.01)));
          },
        },
        ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
      },
      { GUEST_ACCESS_ENABLED: "true" },
    );

    // 1. Source exceeding guest maxSourceWords (120) fails with SourceOversizedWords and 0 embed calls.
    const tooManyWordsId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      Array.from({ length: 130 }, (_, i) => `word${i}`).join(" "),
    );
    await worker.drain();
    const s1 = await pool.query<{ status: string; failure_code: string | null }>(
      "SELECT status, failure_code FROM sources WHERE id = $1",
      [tooManyWordsId],
    );
    expect(s1.rows[0]?.status).toBe("Failed");
    expect(s1.rows[0]?.failure_code).toBe("SourceOversizedWords");
    expect(embedCalls).toBe(0);

    // 2. Valid small source succeeds, consumes 1 AI request + 75 tokens, and updates GCS activity watermark!
    const validId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      "Everlast LM demo grounded source paragraph.",
    );
    await worker.drain();
    const s2 = await pool.query<{ status: string }>("SELECT status FROM sources WHERE id = $1", [
      validId,
    ]);
    expect(s2.rows[0]?.status).toBe("Ready");
    expect(embedCalls).toBe(1);

    const ledger = await pool.query<{ requests_used: number; tokens_used: string }>(
      "SELECT requests_used, tokens_used FROM guest_quota_ledgers WHERE guest_user_id = $1",
      [seeded.guestUserId],
    );
    expect(ledger.rows[0]?.requests_used).toBe(1);
    expect(Number(ledger.rows[0]?.tokens_used)).toBe(75);
    expect(await gate.readLastActivity()).not.toBeNull();

    // 3. Second source hits maxAiRequests=1 -> fails cleanly with GuestQuotaExceeded & 0 additional embed calls.
    const exhaustedId = await enqueueTextSource(
      seeded.guestUserId,
      notebook.id,
      "Second source after AI quota exhaustion.",
    );
    await worker.drain();
    const s3 = await pool.query<{ status: string; failure_code: string | null }>(
      "SELECT status, failure_code FROM sources WHERE id = $1",
      [exhaustedId],
    );
    expect(s3.rows[0]?.status).toBe("Failed");
    expect(s3.rows[0]?.failure_code).toBe("GuestQuotaExceeded");
    expect(embedCalls).toBe(1);
  });
});
