import { sql, type Selectable } from "kysely";
import type { SourceGuideStatus } from "@everlast-lm/contracts";
import type { Database, DatabaseTransaction } from "../kysely.ts";
import type { Sources } from "../generated/db.ts";
import type { Queryable } from "../transaction.ts";
import { isUuid } from "../notebooks.ts";
import {
  SOURCE_GUIDE_COLUMNS,
  toSourceGuideRecord,
  type SourceGuideRecord,
} from "./guide-mappers.ts";

/**
 * Source Guide repository over the recreated `source_guides` (FR-SI-02, FR-UI-02, FR-SI-05, FR-PL-03, D16;
 * [018-curation-text-studio] T041). Identity is `(source_id, revision, output_language)`; every function takes an
 * explicit `Kysely<DB>` or transaction. Ownership is checked by the caller (API guard, C-02 snapshot).
 */

type Executor = Database | DatabaseTransaction;

export interface SaveSourceGuideInput {
  notebook_id: string;
  source_id: string;
  revision: number;
  output_language: string;
  status: SourceGuideStatus;
  summary_md?: string | null | undefined;
  key_topics?: string[] | undefined;
  supporting_chunk_ids?: string[] | undefined;
  source_word_count?: number | undefined;
  ready_at?: string | null | undefined;
  generated_at?: string | null | undefined;
  failure_code?: string | null | undefined;
}

type GuideSourceMetadata = Pick<Selectable<Sources>, "status" | "active_revision" | "updated_at">;

/** Metadata for the authorized Source Guide request or the trusted publication watcher. */
export async function getGuideSourceMetadata(
  db: Executor,
  notebookId: string,
  sourceId: string,
): Promise<GuideSourceMetadata | undefined> {
  if (!isUuid(sourceId)) return undefined;
  return db
    .selectFrom("sources")
    .select(["status", "active_revision", "updated_at"])
    .where("id", "=", sourceId)
    .where("notebook_id", "=", notebookId)
    .executeTakeFirst();
}

export async function getDatabaseClock(db: Queryable): Promise<Date> {
  const { rows } = await db.query<{ now: Date }>("SELECT now() AS now");
  return rows[0]?.now ?? new Date();
}

interface ReadyGuideSource {
  id: string;
  notebook_id: string;
  active_revision: number;
  updated_at: Date;
  cursor_at: string;
}

/** Keyset query for the Ready watcher. PostgreSQL's cursor text preserves microseconds. */
export async function listReadyGuideSources(
  db: Queryable,
  cursor: { at: string; id: string },
  limit: number,
): Promise<ReadyGuideSource[]> {
  const { rows } = await db.query<ReadyGuideSource>(
    `SELECT id, notebook_id, active_revision, updated_at, updated_at::text AS cursor_at
       FROM sources
      WHERE status = 'Ready' AND active_revision IS NOT NULL
        AND (updated_at, id) > ($1::timestamptz, $2::uuid)
      ORDER BY updated_at, id LIMIT $3`,
    [cursor.at, cursor.id, limit],
  );
  return rows;
}

/**
 * The guide of `(source, revision)` in `language`; without a language any language of that revision, preferring a
 * Ready guide (Studio suggestions).
 */
export async function getSourceGuide(
  db: Executor,
  notebookId: string,
  sourceId: string,
  revision: number,
  language?: string,
): Promise<SourceGuideRecord | null> {
  if (!isUuid(notebookId) || !isUuid(sourceId)) return null;
  let query = db
    .selectFrom("source_guides")
    .select(SOURCE_GUIDE_COLUMNS)
    .where("notebook_id", "=", notebookId)
    .where("source_id", "=", sourceId)
    .where("revision", "=", revision);
  if (language !== undefined) query = query.where("output_language", "=", language);
  const row = await query
    .orderBy(sql`(status = 'GuideReady')`, "desc")
    .orderBy("updated_at")
    .orderBy("output_language")
    .executeTakeFirst();
  return row ? toSourceGuideRecord(row) : null;
}

