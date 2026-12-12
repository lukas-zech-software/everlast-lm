import { sql } from "kysely";
import type {
  PatchNotebookPreferencesBody,
  PatchUserPreferencesBody,
} from "@everlast-lm/contracts";
import type { Database, DatabaseTransaction } from "../kysely.ts";
import {
  DEFAULT_NOTEBOOK_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  toStoredNotebookPreferences,
  toStoredUserPreferences,
  type StoredNotebookPreferences,
  type StoredUserPreferences,
} from "./preferences-mappers.ts";

/**
 * Preference repositories over the typed tables of migration 0015 (FR-UI-02, FR-WM-03, FR-PL-03;
 * [018-curation-text-studio] T022, research R4). Every function takes an explicit `Kysely<DB>` or transaction;
 * ownership of `notebookId` is checked by the API guard before any call. None of them touches
 * `notebooks.updated_at`: opening, pinning and language changes are not content changes (FR-WM-03).
 */

type Executor = Database | DatabaseTransaction;

const USER_COLUMNS = ["theme", "input_language", "output_language"] as const;
const NOTEBOOK_COLUMNS = [
  "is_pinned",
  "last_opened_at",
  "input_language",
  "output_language",
] as const;

export async function getUserPreferences(
  db: Executor,
  userId: string,
): Promise<StoredUserPreferences> {
  const row = await db
    .selectFrom("user_preferences")
    .select(USER_COLUMNS)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return row ? toStoredUserPreferences(row) : { ...DEFAULT_USER_PREFERENCES };
}

/** Upserts only the given fields; `output_language: null` clears the user default. */
export async function patchUserPreferences(
  db: Executor,
  userId: string,
  patch: PatchUserPreferencesBody,
): Promise<StoredUserPreferences> {
  const row = await db
    .insertInto("user_preferences")
    .values({ user_id: userId, ...patch })
    .onConflict((oc) => oc.column("user_id").doUpdateSet({ ...patch, updated_at: sql`now()` }))
    .returning(USER_COLUMNS)
    .executeTakeFirstOrThrow();
  return toStoredUserPreferences(row);
}

export async function getNotebookPreferences(
  db: Executor,
  userId: string,
  notebookId: string,
): Promise<StoredNotebookPreferences> {
  const row = await db
    .selectFrom("notebook_user_preferences")
    .select(NOTEBOOK_COLUMNS)
    .where("user_id", "=", userId)
    .where("notebook_id", "=", notebookId)
    .executeTakeFirst();
  return row ? toStoredNotebookPreferences(row) : { ...DEFAULT_NOTEBOOK_PREFERENCES };
}

/** Pin and the Owner's notebook language (v1–v5: Owner only; personal overrides start in v6.0). */
export async function patchNotebookPreferences(
  db: Executor,
  userId: string,
  notebookId: string,
  patch: PatchNotebookPreferencesBody,
): Promise<StoredNotebookPreferences> {
  const row = await db
    .insertInto("notebook_user_preferences")
    .values({ user_id: userId, notebook_id: notebookId, ...patch })
    .onConflict((oc) =>
      oc.columns(["user_id", "notebook_id"]).doUpdateSet({ ...patch, updated_at: sql`now()` }),
    )
    .returning(NOTEBOOK_COLUMNS)
    .executeTakeFirstOrThrow();
  return toStoredNotebookPreferences(row);
}

/** Sets `last_opened_at` for the `recent` sort; never changes `notebooks.updated_at` (FR-WM-03). */
export async function recordNotebookOpened(
  db: Executor,
  userId: string,
  notebookId: string,
  openedAt: Date = new Date(),
): Promise<void> {
  await db
    .insertInto("notebook_user_preferences")
    .values({ user_id: userId, notebook_id: notebookId, last_opened_at: openedAt })
    .onConflict((oc) =>
      oc
        .columns(["user_id", "notebook_id"])
        .doUpdateSet({ last_opened_at: openedAt, updated_at: sql`now()` }),
    )
    .execute();
}
