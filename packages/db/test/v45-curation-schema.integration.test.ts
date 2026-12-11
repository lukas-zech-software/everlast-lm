import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, createNotebook } from "@everlast-lm/db";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";

/**
 * [018-curation-text-studio] T013 — migration 0015 replaces the JSON `record` blobs of the v2 tables with typed
 * columns so the FR-PL-03 type chain sees every field (FR-WM-03, FR-UI-02, FR-SI-02, FR-GC-04/05/07/09).
 */
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.drop());

const EXPECTED_COLUMNS: Record<string, string[]> = {
  user_preferences: ["input_language", "output_language", "theme", "updated_at", "user_id"],
  notebook_user_preferences: [
    "input_language",
    "is_pinned",
    "last_opened_at",
    "notebook_id",
    "output_language",
    "updated_at",
    "user_id",
  ],
  chat_configurations: [
    "custom_instructions",
    "notebook_id",
    "response_length",
    "style",
    "updated_at",
    "user_id",
  ],
  message_feedback: [
    "category",
    "comment",
    "created_at",
    "message_id",
    "notebook_id",
    "rating",
    "updated_at",
    "user_id",
  ],
  message_followups: [
    "followups",
    "generated_at",
    "message_id",
    "notebook_id",
    "output_language",
    "source_revisions",
    "updated_at",
    "user_id",
  ],
  source_guides: [
    "failure_code",
    "generated_at",
    "key_topics",
    "notebook_id",
    "output_language",
    "ready_at",
    "revision",
    "source_id",
    "source_word_count",
    "status",
    "summary_md",
    "supporting_chunk_ids",
    "updated_at",
  ],
  notebook_overviews: [
    "authorization_key",
    "cache_key",
    "generated_at",
    "generation_parameters",
    "notebook_id",
    "output_language",
    "overview_md",
    "source_revisions",
    "starter_prompts",
    "supporting_chunk_ids",
    "updated_at",
  ],
};

async function seedOwnerNotebook() {
  const owner = await createTestUser(db.pool);
  const nb = (await createNotebook(createDatabase(db.pool), owner, { title: "Schema" })).notebook
    .id;
  return { owner, nb };
}

describe("[018-curation-text-studio] T013 typed v2 columns (FR-PL-03)", () => {
  it.each(Object.entries(EXPECTED_COLUMNS))(
    "%s has typed columns and no record blob",
    async (table, columns) => {
      const { rows } = await db.pool.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name",
        [table],
      );
      expect(rows.map((r) => r.column_name)).toEqual(columns);
    },
  );

  it("defaults user preferences to system theme and auto input language (FR-UI-02)", async () => {
    const { owner } = await seedOwnerNotebook();
    const { rows } = await db.pool.query<{
      theme: string;
      input_language: string;
      output_language: string | null;
    }>(
      "INSERT INTO user_preferences (user_id) VALUES ($1) RETURNING theme, input_language, output_language",
      [owner],
    );
    expect(rows[0]).toEqual({ theme: "system", input_language: "auto", output_language: null });
  });

  it("rejects unknown enum values in CHECK constraints (FR-UI-02, FR-GC-07, FR-GC-09, FR-SI-02)", async () => {
    const { owner, nb } = await seedOwnerNotebook();
    await expect(
      db.pool.query("INSERT INTO user_preferences (user_id, theme) VALUES ($1, 'sepia')", [owner]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.pool.query(
        "INSERT INTO chat_configurations (notebook_id, user_id, style) VALUES ($1, $2, 'pirate')",
        [nb, owner],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.pool.query(
        "INSERT INTO chat_configurations (notebook_id, user_id, style) VALUES ($1, $2, 'custom')",
        [nb, owner],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.pool.query(
        "INSERT INTO message_feedback (notebook_id, user_id, message_id, rating) VALUES ($1, $2, gen_random_uuid(), 'down')",
        [nb, owner],
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.pool.query(
        "INSERT INTO message_feedback (notebook_id, user_id, message_id, rating, category) VALUES ($1, $2, gen_random_uuid(), 'up', 'other')",
        [nb, owner],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("cascades notebook deletion to the per-notebook rows (FR-WM-01)", async () => {
    const { owner, nb } = await seedOwnerNotebook();
    await db.pool.query(
      "INSERT INTO notebook_user_preferences (user_id, notebook_id, is_pinned) VALUES ($1, $2, true)",
      [owner, nb],
    );
    await db.pool.query("INSERT INTO chat_configurations (notebook_id, user_id) VALUES ($1, $2)", [
      nb,
      owner,
    ]);
    await db.pool.query("DELETE FROM notebooks WHERE id = $1", [nb]);
    const left = await db.pool.query(
      "SELECT 1 FROM notebook_user_preferences WHERE notebook_id = $1 UNION ALL SELECT 1 FROM chat_configurations WHERE notebook_id = $1",
      [nb],
    );
    expect(left.rowCount).toBe(0);
  });
});
