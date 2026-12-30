import { InvalidScopeError, type GuestQuotaGate } from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  createDatabase,
  listAllSnapshotChunks,
  PostgresStudioArtifactRepository,
  touchNotebookContentModified,
  verifyScopeSnapshot,
  type Pool,
} from "@everlast-lm/db";
import { createStudioPluginRegistry, type StudioRegistryOptions } from "./registry.ts";
import { StudioJobRunner } from "./runner.ts";

/**
 * [011-studio-mindmaps-data-tables] PR #161 review — the worker's own consumer of the durable `studio` outbox
 * (FR-ST-08/18, C-02/C-03; FR-017, SC-011). Same repository, registry, C-02 reads and snapshot fence as the API's
 * inline runner, so a mindmap/data_table attempt whose API process died is recovered on the same attempt.
 * [018-curation-text-studio] T009: explicit pool only — the owner is the artifact's captured `owner_id` and the
 * notebook modification time is written through the pool (no ambient v2 store selection).
 */
export interface DurableStudioRunnerOptions extends StudioRegistryOptions {
  guestQuota?: GuestQuotaGate | undefined;
}

export function createDurableStudioRunner(
  pool: Pool,
  options: DurableStudioRunnerOptions = {},
): Pick<StudioJobRunner, "run" | "failExhausted"> {
  const db = createDatabase(pool);
  const runner = new StudioJobRunner({
    repo: new PostgresStudioArtifactRepository(pool),
    registry: createStudioPluginRegistry(options),
    scopedContext: {
      async getScopedContext(notebookId, activeSourceIds, ownerId) {
        if (!ownerId) throw new InvalidScopeError("Notebook is not available");
        return listAllSnapshotChunks(
          pool,
          await captureScopeSnapshot(pool, ownerId, notebookId, activeSourceIds),
        );
      },
    },
    access: {
      async verifySnapshot(ownerId, notebookId, snapshot) {
        await verifyScopeSnapshot(pool, {
          notebook_id: notebookId,
          owner_id: ownerId,
          sources: snapshot,
        });
      },
    },
    guestQuota: options.guestQuota,
  });
  return {
    failExhausted: (id) => runner.failExhausted(id),
    async run(id: string) {
      const row = await runner.run(id);
      await touchNotebookContentModified(db, row.notebook_id).catch(() => undefined);
      return row;
    },
  };
}
