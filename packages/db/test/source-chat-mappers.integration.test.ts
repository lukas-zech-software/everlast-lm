import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../src/testing.ts";
import {
  createDatabase,
  createNotebook,
  ensureUser,
  getNotebookSource,
  listNotebookSources,
  loadVisibleChatMessages,
  publishTurn,
  reserveSources,
  toSourceDto,
  toVisibleChatMessageDto,
  type Database,
} from "../src/index.ts";

/**
 * specs/017 T009 — Kysely source and chat mappers/repositories over generated DB types (FR-PL-03, FR-SI-01, FR-GC-06).
 */

let db: TestDatabase;
let kysely: Database;

beforeAll(async () => {
  db = await createTestDatabase();
  kysely = createDatabase(db.pool);
});

afterAll(async () => {
  await db.drop();
});

describe("FR-PL-03: Kysely source and chat repositories & typed mappers", () => {
  it("maps Kysely Sources rows to SourceDto and filters by owned notebook", async () => {
    const alice = await ensureUser(kysely, {
      issuer: "https://local.everlast.invalid",
      subject: "local:mapper-alice",
      email: "alice@example.test",
    });
    const bob = await ensureUser(kysely, {
      issuer: "https://local.everlast.invalid",
      subject: "local:mapper-bob",
      email: "bob@example.test",
    });
    const nb = (await createNotebook(kysely, alice.id, { title: "Sources" })).notebook;
    const [reserved] = await reserveSources(db.pool, alice.id, nb.id, [
      {
        attempt_id: randomUUID(),
        title: "Notes.txt",
        media_type: "text/plain",
        declared_bytes: 42,
      },
    ]);
    expect(reserved?.source).toBeTruthy();

    const list = await listNotebookSources(kysely, alice.id, nb.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: reserved!.source!.id,
      notebook_id: nb.id,
      title: "Notes.txt",
      media_type: "text/plain",
      status: "Uploading",
      byte_size: 42,
    });
    const one = await getNotebookSource(kysely, alice.id, nb.id, reserved!.source!.id);
    expect(one.id).toBe(reserved!.source!.id);

    await expect(listNotebookSources(kysely, bob.id, nb.id)).rejects.toMatchObject({
      code: "Forbidden",
    });
    expect(toSourceDto(reserved!.source!).title).toBe("Notes.txt");
  });

  it("loads visible chat messages via typed mapper", async () => {
    const alice = await ensureUser(kysely, {
      issuer: "https://local.everlast.invalid",
      subject: "local:mapper-chat",
      email: "chat@example.test",
    });
    const nb = (await createNotebook(kysely, alice.id, { title: "Chat" })).notebook;
    const messages = await loadVisibleChatMessages(db.pool, alice.id, nb.id);
    expect(messages).toEqual([]);
    expect(typeof publishTurn).toBe("function");
    expect(typeof toVisibleChatMessageDto).toBe("function");
  });
});
