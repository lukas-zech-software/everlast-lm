import { formatDisplayTime, NOTE_SOURCE_MEDIA_TYPE } from "@everlast-lm/contracts";
import type {
  InitSourceUploadResult,
  InspectorContentDto,
  SourceDto,
  SourceStatus,
} from "@everlast-lm/contracts";
import type { ApiClient } from "../../lib/api/client.ts";

/**
 * Pure session-selection, inspector reuse, and upload helpers for `WorkspacePage`
 * (FR-SI-01, FR-SI-03, FR-SI-04, FR-WM-07).
 */

export function resolveCachedInspectorContent(
  cache: Map<string, InspectorContentDto>,
  sources: readonly SourceDto[],
  sourceId: string,
  chunkId?: string,
): InspectorContentDto | null {
  const source = sources.find((s) => s.id === sourceId);
  if (source?.status !== "Ready" || source.revision === null) return null;
  const cached = cache.get(`${sourceId}:${String(source.revision)}`);
  if (!cached) return null;
  if (!chunkId) return { ...cached, highlight: null };
  const chunk = cached.chunks.find((c) => c.chunk_id === chunkId);
  if (!chunk) return null;
  const { locator } = chunk;
  if ("page_number" in locator) {
    const { page_number, start_offset, end_offset } = locator;
    return { ...cached, highlight: { chunk_id: chunkId, page_number, start_offset, end_offset } };
  }
  if ("start_ms" in locator) {
    const { start_ms, end_ms } = locator;
    const page = cached.pages.find(
      (p) =>
        p.start_ms !== undefined &&
        p.end_ms !== undefined &&
        p.start_ms <= start_ms &&
        start_ms < p.end_ms,
    );
    if (!page) return null;
    return {
      ...cached,
      highlight: {
        chunk_id: chunkId,
        page_number: page.page_number,
        start_ms,
        end_ms,
        display_time: formatDisplayTime(start_ms),
      },
    };
  }
  const { selector, start_offset, end_offset } = locator;
  const page = cached.pages.find((p) => p.dom_selector === selector);
  return page
    ? {
        ...cached,
        highlight: {
          chunk_id: chunkId,
          page_number: page.page_number,
          selector,
          start_offset,
          end_offset,
        },
      }
    : null;
}

export function pruneInspectorCache(
  cache: Map<string, InspectorContentDto>,
  sources: readonly SourceDto[],
): void {
  const validKeys = new Set(
    sources
      .filter((s) => s.status === "Ready" && s.revision !== null)
      .map((s) => `${s.id}:${String(s.revision)}`),
  );
  for (const key of cache.keys()) {
    if (!validKeys.has(key)) {
      cache.delete(key);
    }
  }
}

const ACTIVE_SOURCES_PREFIX = "everlast.activeSources.";

export function loadSessionSelection(notebookId: string): string[] | null {
  try {
    const raw = globalThis.sessionStorage.getItem(`${ACTIVE_SOURCES_PREFIX}${notebookId}`);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
      return null;
    }
    return parsed as string[];
  } catch {
    return null;
  }
}

export function saveSessionSelection(notebookId: string, activeIds: readonly string[]): void {
  try {
    globalThis.sessionStorage.setItem(
      `${ACTIVE_SOURCES_PREFIX}${notebookId}`,
      JSON.stringify([...activeIds]),
    );
  } catch {
    // Session persistence is best-effort.
  }
}

export function reconcileActiveSources(options: {
  notebookId: string;
  sources: readonly SourceDto[];
  initialized: boolean;
  knownStatuses: Map<string, SourceStatus>;
  currentActiveIds: readonly string[];
}): string[] {
  const { notebookId, sources, initialized, knownStatuses, currentActiveIds } = options;
  const readyIds = sources.filter((s) => s.status === "Ready").map((s) => s.id);
  const readySet = new Set(readyIds);

  let nextActive: string[];
  if (initialized) {
    const kept = currentActiveIds.filter((id) => readySet.has(id));
    const keptSet = new Set(kept);
    const newlyReady = sources
      .filter(
        (s) =>
          s.status === "Ready" &&
          s.media_type !== NOTE_SOURCE_MEDIA_TYPE &&
          knownStatuses.get(s.id) !== "Ready",
      )
      .map((s) => s.id)
      .filter((id) => !keptSet.has(id));
    nextActive = [...kept, ...newlyReady];
  } else {
    const stored = loadSessionSelection(notebookId);
    nextActive = stored ? stored.filter((id) => readySet.has(id)) : readyIds;
  }

  knownStatuses.clear();
  for (const s of sources) {
    knownStatuses.set(s.id, s.status);
  }
  saveSessionSelection(notebookId, nextActive);
  return nextActive;
}

export async function uploadFilesBatch(options: {
  api: ApiClient;
  notebookId: string;
  files: readonly File[];
  onRejected: (message: string) => void;
  onAfterAdmit: () => Promise<void>;
  onError: (err: unknown) => void;
}): Promise<void> {
  const { api, notebookId, files, onRejected, onAfterAdmit, onError } = options;
  const requestFiles = files.map((file) => ({
    attempt_id: globalThis.crypto.randomUUID(),
    file_name: file.name,
    declared_bytes: file.size,
  }));
  const initRes = await api.call("initSourceUploads", {
    params: { notebookId },
    body: { files: requestFiles },
  });

  const uploadJobs: Array<{ file: File; item: InitSourceUploadResult }> = [];
  for (const [index, item] of initRes.items.entries()) {
    if (!item.admitted) {
      if (item.error) onRejected(item.error.message);
      continue;
    }
    const file = files[index];
    if (file && item.source && item.upload) {
      uploadJobs.push({ file, item });
    }
  }

  await onAfterAdmit();

  await Promise.all(
    uploadJobs.map(async ({ file, item }) => {
      if (!item.upload || !item.source) return;
      try {
        await api.uploadFile(item.upload.url, item.upload.headers, file);
        await api.call("completeSourceUpload", {
          params: { notebookId, sourceId: item.source.id },
          body: { attempt_id: item.attempt_id },
        });
      } catch (err) {
        onError(err);
      }
    }),
  );
}
