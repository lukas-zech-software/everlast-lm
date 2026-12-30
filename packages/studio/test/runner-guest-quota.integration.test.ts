import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GUEST_CALL_TOO_LARGE_MESSAGE } from "@everlast-lm/contracts";
import { getGuestMaxOutputTokens, meterGuestCall } from "@everlast-lm/cloud";
import {
  createDatabase,
  createGuestQuotaGate,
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
 * [027-fair-guest-allowance] T012 — A Studio item uses one request when it is published, and none otherwise
 * (FR-GA-05, FR-GA-07, C-03; replaces the [022-guest-invitation-access] T024 test).
 */
describe("StudioJobRunner and the guest allowance (FR-GA-05, FR-GA-07, C-03)", () => {
  let db: TestDatabase;
  let pool: Pool;

  beforeAll(async () => {
    db = await createTestDatabase();
    pool = db.pool;
  });

  afterAll(async () => {
    await db.drop();
  });

  /** Every phase is one metered call of 200 tokens. */
  function meteredModel(
    options: { beforeCompose?: () => void | Promise<void>; request?: string } = {},
  ) {
    const base = new DeterministicMindmapModel();
    const caps: Array<number | undefined> = [];
    const metered = <T>(send: () => Promise<T>) =>
      meterGuestCall(
        {
          request: options.request ?? "mindmap",
          maxOutputTokens: 100,
          usage: () => ({ inputTokens: 120, outputTokens: 80 }),
        },
        () => {
          caps.push(getGuestMaxOutputTokens());
          return send();
        },
      );
    const model: MindmapModelClient = {
      id: "test-mindmap-model",
      extract: (req) => metered(() => base.extract(req)),
      async compose(req) {
        await options.beforeCompose?.();
        return metered(() => base.compose(req));
      },
    };
    return { model, caps };
  }

  async function guestStudio(limits: Parameters<typeof seedTestGuestInvitation>[1] = {}) {
    const { guestUserId } = await seedTestGuestInvitation(pool, limits);
    await pool.query(
      `UPDATE users SET guest_status = 'active', guest_activated_at = now(), guest_expires_at = now() + interval '24 hours' WHERE id = $1`,
      [guestUserId],
    );
    return studioOf(guestUserId);
  }

  async function studioOf(userId: string) {
    const { notebook } = await createNotebook(createDatabase(pool), userId, { title: "Studio" });
    const src = await seedReadySource(pool, userId, notebook.id, {
      title: "notes.txt",
      pages: ["Everlast LM supports mindmaps and reports with citations."],
      embed: (texts) => Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.01))),
    });
    const repo = new PostgresStudioArtifactRepository(pool);
    return {
      userId,
      repo,
      sourceId: src.sourceId,
      queue: () =>
        repo.createQueued({
          notebook_id: notebook.id,
          owner_id: userId,
          plugin_type: "mindmap",
          subtype: "default",
          title: "Concept Map",
          params_json: {},
          snapshot: [{ source_id: src.sourceId, revision: src.revision }],
          output_language: "en-US",
          request_id: randomUUID(),
        }),
    };
  }

  const runnerWith = (mindmapModel: MindmapModelClient) =>
    createDurableStudioRunner(pool, {
      mindmapModel,
      guestQuota: createGuestQuotaGate(pool, { process: "worker" }),
    });

  async function ledger(userId: string) {
    const { rows } = await pool.query<{
      requests: number;
      held: number;
      tokens: number;
      reserved: number;
    }>(
      `SELECT requests_used AS requests, active_reservations AS held, tokens_used::int AS tokens,
              tokens_reserved::int AS reserved
       FROM guest_quota_ledgers WHERE guest_user_id = $1`,
      [userId],
    );
    return rows[0];
  }

  it("counts one request for an item with several calls and rejects the next one at the limit", async () => {
    const guest = await guestStudio({ maxAiRequests: 1 });
    const { model, caps } = meteredModel();
    const runner = runnerWith(model);
    expect((await runner.run((await guest.queue()).id)).status).toBe("Completed");
    expect(caps).toEqual([2_048, 2_048]);
    expect(await ledger(guest.userId)).toEqual({ requests: 1, held: 0, tokens: 400, reserved: 0 });

    const second = await runner.run((await guest.queue()).id);
    expect(second).toMatchObject({ status: "Failed", failure: { code: "GuestQuotaExceeded" } });
    expect(caps).toHaveLength(2);
  });

  it("counts tokens but no request for a failed, a cancelled and an unpublished item", async () => {
    const guest = await guestStudio();
    const failing = meteredModel({
      beforeCompose: () => {
        throw new Error("compose failed");
      },
    });
    expect((await runnerWith(failing.model).run((await guest.queue()).id)).status).toBe("Failed");
    expect(await ledger(guest.userId)).toEqual({ requests: 0, held: 0, tokens: 200, reserved: 0 });

    const cancelled = await guest.queue();
    const cancelling = meteredModel({
      beforeCompose: async () => {
        await guest.repo.cancel(cancelled.id);
      },
    });
    expect((await runnerWith(cancelling.model).run(cancelled.id)).status).toBe("Cancelled");
    expect(await ledger(guest.userId)).toMatchObject({ requests: 0, held: 0, reserved: 0 });

    // The source disappears while the item is written, so nothing may be published (C-02).
    const removing = meteredModel({
      beforeCompose: async () => {
        await pool.query("DELETE FROM sources WHERE id = $1", [guest.sourceId]);
      },
    });
    expect(await runnerWith(removing.model).run((await guest.queue()).id)).toMatchObject({
      status: "Failed",
      failure: { code: expect.stringMatching(/^(SourceChanged|Unauthorized)$/) as unknown },
    });
    expect(removing.caps).toHaveLength(2);
    expect(await ledger(guest.userId)).toMatchObject({ requests: 0, held: 0, reserved: 0 });
  });

  it("says that the item is too large when a call inside it does not fit any more", async () => {
    const guest = await guestStudio({ maxTotalTokens: 1_000 });
    const { model, caps } = meteredModel({ request: "x".repeat(750) });
    const item = await runnerWith(model).run((await guest.queue()).id);
    expect(item).toMatchObject({
      status: "Failed",
      failure: { code: "GuestQuotaExceeded", message: GUEST_CALL_TOO_LARGE_MESSAGE },
    });
    expect(caps).toHaveLength(1);
    expect(await ledger(guest.userId)).toEqual({ requests: 0, held: 0, tokens: 200, reserved: 0 });
  });

  it("does not limit or count an owner account", async () => {
    const ownerId = randomUUID();
    await pool.query("INSERT INTO users (id, issuer, subject) VALUES ($1, 'iss', 'studio-owner')", [
      ownerId,
    ]);
    const owner = await studioOf(ownerId);
    const { model, caps } = meteredModel();
    expect((await runnerWith(model).run((await owner.queue()).id)).status).toBe("Completed");
    expect(caps).toEqual([undefined, undefined]);
    expect(await ledger(ownerId)).toBeUndefined();
  });
});
