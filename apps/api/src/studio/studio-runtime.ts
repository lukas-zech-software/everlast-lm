import {
  InvalidScopeError,
  type GuestQuotaGate,
  type StudioPluginRegistry,
} from "@everlast-lm/contracts";
import {
  type Database,
  PostgresStudioArtifactRepository,
  requireOwnedNotebook,
  touchNotebookContentModified,
  verifyScopeSnapshot,
  type Pool,
  type StudioArtifactRecord,
  type StudioArtifactRepository,
} from "@everlast-lm/db";
import {
  createStudioPluginRegistry,
  InlineStudioDispatcher,
  StudioJobRunner,
  type DataTableModelClient,
  type MindmapModelClient,
  type ReportModelClient,
  type StudioAccessVerifier,
  type StudioContextRuntime,
  type StudioDispatcher,
} from "@everlast-lm/studio";
import type { LearningStudioModels } from "../cloud/tokens.ts";
import { studioScopedContext } from "./scoped-context.ts";

/**
 * Inline Studio runtime of the API process (FR-ST-08/10/18, C-02, C-03, D12, D13, D16; [018-curation-text-studio]
 * T053, [019-multimodal-analytics] T042). Jobs run in the API process (one instance, D16); mindmaps and data tables
 * also get a durable outbox row, so the worker recovers an interrupted attempt. Same repository, registry, `C-02`
 * reads and snapshot fence as `createDurableStudioRunner`; the models are the injected ports.
 */

export interface InlineStudioRuntime {
  repo: StudioArtifactRepository;
  registry: StudioPluginRegistry;
  dispatcher: StudioDispatcher & { idle: () => Promise<void> };
  access: StudioAccessVerifier;
  /** Aborts the attempt if it runs here and records `Cancelled` (C-03). */
  cancel: (artifactId: string) => Promise<StudioArtifactRecord>;
}

export interface InlineStudioModels extends LearningStudioModels {
  /** The Vertex report model also carries the long-context cache (D23). */
  reportModel: ReportModelClient & { contextRuntime?: StudioContextRuntime | undefined };
  mindmapModel: MindmapModelClient;
  dataTableModel: DataTableModelClient;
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
  database: Database,
  models: InlineStudioModels,
  notifyWorker: () => void,
  guestQuota?: GuestQuotaGate,
): InlineStudioRuntime {
  const repo = new PostgresStudioArtifactRepository(pool);
  const registry = createStudioPluginRegistry(models);
  const access = studioAccessVerifier(pool);
  const runner = new StudioJobRunner({
    repo,
    registry,
    scopedContext: studioScopedContext(pool, access),
    // NFR-PERF-01: without a context runtime every job is read as ChunkMapReduce.
    contextRuntime: models.reportModel.contextRuntime,
    access,
    guestQuota,
  });
  // A finished or failed job changes the artifact, so it advances the notebook's modified time (FR-WM-02).
  const inline = new InlineStudioDispatcher({
    async run(id: string) {
      const row = await runner.run(id);
      await touchNotebookContentModified(database, row.notebook_id).catch(() => undefined);
      return row;
    },
  });
  const dispatcher: InlineStudioRuntime["dispatcher"] = {
    enqueue(artifactId, ownerId) {
      notifyWorker();
      return inline.enqueue(artifactId, ownerId);
    },
    idle: () => inline.idle(),
  };
  return { repo, registry, dispatcher, access, cancel: (id) => runner.cancel(id) };
}
