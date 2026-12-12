import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createDatabase,
  createNotebook,
  deleteMessageFeedbackRecord,
  getChatConfigurationRecord,
  getMessageFollowUpsRecord,
  getNotebookOverviewRecord,
  getOrCreateThread,
  listMessageFeedbackSummaries,
  publishTurn,
  requireOwnAssistantMessage,
  saveChatConfigurationRecord,
  saveMessageFollowUpsRecord,
  saveNotebookOverviewRecord,
  upsertMessageFeedbackRecord,
  captureScopeSnapshot,
  type Database,
} from "../src/index.ts";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "../src/testing.ts";

/**
 * [018-curation-text-studio] T066 — rewired from packages/db/test/package-v2-2.pg.integration.test.ts
 * ([013-v2-persistence-postgres] T020) to the explicit-executor chat-control repository over the recreated `0015`
 * tables (FR-GC-04/05/07/09, FR-PL-03): overviews served only to their authorization key, default and per-user
 * configuration, one feedback record per user and message, follow-ups per output language, and assistant-message
 * ownership.
 */

let tdb: TestDatabase;
let db: Database;
beforeAll(async () => {
  tdb = await createTestDatabase();
  db = createDatabase(tdb.pool);
});
afterAll(async () => {
  await tdb.drop();
});

const embed = (texts: string[]): Promise<number[][]> =>
  Promise.resolve(texts.map(() => Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))));

async function setup() {
  const owner = await createTestUser(tdb.pool);
  const nb = (await createNotebook(db, owner, {})).notebook.id;
  const { sourceId, chunkIds } = await seedReadySource(tdb.pool, owner, nb, {
    title: "S",
    mediaType: "text/plain",
    pages: ["Water freezes at zero."],
    embed,
  });
  return { owner, nb, sourceId, chunk: chunkIds[0] ?? "" };
}

async function assistantMessage(owner: string, nb: string, sourceId: string, chunk: string) {
  const thread = await getOrCreateThread(tdb.pool, owner, nb);
  const snapshot = await captureScopeSnapshot(tdb.pool, owner, nb, [sourceId]);
  const stored = await publishTurn(tdb.pool, {
    thread,
    snapshot,
    requestId: randomUUID(),
    question: "When does water freeze?",
    answer: {
      kind: "answer",
      content: "Water freezes at zero [[1]].",
      citations: [{ badge_number: 1, chunk_id: chunk, source_id: sourceId, revision: 1 }],
    },
  });
  const user = stored.find((m) => m.role === "user");
  const assistant = stored.find((m) => m.role === "assistant");
  return { userId: user?.id ?? "", assistantId: assistant?.id ?? "" };
}

describe("FR-GC-04/07: overviews and chat configuration", () => {
  it("serves an overview only to the authorization key it was generated for", async () => {
    const { nb, sourceId, chunk } = await setup();
    const key = `scope-${randomUUID()}`;
    const saved = await saveNotebookOverviewRecord(db, {
      cacheKey: key,
      notebookId: nb,
      authorizationKey: "auth-a",
      generationParameters: { pipeline: 1 },
      overview: {
        overview_md: "Overview",
        starter_prompts: ["a?", "b?", "c?"],
        supporting_chunk_ids: [chunk],
        source_revisions: [{ source_id: sourceId, revision: 1 }],
        output_language: "en-US",
      },
    });
    expect(await getNotebookOverviewRecord(db, key, "auth-a")).toEqual(saved);
    expect(await getNotebookOverviewRecord(db, key, "auth-b")).toBeNull();
    expect(await getNotebookOverviewRecord(db, `${key}-x`, "auth-a")).toBeNull();
  });

  it("returns the default configuration without a row and the saved one per notebook and user", async () => {
    const { owner, nb } = await setup();
    const other = await createTestUser(tdb.pool);
    expect(await getChatConfigurationRecord(db, owner, nb)).toEqual({
      style: "default",
      custom_instructions: null,
      response_length: "default",
    });
    await saveChatConfigurationRecord(db, owner, nb, {
      style: "custom",
      custom_instructions: "Answer as a tutor.",
      response_length: "longer",
    });
    expect(await getChatConfigurationRecord(db, owner, nb)).toEqual({
      style: "custom",
      custom_instructions: "Answer as a tutor.",
      response_length: "longer",
    });
    expect((await getChatConfigurationRecord(db, other, nb)).style).toBe("default");
    await saveChatConfigurationRecord(db, owner, nb, {
      style: "analyst",
      response_length: "default",
    });
    expect((await getChatConfigurationRecord(db, owner, nb)).custom_instructions).toBeNull();
  });
});

describe("FR-GC-05/09: messages, feedback and follow-ups", () => {
  it("resolves only the caller's assistant messages", async () => {
    const { owner, nb, sourceId, chunk } = await setup();
    const { userId, assistantId } = await assistantMessage(owner, nb, sourceId, chunk);
    const message = await requireOwnAssistantMessage(db, owner, nb, assistantId);
    expect(message.provenance).toEqual([{ source_id: sourceId, revision: 1 }]);
    expect(message.cited_chunk_ids).toEqual([chunk]);
    for (const [who, id] of [
      [owner, userId],
      [owner, randomUUID()],
      [await createTestUser(tdb.pool), assistantId],
    ] as const) {
      await expect(requireOwnAssistantMessage(db, who, nb, id)).rejects.toMatchObject({
        code: "MessageNotFound",
      });
    }
  });

  it("stores one feedback record per user and message, replaces it and clears it", async () => {
    const { owner, nb, sourceId, chunk } = await setup();
    const { assistantId } = await assistantMessage(owner, nb, sourceId, chunk);
    await upsertMessageFeedbackRecord(db, owner, nb, assistantId, { rating: "up" });
    const down = await upsertMessageFeedbackRecord(db, owner, nb, assistantId, {
      rating: "down",
      category: "incomplete",
      comment: "More detail",
    });
    expect(down).toMatchObject({ rating: "down", category: "incomplete", comment: "More detail" });
    expect(
      (await listMessageFeedbackSummaries(db, owner, nb, [assistantId])).get(assistantId),
    ).toEqual({ rating: "down", category: "incomplete" });
    expect(await deleteMessageFeedbackRecord(db, owner, nb, assistantId)).toBe(true);
    expect(await deleteMessageFeedbackRecord(db, owner, nb, assistantId)).toBe(false);
    expect((await listMessageFeedbackSummaries(db, owner, nb, [assistantId])).size).toBe(0);
  });

  it("keeps follow-ups per message and output language", async () => {
    const { owner, nb, sourceId, chunk } = await setup();
    const { assistantId } = await assistantMessage(owner, nb, sourceId, chunk);
    await saveMessageFollowUpsRecord(db, {
      ownerId: owner,
      notebookId: nb,
      messageId: assistantId,
      outputLanguage: "en-US",
      sourceRevisions: [{ source_id: sourceId, revision: 1 }],
      followUps: [{ text: "Below zero?", supporting_chunk_ids: [chunk] }],
    });
    expect(await getMessageFollowUpsRecord(db, owner, nb, assistantId, "en-US")).toMatchObject({
      follow_ups: [{ text: "Below zero?" }],
      source_revisions: [{ source_id: sourceId, revision: 1 }],
    });
    expect(await getMessageFollowUpsRecord(db, owner, nb, assistantId, "de-DE")).toBeNull();
  });
});