/** NFR-PERF-01, FR-SI-02: Ready guides of exactly the captured `(source_id, revision)` snapshot. */
export async function getScopedSourceGuides(
  db: Executor,
  notebookId: string,
  sources: ReadonlyArray<{ source_id: string; revision: number }>,
  language?: string,
): Promise<SourceGuideRecord[]> {
  if (sources.length === 0) return [];
  const pairs = sources.map((s) => sql`(${s.source_id}::uuid, ${s.revision}::int)`);
  let query = db
    .selectFrom("source_guides")
    .select(SOURCE_GUIDE_COLUMNS)
    .where("notebook_id", "=", notebookId)
    .where("status", "=", "GuideReady")
    .where(sql<boolean>`(source_id, revision) IN (${sql.join(pairs)})`);
  if (language !== undefined) query = query.where("output_language", "=", language);
  const rows = await query.orderBy("source_id").orderBy("output_language").execute();
  return rows.map(toSourceGuideRecord);
}

/**
 * Upserts a guide. Fenced publication (FR-SI-05): only the source's current Ready revision of the same notebook can
 * receive a guide, so a generation for a deleted source or a replaced revision finishing late stores nothing.
 */
export async function saveSourceGuide(db: Executor, input: SaveSourceGuideInput): Promise<void> {
  const keyTopics = JSON.stringify(input.key_topics ?? []);
  const support = JSON.stringify(input.supporting_chunk_ids ?? []);
  await sql`
    INSERT INTO source_guides (source_id, revision, output_language, notebook_id, status, summary_md, key_topics,
                               supporting_chunk_ids, source_word_count, ready_at, generated_at, failure_code)
    SELECT s.id, ${input.revision}, ${input.output_language}, s.notebook_id, ${input.status},
           ${input.summary_md ?? null}, ${keyTopics}::jsonb, ${support}::jsonb, ${input.source_word_count ?? 0},
           ${input.ready_at ?? null}::timestamptz, ${input.generated_at ?? null}::timestamptz,
           ${input.failure_code ?? null}
      FROM sources s
     WHERE s.id = ${input.source_id} AND s.notebook_id = ${input.notebook_id}
       AND s.status = 'Ready' AND s.active_revision = ${input.revision}
    ON CONFLICT (source_id, revision, output_language) DO UPDATE SET
      status = EXCLUDED.status, summary_md = EXCLUDED.summary_md, key_topics = EXCLUDED.key_topics,
      supporting_chunk_ids = EXCLUDED.supporting_chunk_ids, source_word_count = EXCLUDED.source_word_count,
      ready_at = COALESCE(EXCLUDED.ready_at, source_guides.ready_at), generated_at = EXCLUDED.generated_at,
      failure_code = EXCLUDED.failure_code, updated_at = now()`.execute(db);
}

export async function deleteSourceGuides(
  db: Executor,
  notebookId: string,
  sourceId: string,
): Promise<void> {
  if (!isUuid(notebookId) || !isUuid(sourceId)) return;
  await db
    .deleteFrom("source_guides")
    .where("notebook_id", "=", notebookId)
    .where("source_id", "=", sourceId)
    .execute();
}

export type SourceGuideIdentity = Pick<
  SaveSourceGuideInput,
  "notebook_id" | "source_id" | "revision" | "output_language"
>;

/** Drops one guide that is still `GuidePending`, because its call did not fit into a guest's tokens (FR-GA-05). */
export async function deletePendingSourceGuide(
  db: Executor,
  guide: SourceGuideIdentity,
): Promise<void> {
  await db
    .deleteFrom("source_guides")
    .where("notebook_id", "=", guide.notebook_id)
    .where("source_id", "=", guide.source_id)
    .where("revision", "=", guide.revision)
    .where("output_language", "=", guide.output_language)
    .where("status", "=", "GuidePending")
    .execute();
}

/**
 * D16 restart sweep: guides left `GuidePending` by a stopped process are dropped so the next `Ready` dispatch or
 * open regenerates them. Runs before the API listens.
 */
export async function sweepOrphanedSourceGuides(db: Executor): Promise<number> {
  const result = await db
    .deleteFrom("source_guides")
    .where("status", "=", "GuidePending")
    .where("updated_at", "<", sql<Date>`now()`)
    .executeTakeFirst();
  return Number(result.numDeletedRows);
}
