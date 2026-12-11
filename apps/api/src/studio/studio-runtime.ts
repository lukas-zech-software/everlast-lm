import { InvalidScopeError, type StudioPluginRegistry } from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  createDatabase,
  listAllSnapshotChunks,
  PostgresStudioArtifactRepository,
  requireOwnedNotebook,
  touchNotebookContentModified,
  verifyScopeSnapshot,
  type Pool,
  type StudioArtifactRepository,
} from "@everlast-lm/db";
import {
  createStudioPluginRegistry,
  InlineStudioDispatcher,
  StudioJobRunner,
  type ReportModelClient,
  type StudioAccessVerifier,
  type StudioDispatcher,
} from "@everlast-lm/studio";

/**
 * Inline Studio runtime of the API process (FR-ST-10, C-02, C-03, D12, D13, D16; [018-curation-text-studio] T053).
 * Reports run in the API process (one instance, D16); the worker keeps the durable outbox consumer for the other
 * plugins. Same repository, registry, `C-02` reads and snapshot fence as `createDurableStudioRunner`; the report
 * model is the injected `REPORT_MODEL` port.
 */

export interface InlineStudioRuntime {
  repo: StudioArtifactRepository;
  registry: StudioPluginRegistry;
  dispatcher: StudioDispatcher & { idle: () => Promise<void> };
  access: StudioAccessVerifier;
}

/**
 * Re-verifies the captured snapshot before reads and before publication. Lost notebook ownership is reported as
 * `InvalidScopeError` (job failure `Unauthorized`); a deleted or replaced source as `SourceSnapshotInvalidError`
 * (`SourceChanged`).
 */
export function studioAccessVerifier(pool: Pool): StudioAccessVerifier {
  return {
    async verifySnapshot(ownerId, notebookId, snapshot) {
      try {
        await requireOwnedNotebook(pool, ownerId, notebookId);
      } catch {
        throw new InvalidScopeError("Access to the notebook was revoked");
      }
      await verifyScopeSnapshot(pool, {
        notebook_id: notebookId,
        owner_id: ownerId,
        sources: snapshot,
      });
    },
  };
}

export function createInlineStudioRuntime(
  pool: Pool,
  reportModel: ReportModelClient,
): InlineStudioRuntime {
  const db = createDatabase(pool);
  const repo = new PostgresStudioArtifactRepository(pool);
  const registry = createStudioPluginRegistry({ reportModel });
  const access = studioAccessVerifier(pool);
  const runner = new StudioJobRunner({
    repo,
    registry,
    // D12: every chunk of the captured snapshot is read in keyset pages; the plugin bounds model calls.
    scopedContext: {
      async getScopedContext(notebookId, activeSourceIds, ownerId) {
        if (!ownerId) throw new InvalidScopeError("Notebook is not available");
        return listAllSnapshotChunks(
          pool,
          await captureScopeSnapshot(pool, ownerId, notebookId, activeSourceIds),
        );
      },
    },
    access,
  });
  // A finished or failed job changes the artifact, so it advances the notebook's modified time (FR-WM-02).
  const dispatcher = new InlineStudioDispatcher({
    async run(id: string) {
      const row = await runner.run(id);
      await touchNotebookContentModified(db, row.notebook_id).catch(() => undefined);
      return row;
    },
  });
  return { repo, registry, dispatcher, access };
}
