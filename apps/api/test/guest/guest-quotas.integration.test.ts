import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LocalObjectStorage, reportTokenUsage } from "@everlast-lm/cloud";
import {
  createTestDatabase,
  seedReadySource,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createTestApp, type GroundedModel, type TestApp } from "../../src/testing/index.ts";

/**
 * [022-guest-invitation-access] T023 — US3: Strict per-guest LLM & workspace quotas
 * (FR-GA-05, FR-WM-07, SC-005).
 */
describe("US3: Strict per-guest LLM & workspace quotas (FR-GA-05, SC-005)", () => {
  let db: TestDatabase;
  let storageRoot: string;
  let app: TestApp;
  let modelCalls = 0;
  let embedCalls = 0;
  const observedMaxOutputTokens: Array<number | undefined> = [];

  const embedder = {
    model: "test-embedder",
    embed: (texts: string[]) => {
      embedCalls += 1;
      return Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.02)));
    },
  };

  const model: GroundedModel = {
    id: "test-grounded-model",
    generate(input) {
      modelCalls += 1;
      observedMaxOutputTokens.push(input.maxOutputTokens);
      reportTokenUsage({ inputTokens: 150, outputTokens: 100 });
      const firstChunk = input.chunks[0]?.chunk_id;
      return Promise.resolve({
        status: "answered",
        sentences: [
          {
            text: "Grounded demo answer.",
            citations: firstChunk ? [firstChunk] : [],
            kind: "claim",
          },
        ],
      });
    },
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    storageRoot = mkdtempSync(join(tmpdir(), "everlast-us3-"));
    const storage = new LocalObjectStorage({
      root: storageRoot,
      publicBaseUrl: "http://127.0.0.1:8080",
    });
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: "test-guest-secret-key-us3",
      },
      overrides: { storage, embedder, groundedModel: model },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  async function onboardGuest(overrides: Parameters<typeof seedTestGuestInvitation>[1] = {}) {
    const seeded = await seedTestGuestInvitation(db.pool, overrides);
    const redeemRes = await fetch(`${app.baseUrl}/guest/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: seeded.code }),
    });
    const { session_token: token } = (await redeemRes.json()) as { session_token: string };
    await fetch(`${app.baseUrl}/guest/disclaimer/accept`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ acknowledged: true, disclaimer_version: "v1" }),
    });
    return { ...seeded, token };
  }

  it("enforces guest notebook/source limits, prompt cap, maxOutputTokens, AI request cap, and preserves read-only access", async () => {
    const guest = await onboardGuest({
      maxAiRequests: 1,
      maxTotalTokens: 10_000,
      maxOutputTokensPerCall: 2_048,
      maxPromptChars: 2_000,
      maxNotebooks: 2,
      maxSourcesPerNotebook: 2,
      maxSourceBytes: 1_024,
    });
    const auth = { authorization: `Bearer ${guest.token}`, "content-type": "application/json" };

    // Create 2 notebooks -> 3rd rejected with 409 NotebookQuotaExceeded.
    const nb1Res = await fetch(`${app.baseUrl}/api/notebooks`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: "NB 1" }),
    });
    expect(nb1Res.status).toBe(201);
    const nb1Id = ((await nb1Res.json()) as { notebook: { id: string } }).notebook.id;
    expect(
      (
        await fetch(`${app.baseUrl}/api/notebooks`, {
          method: "POST",
          headers: auth,
          body: JSON.stringify({ title: "NB 2" }),
        })
      ).status,
    ).toBe(201);
    const nb3Res = await fetch(`${app.baseUrl}/api/notebooks`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ title: "NB 3" }),
    });
    expect(nb3Res.status).toBe(409);

    // Oversized copied-text upload (> guest maxSourceBytes 1024) rejected with 413 SourceOversized.
    const bigTextRes = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/sources/text`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ attempt_id: randomUUID(), text: "a".repeat(2_000) }),
    });
    expect(bigTextRes.status).toBe(413);

    // Seed 1 Ready source so we can test chat quotas.
    const seededSource = await seedReadySource(db.pool, guest.guestUserId, nb1Id, {
      title: "demo.txt",
      pages: ["Everlast LM demo grounded source text."],
      embed: embedder.embed,
    });

    // Over-limit prompt (> 2,000 trimmed Unicode code points) rejected with 422 GuestPromptTooLong & 0 model calls.
    const callsBefore = modelCalls;
    const longPromptRes = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/chat/turns`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        request_id: randomUUID(),
        message: "x".repeat(2_001),
        active_source_ids: [seededSource.sourceId],
      }),
    });
    expect(longPromptRes.status).toBe(422);
    expect(((await longPromptRes.json()) as { error: { code: string } }).error.code).toBe(
      "GuestPromptTooLong",
    );
    expect(modelCalls).toBe(callsBefore);

    // 1st valid chat turn succeeds and passes maxOutputTokens=2048.
    const turn1 = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/chat/turns`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        request_id: randomUUID(),
        message: "What is in the demo source?",
        active_source_ids: [seededSource.sourceId],
      }),
    });
    expect(turn1.status).toBe(200);
    await turn1.text();
    expect(modelCalls).toBe(callsBefore + 1);
    expect(observedMaxOutputTokens.at(-1)).toBe(2_048);

    // 2nd chat turn hits maxAiRequests=1 -> 429 GuestQuotaExceeded with 0 model calls and contact_email!
    const turn2 = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/chat/turns`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        request_id: randomUUID(),
        message: "Second question after cap",
        active_source_ids: [seededSource.sourceId],
      }),
    });
    expect(turn2.status).toBe(429);
    const errBody = (await turn2.json()) as {
      error: { code: string; details?: { contact_email?: string } };
    };
    expect(errBody.error.code).toBe("GuestQuotaExceeded");
    expect(errBody.error.details?.contact_email).toBe("demo-owner@example.com");
    expect(modelCalls).toBe(callsBefore + 1);

    // Read-only access (notebooks list & chat history) still works after quota exhaustion!
    expect(
      (await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/chat`, { headers: auth })).status,
    ).toBe(200);
    expect((await fetch(`${app.baseUrl}/api/notebooks`, { headers: auth })).status).toBe(200);

    // [022-guest-invitation-access] T046/T047: Note conversion & Note Assistant make 0 embed/model calls when exhausted!
    const noteRes = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/notes`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        title: "Guest Note",
        content_md: "Guest demo note body for testing.",
      }),
    });
    expect(noteRes.status).toBe(201);
    const noteId = ((await noteRes.json()) as { note: { id: string } }).note.id;

    const embedsBefore = embedCalls;
    const convertRes = await fetch(
      `${app.baseUrl}/api/notebooks/${nb1Id}/notes/convert-to-source`,
      {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ request_id: randomUUID(), note_ids: [noteId] }),
      },
    );
    expect(convertRes.status).toBe(429);
    expect(((await convertRes.json()) as { error: { code: string } }).error.code).toBe(
      "GuestQuotaExceeded",
    );
    expect(embedCalls).toBe(embedsBefore);

    const assistantRes = await fetch(`${app.baseUrl}/api/notebooks/${nb1Id}/notes/assistant`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({
        request_id: randomUUID(),
        action: "related_ideas",
        note_ids: [noteId],
        active_source_ids: [seededSource.sourceId],
      }),
    });
    expect(assistantRes.status).toBe(429);
    expect(((await assistantRes.json()) as { error: { code: string } }).error.code).toBe(
      "GuestQuotaExceeded",
    );
    expect(embedCalls).toBe(embedsBefore);
    expect(modelCalls).toBe(callsBefore + 1);
  });
});
