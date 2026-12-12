import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pickSupportedOutputLanguage, resolveOutputLanguage } from "@everlast-lm/contracts";
import {
  createDatabase,
  createNotebook,
  getNotebookPreferences,
  getUserPreferences,
  patchNotebookPreferences,
  patchUserPreferences,
  recordNotebookOpened,
  type Database,
} from "@everlast-lm/db";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";

/**
 * [018-curation-text-studio] T021 — preference repositories over the typed tables of migration 0015
 * (FR-UI-02, FR-WM-03, FR-PL-03). Every function takes an explicit `Kysely<DB>` (research R4).
 */
let testDb: TestDatabase;
let db: Database;
beforeAll(async () => {
  testDb = await createTestDatabase();
  db = createDatabase(testDb.pool);
});
afterAll(() => testDb.drop());

async function ownerWithNotebook() {
  const owner = await createTestUser(testDb.pool);
  const notebook = (await createNotebook(db, owner, { title: "Prefs" })).notebook;
  return { owner, notebook };
}

describe("[018] T021 user preferences (FR-UI-02)", () => {
  it("defaults to system theme, auto input and no output language", async () => {
    const { owner } = await ownerWithNotebook();
    expect(await getUserPreferences(db, owner)).toEqual({
      theme: "system",
      input_language: "auto",
      output_language: null,
    });
  });

  it("patches only the given fields and clears the output language with null", async () => {
    const { owner } = await ownerWithNotebook();
    await patchUserPreferences(db, owner, { theme: "dark", output_language: "de-DE" });
    expect(await patchUserPreferences(db, owner, { input_language: "fr-FR" })).toEqual({
      theme: "dark",
      input_language: "fr-FR",
      output_language: "de-DE",
    });
    expect(
      (await patchUserPreferences(db, owner, { output_language: null })).output_language,
    ).toBeNull();
  });
});

describe("[018] T021 notebook preferences (FR-WM-03, FR-UI-02)", () => {
  it("defaults to unpinned, never opened and no notebook language", async () => {
    const { owner, notebook } = await ownerWithNotebook();
    expect(await getNotebookPreferences(db, owner, notebook.id)).toEqual({
      is_pinned: false,
      last_opened_at: null,
      input_language: null,
      output_language: null,
    });
  });

  it("pins and sets the notebook language without touching notebooks.updated_at", async () => {
    const { owner, notebook } = await ownerWithNotebook();
    const patched = await patchNotebookPreferences(db, owner, notebook.id, {
      is_pinned: true,
      output_language: "ja-JP",
    });
    expect(patched).toMatchObject({
      is_pinned: true,
      output_language: "ja-JP",
      input_language: null,
    });
    const after = await patchNotebookPreferences(db, owner, notebook.id, { is_pinned: false });
    expect(after).toMatchObject({ is_pinned: false, output_language: "ja-JP" });
    const { rows } = await testDb.pool.query<{ updated_at: Date }>(
      "SELECT updated_at FROM notebooks WHERE id = $1",
      [notebook.id],
    );
    expect(rows[0]?.updated_at.toISOString()).toBe(notebook.updated_at);
  });

  it("records the last open without changing updated_at (FR-WM-03)", async () => {
    const { owner, notebook } = await ownerWithNotebook();
    const openedAt = new Date("2026-12-01T10:00:00.000Z");
    await recordNotebookOpened(db, owner, notebook.id, openedAt);
    expect((await getNotebookPreferences(db, owner, notebook.id)).last_opened_at).toBe(
      openedAt.toISOString(),
    );
    const { rows } = await testDb.pool.query<{ updated_at: Date }>(
      "SELECT updated_at FROM notebooks WHERE id = $1",
      [notebook.id],
    );
    expect(rows[0]?.updated_at.toISOString()).toBe(notebook.updated_at);
  });
});

describe("[018] T021 effective output language (FR-UI-02)", () => {
  it("applies explicit job language > notebook > user default > supported Accept-Language > en-US", async () => {
    const { owner, notebook } = await ownerWithNotebook();
    const resolve = async (jobLanguage: string | null, acceptLanguage: string | null) => {
      const user = await getUserPreferences(db, owner);
      const nb = await getNotebookPreferences(db, owner, notebook.id);
      return resolveOutputLanguage({
        jobLanguage,
        notebookDefault: nb.output_language,
        userDefault: user.output_language,
        browserLocale: pickSupportedOutputLanguage(acceptLanguage),
      });
    };
    expect(await resolve(null, null)).toBe("en-US");
    expect(await resolve(null, "xx-YY, fr;q=0.8")).toBe("fr-FR");
    await patchUserPreferences(db, owner, { output_language: "de-DE" });
    expect(await resolve(null, "fr-FR")).toBe("de-DE");
    await patchNotebookPreferences(db, owner, notebook.id, { output_language: "ja-JP" });
    expect(await resolve(null, "fr-FR")).toBe("ja-JP");
    expect(await resolve("it-IT", "fr-FR")).toBe("it-IT");
  });
});
