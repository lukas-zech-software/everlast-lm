import {
  InvalidScopeError,
  type SourceRevisionPair,
  type UnifiedDocumentChunk,
} from "@everlast-lm/contracts";
import {
  buildScopedCorpusLedger,
  captureScopeSnapshot,
  getSnapshotChunksByIds,
  listAllSnapshotChunks,
  streamSnapshotChunks,
  verifyScopeSnapshot,
  type Pool,
} from "@everlast-lm/db";
import type { StudioAccessVerifier, StudioScopedContext } from "@everlast-lm/studio";

/**
 * The inline runner's C-02 reads (NFR-PERF-01, D12, D24; [019-multimodal-analytics] T063; ported from
 * v4.0-legacy apps/api/src/v2/runtime.ts): originals are streamed in keyset pages and cited chunks re-read in
 * bounded groups, so long corpora run as `CachedFullContext` or `ChunkMapReduce`.
 */

const PAGE_SIZE = 16;
const CITED_BYTES_LIMIT = 32_000_000;

/** `access` runs before every read so that lost ownership is reported as such, not as a changed source. */
export function studioScopedContext(pool: Pool, access: StudioAccessVerifier): StudioScopedContext {
  const captured = (ownerId: string, notebookId: string, sources: SourceRevisionPair[]) => ({
    owner_id: ownerId,
    notebook_id: notebookId,
    sources,
  });
  return {
    // D12: every chunk of the captured snapshot is read in keyset pages; the plugin bounds model calls.
    async getScopedContext(notebookId, activeSourceIds, ownerId) {
      if (!ownerId) throw new InvalidScopeError("Notebook is not available");
      return listAllSnapshotChunks(
        pool,
        await captureScopeSnapshot(pool, ownerId, notebookId, activeSourceIds),
      );
    },
    async buildLedger(ownerId, notebookId, sources, tokenizer) {
      await access.verifySnapshot(ownerId, notebookId, sources);
      return buildScopedCorpusLedger(pool, captured(ownerId, notebookId, sources), tokenizer);
    },
    async *streamOriginals(ownerId, notebookId, sources) {
      await access.verifySnapshot(ownerId, notebookId, sources);
      yield* streamSnapshotChunks(pool, captured(ownerId, notebookId, sources), PAGE_SIZE);
    },
    async loadCitedChunks(ownerId, notebookId, sources, ids) {
      await access.verifySnapshot(ownerId, notebookId, sources);
      const snapshot = captured(ownerId, notebookId, sources);
      const chunks: UnifiedDocumentChunk[] = [];
      let bytes = 0;
      for (let offset = 0; offset < ids.length; offset += PAGE_SIZE) {
        await verifyScopeSnapshot(pool, snapshot);
        const page = await getSnapshotChunksByIds(
          pool,
          snapshot,
          ids.slice(offset, offset + PAGE_SIZE),
        );
        for (const chunk of page) {
          bytes += Buffer.byteLength(JSON.stringify(chunk));
          if (bytes > CITED_BYTES_LIMIT) {
            throw new Error("Cited original validation memory capacity exceeded");
          }
          chunks.push(chunk);
        }
      }
      await verifyScopeSnapshot(pool, snapshot);
      return chunks;
    },
  };
}
