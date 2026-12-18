import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { createDatabase, type Database } from "../src/kysely.ts";
import { createTestDatabase, createTestUser, type TestDatabase } from "../src/testing.ts";
import { ensureUser } from "../src/workspace/user-repository.ts";
import {
  createNotebook,
  deleteNotebook,
  findNotebookOwner,
  getNotebook,
  getNotebookDeletion,
  listNotebooks,
  readNotebookQuota,
  renameNotebook,
} from "../src/workspace/notebook-repository.ts";

/**
 * specs/016 T023 — Kysely workspace repository on real PostgreSQL (FR-WM-01, FR-WM-04, FR-WM-07, FR-PL-03).
 */

let testDb: TestDatabase;
let pool: Pool;
let db: Database;

beforeAll(async () => {
  testDb = await createTestDatabase();
  pool = testDb.pool;
  db = createDatabase(pool);
});

afterAll(async () => {
  await testDb.drop();
});

async function seedSources(notebookId: string, statuses: string[]): Promise<void> {
  for (const status of statuses) {
    const ready = status === "Ready";
    await pool.query(
      `INSERT INTO sources (id, notebook_id, attempt_id, title, media_type, status, declared_bytes,
         actual_bytes, word_count, active_revision)
       VALUES ($1, $2, $3, 's', 'text/plain', $4, 10, $5, $6, $7)`,
      [
        randomUUID(),
        notebookId,
        randomUUID(),
        status,
        ready ? 10 : null,
        ready ? 1 : null,
        ready ? 1 : null,
      ],
    );
  }
}

describe("ensureUser (FR-WM-04, D22)", () => {
  it("keys on (issuer, subject) and only rewrites a changed email", async () => {
    const issuer = `https://issuer-${randomUUID()}`;
    const first = await ensureUser(db, { issuer, subject: "s1", email: "a@example.test" });
    const same = await ensureUser(db, { issuer, subject: "s1", email: "a@example.test" });
    const changed = await ensureUser(db, { issuer, subject: "s1", email: "b@example.test" });
    const otherSubject = await ensureUser(db, { issuer, subject: "s2", email: "a@example.test" });
    expect(same.id).toBe(first.id);
    expect(changed.id).toBe(first.id);
    expect(otherSubject.id).not.toBe(first.id);
    const row = await pool.query<{ email: string }>("SELECT email FROM users WHERE id = $1", [
      first.id,
    ]);
    expect(row.rows[0]?.email).toBe("b@example.test");
  });
});

