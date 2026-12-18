import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createDatabase,
  createNotebook,
  findNotebookOwner,
  getNotebook,
  touchNotebookContentModified,
  type Database,
} from "../src/index.ts";
import {
  createTestDatabase,
  createTestUser,
  seedReadySource,
  type TestDatabase,
} from "../src/testing.ts";

/**
 * Notebook ownership, Ready counts and the content modified time come from PostgreSQL through explicit executors
 * (FR-007, FR-WM-03, FR-WM-04). [018-curation-text-studio] T084: rewritten from `v2-bridge.integration.test.ts`
 * ([013-v2-persistence-postgres] T008) after the app-scoped v2 store selection and the PoC bridge were removed.
 */

let testDb: TestDatabase;
let db: Database;
beforeAll(async () => {
  testDb = await createTestDatabase();
  db = createDatabase(testDb.pool);
});
afterAll(() => testDb.drop());

const embed = (texts: string[]): Promise<number[][]> =>
  Promise.resolve(texts.map(() => Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0))));

describe("FR-007: notebook reads over PostgreSQL", () => {
  it("reads the owner from `notebooks`; a deleted notebook has none", async () => {
    const owner = await createTestUser(testDb.pool);
    const nb = (await createNotebook(db, owner, { title: "Research" })).notebook;
    expect(await findNotebookOwner(db, nb.id)).toBe(owner);
    await testDb.pool.query("DELETE FROM notebooks WHERE id = $1", [nb.id]);
    expect(await findNotebookOwner(db, nb.id)).toBeNull();
  });

  it("FR-WM-03: counts Ready sources from `sources` and advances updated_at on each Ready publication", async () => {
    const owner = await createTestUser(testDb.pool);
    const created = (await createNotebook(db, owner, {})).notebook;
    expect(created.ready_source_count).toBe(0);
    for (const title of ["A", "B"]) {
      await seedReadySource(testDb.pool, owner, created.id, {
        title,
        mediaType: "text/plain",
        pages: [title.toLowerCase()],
        embed,
      });
    }
    const after = await getNotebook(db, owner, created.id);
    expect(after.ready_source_count).toBe(2);
    expect(Date.parse(after.updated_at)).toBeGreaterThan(Date.parse(created.updated_at));
  });

  it("FR-WM-03: touchNotebookContentModified bumps notebooks.updated_at strictly monotonically", async () => {
    const owner = await createTestUser(testDb.pool);
    const nb = (await createNotebook(db, owner, {})).notebook;
    const a = await touchNotebookContentModified(db, nb.id);
    const b = await touchNotebookContentModified(db, nb.id);
    expect(a).not.toBeNull();
    expect(Date.parse(a!)).toBeGreaterThanOrEqual(Date.parse(nb.updated_at));
    expect(Date.parse(b!)).toBeGreaterThan(Date.parse(a!));
    const stored = (
      await testDb.pool.query<{ updated_at: Date }>(
        "SELECT updated_at FROM notebooks WHERE id = $1",
        [nb.id],
      )
    ).rows[0]!.updated_at;
    expect(stored.toISOString()).toBe(b);
    expect(
      await touchNotebookContentModified(db, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull();
  });
});
