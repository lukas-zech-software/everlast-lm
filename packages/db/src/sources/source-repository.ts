import { SourceOperationStateSchema, type SourceDto } from "@everlast-lm/contracts";
import { sql } from "kysely";
import type { Database } from "../kysely.ts";
import { isUuid } from "../notebooks.ts";
import {
  ABANDONED_UPLOAD_SQL,
  SourceNotFoundError,
  UPLOAD_EXPIRED_CODE,
  UPLOAD_EXPIRED_MESSAGE,
} from "../quota.ts";
import { getNotebook } from "../workspace/notebook-repository.ts";
import { toSourceDto, type KyselySourceRow } from "./source-mappers.ts";

/**
 * Kysely-backed source read repository (FR-PL-03, FR-SI-01, FR-SI-04, FR-WM-04).
 * Atomic slot reservation, receipt, failure, and dismissal stay in `quota.ts` under existing locks.
 */

const KYSELY_SOURCE_COLUMNS = [
  "id",
  "notebook_id",
  "title",
  "media_type",
  "status",
  "declared_bytes",
  "actual_bytes",
  "word_count",
  "active_revision",
  "failure_code",
  "failure_message",
  "link_kind",
  "external_url",
  "canonical_url",
  "progress",
  "last_synced_at",
  "created_at",
  "updated_at",
] as const satisfies ReadonlyArray<keyof KyselySourceRow>;

async function loadActiveSyncOps(
  db: Database,
  notebookId: string,
): Promise<
  Map<
    string,
    {
      id: string;
      kind: "import" | "sync";
      state: "Queued" | "Running" | "Succeeded" | "Failed" | "Cancelled";
    }
  >
> {
  const rows = await db
    .selectFrom("source_operations")
    .select(["id", "source_id", "kind", "state"])
    .where("notebook_id", "=", notebookId)
    .where("state", "in", ["Queued", "Running"])
    .execute();
  return new Map(
    rows.map((r) => [
      r.source_id,
      {
        id: r.id,
        kind: r.kind as "import" | "sync",
        state: SourceOperationStateSchema.parse(r.state),
      },
    ]),
  );
}

export async function listNotebookSources(
  db: Database,
  ownerId: string,
  notebookId: string,
): Promise<SourceDto[]> {
  await getNotebook(db, ownerId, notebookId);
  // Lazy expiry (FR-WM-07): an abandoned upload must not poll as Uploading forever; it becomes a dismissible Failed row.
  await sql`UPDATE sources SET status = 'Failed', failure_code = ${UPLOAD_EXPIRED_CODE},
              failure_message = ${UPLOAD_EXPIRED_MESSAGE}, progress = NULL, updated_at = now()
            WHERE notebook_id = ${notebookId} AND ${sql.raw(ABANDONED_UPLOAD_SQL)}`.execute(db);
  const [rows, activeOps] = await Promise.all([
    db
      .selectFrom("sources")
      .select(KYSELY_SOURCE_COLUMNS)
      .where("notebook_id", "=", notebookId)
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute(),
    loadActiveSyncOps(db, notebookId),
  ]);
  return rows.map((row) => toSourceDto(row, activeOps.get(row.id) ?? null));
}

export async function getNotebookSource(
  db: Database,
  ownerId: string,
  notebookId: string,
  sourceId: string,
): Promise<SourceDto> {
  await getNotebook(db, ownerId, notebookId);
  if (!isUuid(sourceId)) throw new SourceNotFoundError();
  const row = await db
    .selectFrom("sources")
    .select(KYSELY_SOURCE_COLUMNS)
    .where("notebook_id", "=", notebookId)
    .where("id", "=", sourceId)
    .executeTakeFirst();
  if (!row) throw new SourceNotFoundError();
  const activeOps = await loadActiveSyncOps(db, notebookId);
  return toSourceDto(row, activeOps.get(row.id) ?? null);
}

export type ResolvedSourceMedia =
  | { kind: "ok"; name: string; generation: string; mediaType: string }
  | { kind: "gone" }
  | { kind: "not_found" };

export async function resolveSourceMediaRevision(
  db: Database,
  ownerId: string,
  notebookId: string,
  sourceId: string,
  revision: number,
): Promise<ResolvedSourceMedia> {
  await getNotebook(db, ownerId, notebookId);
  if (!isUuid(sourceId)) return { kind: "not_found" };
  const row = await db
    .selectFrom("sources as s")
    .leftJoin("source_revisions as r", (join) =>
      join
        .onRef("r.notebook_id", "=", "s.notebook_id")
        .onRef("r.source_id", "=", "s.id")
        .on("r.revision", "=", revision),
    )
    .select([
      "s.status",
      "s.active_revision",
      "s.media_type",
      "r.media_object_name",
      "r.media_object_generation",
    ])
    .where("s.notebook_id", "=", notebookId)
    .where("s.id", "=", sourceId)
    .executeTakeFirst();
  if (!row) return { kind: "not_found" };
  if (
    row.status !== "Ready" ||
    row.active_revision !== revision ||
    !row.media_object_name ||
    !row.media_object_generation
  ) {
    return { kind: "gone" };
  }
  return {
    kind: "ok",
    name: row.media_object_name,
    generation: row.media_object_generation,
    mediaType: row.media_type,
  };
}
