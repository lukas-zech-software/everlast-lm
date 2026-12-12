import type { Selectable } from "kysely";
import { DelegatedConnectionDtoSchema, type DelegatedConnectionDto } from "@everlast-lm/contracts";
import type { DelegatedConnections } from "../generated/db.ts";
import type { Database } from "../kysely.ts";
import { formatTimestamp } from "../workspace/notebook-mappers.ts";

/**
 * Kysely-backed delegated Google Drive connection reads (FR-SI-01, D11, FR-PL-03).
 * Never returns `secret_ref` across the HTTP boundary.
 */

export type KyselyDelegatedConnectionRow = Pick<
  Selectable<DelegatedConnections>,
  "id" | "provider" | "account_label" | "scopes" | "created_at"
>;

export function toDelegatedConnectionDto(
  row: KyselyDelegatedConnectionRow,
): DelegatedConnectionDto {
  return DelegatedConnectionDtoSchema.parse({
    id: row.id,
    provider: row.provider,
    account_label: row.account_label,
    scopes: row.scopes,
    created_at:
      row.created_at instanceof Date ? formatTimestamp(row.created_at) : row.created_at,
  });
}

export async function listDelegatedConnectionsForUser(
  db: Database,
  userId: string,
): Promise<DelegatedConnectionDto[]> {
  const rows = await db
    .selectFrom("delegated_connections")
    .select(["id", "provider", "account_label", "scopes", "created_at"])
    .where("user_id", "=", userId)
    .where("revoked_at", "is", null)
    .orderBy("created_at", "asc")
    .execute();
  return rows.map(toDelegatedConnectionDto);
}
