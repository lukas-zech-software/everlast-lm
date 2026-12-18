import { sql } from "kysely";
import {
  DEFAULT_NOTEBOOK_ICON,
  DEFAULT_NOTEBOOK_ICON_SOURCE,
  NotebookIconSourceSchema,
  type NotebookWorkspaceMetadata,
} from "@everlast-lm/contracts";
import type { Database, DatabaseTransaction } from "../kysely.ts";

/**
 * Notebook workspace metadata over `notebook_v2_metadata` and `notebook_user_preferences` (FR-WM-02, FR-WM-03,
 * FR-PL-03; [018-curation-text-studio] T079): icon (default / topic / custom), the caller's pin and last-opened
 * time, and the `Ready` source count. Explicit executor; ownership is checked by the caller. Setting an icon or the
 * topic claim never touches `notebooks.updated_at`.
 */

type Executor = Database | DatabaseTransaction;

export const DEFAULT_NOTEBOOK_METADATA: NotebookWorkspaceMetadata = {
  icon_emoji: DEFAULT_NOTEBOOK_ICON,
  icon_source: DEFAULT_NOTEBOOK_ICON_SOURCE,
  ready_source_count: 0,
  is_pinned: false,
  last_opened_at: null,
};

/** The caller's metadata for these notebooks (missing rows → defaults). */
export async function listNotebookMetadata(
  db: Executor,
  userId: string,
  notebookIds: readonly string[],
): Promise<Map<string, NotebookWorkspaceMetadata>> {
  if (notebookIds.length === 0) return new Map();
  const rows = await db
    .selectFrom("notebooks as n")
    .leftJoin("notebook_v2_metadata as m", "m.notebook_id", "n.id")
    .leftJoin("notebook_user_preferences as p", (join) =>
      join.onRef("p.notebook_id", "=", "n.id").on("p.user_id", "=", userId),
    )
    .select([
      "n.id",
      "m.icon_emoji",
      "m.icon_source",
      "p.is_pinned",
      "p.last_opened_at",
      sql<number>`(SELECT count(*)::int FROM sources s WHERE s.notebook_id = n.id AND s.status = 'Ready')`.as(
        "ready_source_count",
      ),
    ])
    .where("n.id", "in", [...notebookIds])
    .execute();
  return new Map(
    rows.map((r) => [
      r.id,
      {
        icon_emoji: r.icon_emoji ?? DEFAULT_NOTEBOOK_ICON,
        icon_source: NotebookIconSourceSchema.parse(r.icon_source ?? DEFAULT_NOTEBOOK_ICON_SOURCE),
        ready_source_count: r.ready_source_count,
        is_pinned: r.is_pinned ?? false,
        last_opened_at: r.last_opened_at ? r.last_opened_at.toISOString() : null,
      },
    ]),
  );
}

/** A user-chosen icon; the topic selector never overwrites it (`icon_source: custom`). */
export async function setNotebookIconRecord(
  db: Executor,
  notebookId: string,
  iconEmoji: string,
): Promise<void> {
  await db
    .insertInto("notebook_v2_metadata")
    .values({ notebook_id: notebookId, icon_emoji: iconEmoji, icon_source: "custom" })
    .onConflict((oc) =>
      oc.column("notebook_id").doUpdateSet({ icon_emoji: iconEmoji, icon_source: "custom" }),
    )
    .execute();
}

/**
 * Claims the one topic selection of a notebook (D23): true only for the first caller while no custom icon is set.
 * A deleted notebook claims nothing.
 */
export async function claimTopicSelection(db: Executor, notebookId: string): Promise<boolean> {
  const exists = await db
    .selectFrom("notebooks")
    .select("id")
    .where("id", "=", notebookId)
    .executeTakeFirst();
  if (!exists) return false;
  const row = await db
    .insertInto("notebook_v2_metadata")
    .values({ notebook_id: notebookId, topic_selection_attempted: true })
    .onConflict((oc) =>
      oc
        .column("notebook_id")
        .doUpdateSet({ topic_selection_attempted: true })
        .where("notebook_v2_metadata.topic_selection_attempted", "=", false)
        .where("notebook_v2_metadata.icon_source", "<>", "custom"),
    )
    .returning("notebook_id")
    .executeTakeFirst();
  return row !== undefined;
}

/** Applies a selected topic icon unless the user chose one meanwhile. */
export async function applyTopicIconRecord(
  db: Executor,
  notebookId: string,
  iconEmoji: string,
): Promise<boolean> {
  const result = await db
    .updateTable("notebook_v2_metadata")
    .set({ icon_emoji: iconEmoji, icon_source: "topic" })
    .where("notebook_id", "=", notebookId)
    .where("icon_source", "<>", "custom")
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** Title and media type of a source: the only data the topic selector receives (NFR-SEC-01, D23). */
export async function readTopicSourceInput(
  db: Executor,
  notebookId: string,
  sourceId: string,
): Promise<{ title: string; mediaType: string } | null> {
  const row = await db
    .selectFrom("sources")
    .select(["title", "media_type"])
    .where("id", "=", sourceId)
    .where("notebook_id", "=", notebookId)
    .executeTakeFirst();
  return row ? { title: row.title, mediaType: row.media_type } : null;
}