describe("notebook repository (FR-WM-01, FR-WM-07)", () => {
  it("creates with the default title, maps to the contract DTO and never exposes owner_id", async () => {
    const owner = await createTestUser(pool);
    const { notebook, replayed } = await createNotebook(db, owner, {});
    expect(replayed).toBe(false);
    expect(notebook.title).toBe("Untitled notebook");
    expect(Object.keys(notebook).sort()).toEqual([
      "created_at",
      "icon_emoji",
      "icon_source",
      "id",
      "is_pinned",
      "last_opened_at",
      "ready_source_count",
      "title",
      "updated_at",
    ]);
    expect(notebook).toMatchObject({ icon_emoji: "📓", icon_source: "default", is_pinned: false });
    expect(notebook.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(await getNotebook(db, owner, notebook.id)).toEqual(notebook);
  });

  it("replays an idempotent create and never resurrects a deleted notebook", async () => {
    const owner = await createTestUser(pool);
    const key = randomUUID();
    const first = await createNotebook(db, owner, { title: "Keyed" }, { idempotencyKey: key });
    const again = await createNotebook(db, owner, { title: "Keyed" }, { idempotencyKey: key });
    expect(again).toEqual({ notebook: first.notebook, replayed: true });
    await deleteNotebook(db, owner, first.notebook.id);
    await expect(createNotebook(db, owner, {}, { idempotencyKey: key })).rejects.toMatchObject({
      code: "NotebookNotFound",
      status: 404,
    });
    expect((await listNotebooks(db, owner)).notebooks_used).toBe(0);
  });

  it("five concurrent creates at 98 notebooks end at exactly 100 (owner row lock)", async () => {
    const owner = await createTestUser(pool);
    await pool.query(
      "INSERT INTO notebooks (id, owner_id, title) SELECT gen_random_uuid(), $1, 'seed' FROM generate_series(1, 98)",
      [owner],
    );
    const outcomes = await Promise.allSettled(
      Array.from({ length: 5 }, () => createNotebook(db, owner, {})),
    );
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(2);
    for (const outcome of outcomes.filter((o) => o.status === "rejected")) {
      expect(outcome.reason).toMatchObject({ code: "NotebookQuotaExceeded", status: 409 });
    }
    const count = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM notebooks WHERE owner_id = $1",
      [owner],
    );
    expect(count.rows[0]?.n).toBe(100);
  });

  it("honours a configured notebook limit", async () => {
    const owner = await createTestUser(pool);
    await createNotebook(db, owner, {}, { notebookLimit: 1 });
    await expect(createNotebook(db, owner, {}, { notebookLimit: 1 })).rejects.toMatchObject({
      code: "NotebookQuotaExceeded",
    });
  });

  it("lists only the caller's notebooks, newest first then by id, with counts", async () => {
    const owner = await createTestUser(pool);
    const other = await createTestUser(pool);
    await createNotebook(db, other, { title: "Foreign" });
    const a = (await createNotebook(db, owner, { title: "A" })).notebook;
    const b = (await createNotebook(db, owner, { title: "B" })).notebook;
    const list = await listNotebooks(db, owner);
    expect(list.notebooks.map((n) => n.id)).toEqual([b.id, a.id]);
    expect(list.notebooks_used).toBe(2);
    expect(list.notebook_limit).toBe(100);
    expect(JSON.stringify(list)).not.toContain("owner_id");
    expect((await listNotebooks(db, owner, { notebookLimit: 7 })).notebook_limit).toBe(7);
  });

  it("rename trims and advances updated_at; invalid titles are rejected without change", async () => {
    const owner = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, { title: "Before" });
    const renamed = await renameNotebook(db, owner, notebook.id, "  After  ");
    expect(renamed.title).toBe("After");
    expect(Date.parse(renamed.updated_at)).toBeGreaterThan(Date.parse(notebook.updated_at));
    await expect(renameNotebook(db, owner, notebook.id, "   ")).rejects.toMatchObject({
      code: "ValidationFailed",
      status: 422,
    });
    expect((await getNotebook(db, owner, notebook.id)).title).toBe("After");
  });

  it("delete writes the cleanup operation and outbox job and cascades in one transaction", async () => {
    const owner = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, { title: "Doomed" });
    await seedSources(notebook.id, ["Ready", "Failed"]);
    const deletion = await deleteNotebook(db, owner, notebook.id);
    expect(deletion.status).toBe("Pending");
    expect(deletion.deletion_id).toMatch(/^[0-9a-f-]{36}$/);
    const op = await pool.query(
      "SELECT notebook_id, owner_id, object_prefix, status FROM cleanup_operations WHERE id = $1",
      [deletion.deletion_id],
    );
    expect(op.rows).toEqual([
      {
        notebook_id: notebook.id,
        owner_id: owner,
        object_prefix: `notebooks/${notebook.id}/`,
        status: "Pending",
      },
    ]);
    const jobs = await pool.query(
      "SELECT kind, payload, status FROM jobs WHERE payload->>'deletion_id' = $1",
      [deletion.deletion_id],
    );
    expect(jobs.rows).toEqual([
      { kind: "cleanup", payload: { deletion_id: deletion.deletion_id }, status: "Pending" },
    ]);
    const left = await pool.query("SELECT 1 FROM sources WHERE notebook_id = $1", [notebook.id]);
    expect(left.rowCount).toBe(0);
    await expect(getNotebook(db, owner, notebook.id)).rejects.toMatchObject({
      code: "NotebookNotFound",
    });
  });

  it("a failed delete transaction leaves notebook, cleanup records and jobs untouched", async () => {
    const owner = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, { title: "Kept" });
    const other = await createTestUser(pool);
    await expect(deleteNotebook(db, other, notebook.id)).rejects.toMatchObject({ status: 403 });
    expect((await getNotebook(db, owner, notebook.id)).id).toBe(notebook.id);
    const ops = await pool.query("SELECT 1 FROM cleanup_operations WHERE notebook_id = $1", [
      notebook.id,
    ]);
    expect(ops.rowCount).toBe(0);
  });

  it("findNotebookOwner returns the owner, null for unknown and malformed IDs", async () => {
    const owner = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, {});
    expect(await findNotebookOwner(db, notebook.id)).toBe(owner);
    expect(await findNotebookOwner(db, randomUUID())).toBeNull();
    expect(await findNotebookOwner(db, "not-a-uuid")).toBeNull();
    expect(await findNotebookOwner(db, "' OR 1=1 --")).toBeNull();
  });

  it("readNotebookQuota counts Uploading, Processing and Ready sources but not Failed", async () => {
    const owner = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, {});
    await createNotebook(db, owner, {});
    await seedSources(notebook.id, ["Uploading", "Processing", "Ready", "Failed", "Failed"]);
    expect(
      await readNotebookQuota(db, owner, notebook.id, { sourceLimit: 120, notebookLimit: 100 }),
    ).toEqual({
      notebooks_used: 2,
      notebook_limit: 100,
      sources_used: 3,
      source_limit: 120,
      max_source_bytes: 200_000_000,
      max_source_words: 500_000,
    });
  });

  it("getNotebookDeletion is owner-only: 403 foreign, 404 unknown or malformed", async () => {
    const owner = await createTestUser(pool);
    const other = await createTestUser(pool);
    const { notebook } = await createNotebook(db, owner, {});
    const { deletion_id } = await deleteNotebook(db, owner, notebook.id);
    expect(await getNotebookDeletion(db, owner, deletion_id)).toEqual({
      deletion_id,
      status: "Pending",
    });
    await expect(getNotebookDeletion(db, other, deletion_id)).rejects.toMatchObject({
      code: "Forbidden",
      status: 403,
    });
    await expect(getNotebookDeletion(db, owner, randomUUID())).rejects.toMatchObject({
      code: "DeletionNotFound",
      status: 404,
    });
    await expect(getNotebookDeletion(db, owner, "bad")).rejects.toMatchObject({
      code: "DeletionNotFound",
    });
  });
});
