import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGuestMaxOutputTokens, reportTokenUsage } from "@everlast-lm/cloud";
import { AppError, type GuestQuotaGate } from "@everlast-lm/contracts";
import {
  createDatabase,
  createNotebook,
  PostgresStudioArtifactRepository,
  type Pool,
} from "@everlast-lm/db";
import {
  createTestDatabase,
  seedReadySource,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createDurableStudioRunner } from "../src/durable-runner.ts";
import { DeterministicMindmapModel } from "../src/testing.ts";
import type { MindmapModelClient } from "../src/index.ts";

/**
 * [022-guest-invitation-access] T024 — Durable Studio runner guest quota & maxOutputTokens enforcement
 * (FR-GA-05, C-03, SC-005).
 */
describe("StudioJobRunner per-guest quota & maxOutputTokens (FR-GA-05, C-03)", () => {
  let db: TestDatabase;
  let pool: Pool;

  beforeAll(async () => {
    db = await createTestDatabase();
    pool = db.pool;
  });

  afterAll(async () => {
    await db.drop();
  });

  it("reserves/settles guest AI quota, forwards maxOutputTokens, and fails cleanly with GuestQuotaExceeded when exhausted", async () => {
    const seeded = await seedTestGuestInvitation(pool, {
      maxAiRequests: 1,
      maxOutputTokensPerCall: 2_048,
    });
    // Mark guest active so verifyScopeSnapshot succeeds.
    await pool.query(
      `UPDATE users SET guest_status = 'active', guest_activated_at = now(), guest_expires_at = now() + interval '24 hours' WHERE id = $1`,
      [seeded.guestUserId],
    );
    const database = createDatabase(pool);
    const { notebook } = await createNotebook(database, seeded.guestUserId, {
      title: "Guest Studio",
    });
    const src = await seedReadySource(pool, seeded.guestUserId, notebook.id, {
      title: "notes.txt",
      pages: ["Everlast LM supports mindmaps and reports with citations."],
      embed: (texts) => Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.01))),
    });

    const baseMindmap = new DeterministicMindmapModel();
    const observedCaps: Array<number | undefined> = [];
    let modelCalls = 0;
    const mindmapModel: MindmapModelClient = {
      id: "test-mindmap-model",
      async extract(req) {
        modelCalls += 1;
        observedCaps.push(getGuestMaxOutputTokens());
        reportTokenUsage({ inputTokens: 120, outputTokens: 80 });
        return baseMindmap.extract(req);
      },
      async compose(req) {
        observedCaps.push(getGuestMaxOutputTokens());
        reportTokenUsage({ inputTokens: 60, outputTokens: 40 });
        return baseMindmap.compose(req);
      },
    };

    let used = 0;
    const settled: Array<{ inputTokens: number; outputTokens: number }> = [];
    const guestQuota: GuestQuotaGate = {
      getLimitsForUser: () => Promise.resolve(null),
      reserveAiCall({ userId }) {
        if (userId !== seeded.guestUserId) return Promise.resolve(null);
        if (used >= 1) {
          return Promise.reject(
            new AppError("GuestQuotaExceeded", 429, "Demo AI usage limit reached."),
          );
        }
        used += 1;
        return Promise.resolve({ reservationId: randomUUID(), maxOutputTokens: 2_048 });
      },
      settleAiCall(input) {
        settled.push({ inputTokens: input.inputTokens, outputTokens: input.outputTokens });
        return Promise.resolve();
      },
      releaseAiCall() {
        used = Math.max(0, used - 1);
        return Promise.resolve();
      },
    };

    const runner = createDurableStudioRunner(pool, { mindmapModel, guestQuota });
    const repo = new PostgresStudioArtifactRepository(pool);
    const snapshot = [{ source_id: src.sourceId, revision: src.revision }];

    const a1 = await repo.createQueued({
      notebook_id: notebook.id,
      owner_id: seeded.guestUserId,
      plugin_type: "mindmap",
      subtype: "default",
      title: "Concept Map 1",
      params_json: {},
      snapshot,
      output_language: "en-US",
      request_id: randomUUID(),
    });
    const done1 = await runner.run(a1.id);
    expect(done1.status).toBe("Completed");
    expect(observedCaps).toEqual([2_048, 2_048]);
    expect(settled).toEqual([{ inputTokens: 180, outputTokens: 120 }]);

    // 2nd Studio job fails cleanly with GuestQuotaExceeded and 0 model calls.
    const callsBefore = modelCalls;
    const a2 = await repo.createQueued({
      notebook_id: notebook.id,
      owner_id: seeded.guestUserId,
      plugin_type: "mindmap",
      subtype: "default",
      title: "Concept Map 2",
      params_json: {},
      snapshot,
      output_language: "en-US",
      request_id: randomUUID(),
    });
    const done2 = await runner.run(a2.id);
    expect(done2.status).toBe("Failed");
    expect(done2.failure?.code).toBe("GuestQuotaExceeded");
    expect(modelCalls).toBe(callsBefore);
  });
});
