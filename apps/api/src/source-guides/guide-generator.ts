import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import {
  SourceSnapshotInvalidError,
  countCodePoints,
  type SourceGuideStatus,
} from "@everlast-lm/contracts";
import { isGuestLimit } from "@everlast-lm/cloud";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  captureScopeSnapshot,
  getSource,
  listSnapshotChunks,
  verifyScopeSnapshot,
  type Pool,
  type SaveSourceGuideInput,
  type SourceGuideIdentity,
} from "@everlast-lm/db";
import type { StructuredModel, StructuredSourceMaterial } from "../cloud/tokens.ts";
import { countSentences } from "./guide-sentences.ts";

export { countSentences } from "./guide-sentences.ts";

/**
 * Source Guide pipeline (FR-SI-02, C-02, D13, D23, DEV-07, NFR-SEC-01; [018-curation-text-studio] T042), ported
 * from v4.0 `generateSourceGuide`. Deterministic steps around one Flash-Lite structured call:
 * C-02 singleton read of `(source_id, revision)` → `GuidePending` → model call (3 attempts, `100 ms` then `200 ms`,
 * transient errors only) → D13 chunk-ID and limit validation (reject, never truncate) → snapshot re-check →
 * `GuideReady`. After authorization every failure stores `GuideFailed` with a fixed code; upstream text never reaches
 * stored state, responses or logs. A call that does not fit into a guest's tokens stores nothing (FR-GA-05).
 */

export const GUIDE_MAX_WORDS = 350;
export const GUIDE_MAX_TOPICS = 10;
export const GUIDE_SHORT_SOURCE_MAX_TOPICS = 3;
export const GUIDE_TOPIC_MAX_CODE_POINTS = 60;
export const GUIDE_SHORT_SOURCE_WORDS = 50;
export const GUIDE_FAILURE_CODE = "GuideGenerationFailed";
const RETRY_DELAYS_MS = [100, 200] as const;

export interface GuideTarget {
  notebookId: string;
  ownerId: string;
  sourceId: string;
  revision: number;
}

/** C-02 port: the only read path for source content of a guide. */
export interface GuideReader {
  /** Captures the authorized singleton scope `[source_id]` and reads its chunks; throws when not current. */
  read: (target: GuideTarget) => Promise<StructuredSourceMaterial>;
  /** Re-checks that `(source_id, revision)` is still the current Ready revision of an owned notebook. */
  verify: (target: GuideTarget) => Promise<void>;
}

export interface GuideStore {
  save: (guide: SaveSourceGuideInput) => Promise<void>;
  /** Removes the `GuidePending` row of a run that never started (FR-GA-05). */
  dropPending: (guide: SourceGuideIdentity) => Promise<void>;
}

export interface GuidePipelineDeps {
  reader: GuideReader;
  model: StructuredModel;
  store: GuideStore;
  sleep?: ((ms: number) => Promise<void>) | undefined;
  isTransient?: ((err: unknown) => boolean) | undefined;
  now?: (() => Date) | undefined;
}

export interface GuidePipelineInput extends GuideTarget {
  outputLanguage: string;
  /** Observed `Ready` transition; guide latency is measured from here (Gate v2.0 #1). */
  readyAt?: string | undefined;
}

export interface GuideOutcome {
  status: SourceGuideStatus;
}

class GuideRejectedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "GuideRejectedError";
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Model adapters mark retryable upstream failures (429, 5xx, timeouts) with `transient: true`. */
export function isTransientModelError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "transient" in err && err.transient === true);
}

const countWords = (text: string) => text.trim().split(/\s+/u).filter(Boolean).length;

/** D13 / DEV-07: limits are validated, never repaired by truncation. */
export function validateGuide(
  generated: { summary_md: string; key_topics: string[]; supporting_chunk_ids: string[] },
  source: StructuredSourceMaterial,
  wordCount: number,
): { summary_md: string; key_topics: string[]; supporting_chunk_ids: string[] } {
  const summary = generated.summary_md.trim();
  const topics = generated.key_topics.map((t) => t.trim());
  const allowed = new Set(source.chunks.map((c) => c.chunk_id));
  if (generated.supporting_chunk_ids.length === 0)
    throw new GuideRejectedError("Guide has no supporting chunks");
  if (generated.supporting_chunk_ids.some((id) => !allowed.has(id)))
    throw new GuideRejectedError("Guide cites a chunk outside the source revision");
  if (summary.length === 0) throw new GuideRejectedError("Guide summary is empty");
  if (countWords(summary) > GUIDE_MAX_WORDS) throw new GuideRejectedError("Guide summary too long");
  const short = wordCount < GUIDE_SHORT_SOURCE_WORDS;
  const maxTopics = short ? GUIDE_SHORT_SOURCE_MAX_TOPICS : GUIDE_MAX_TOPICS;
  if (topics.length < 1 || topics.length > maxTopics)
    throw new GuideRejectedError("Guide topic count out of range");
  if (topics.some((t) => t.length === 0 || countCodePoints(t) > GUIDE_TOPIC_MAX_CODE_POINTS))
    throw new GuideRejectedError("Guide topic length out of range");
  if (short && countSentences(summary) !== 1)
    throw new GuideRejectedError("Short-source guide must be one sentence");
  return {
    summary_md: summary,
    key_topics: topics,
    supporting_chunk_ids: [...new Set(generated.supporting_chunk_ids)],
  };
}

async function generateWithRetry(
  deps: GuidePipelineDeps,
  source: StructuredSourceMaterial,
  outputLanguage: string,
): ReturnType<StructuredModel["generateSourceGuide"]> {
  const sleep = deps.sleep ?? defaultSleep;
  const isTransient = deps.isTransient ?? isTransientModelError;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await deps.model.generateSourceGuide({ source, output_language: outputLanguage });
    } catch (err) {
      const delay = RETRY_DELAYS_MS[attempt];
      if (!isTransient(err) || delay === undefined) throw err;
      await sleep(delay);
    }
  }
}

export async function runGuidePipeline(
  deps: GuidePipelineDeps,
  input: GuidePipelineInput,
): Promise<GuideOutcome> {
  const identity = {
    notebook_id: input.notebookId,
    source_id: input.sourceId,
    revision: input.revision,
    output_language: input.outputLanguage,
    ready_at: input.readyAt ?? null,
  };
  // Unauthorized or no-longer-current scopes store nothing (C-02): the read throws before any write.
  const source = await deps.reader.read(input);
  if (source.source_id !== input.sourceId || source.revision !== input.revision) {
    throw new SourceSnapshotInvalidError("Source snapshot is not current and authorized");
  }
  if (source.chunks.some((c) => c.source_id !== input.sourceId || c.revision !== input.revision)) {
    throw new SourceSnapshotInvalidError(
      "Source reader returned chunks outside the requested revision",
    );
  }
  await deps.store.save({ ...identity, status: "GuidePending" });
  try {
    const wordCount = source.word_count || countWords(source.chunks.map((c) => c.text).join("\n"));
    const generated = await runWithTelemetryContext(
      { feature: "source_guide", notebookId: input.notebookId, userId: input.ownerId },
      () => generateWithRetry(deps, source, input.outputLanguage),
    );
    const valid = validateGuide(generated, source, wordCount);
    await deps.reader.verify(input);
    await deps.store.save({
      ...identity,
      status: "GuideReady",
      ...valid,
      source_word_count: wordCount,
      generated_at: (deps.now?.() ?? new Date()).toISOString(),
    });
    return { status: "GuideReady" };
  } catch (err) {
    if (isGuestLimit(err)) {
      // Nothing failed: the call did not fit into a guest's tokens. The next open or Ready dispatch tries again.
      await deps.store.dropPending(identity);
      throw err;
    }
    // NFR-SEC-01: names and stack frames only; model and source text never reach the log.
    logFailure(
      "source_guide.generate",
      { notebook_id: input.notebookId, source_id: input.sourceId, revision: input.revision },
      err,
      "WARNING",
      { messages: "none" },
    );
    await deps.store.save({ ...identity, status: "GuideFailed", failure_code: GUIDE_FAILURE_CODE });
    return { status: "GuideFailed" };
  }
}

/** PostgreSQL C-02 reader: singleton snapshot capture, bounded chunk read and re-verification. */
export function createGuideReader(pool: Pool): GuideReader {
  return {
    async read(target) {
      const snapshot = await captureScopeSnapshot(pool, target.ownerId, target.notebookId, [
        target.sourceId,
      ]);
      const pair = snapshot.sources[0];
      if (snapshot.sources.length !== 1 || pair?.revision !== target.revision) {
        throw new SourceSnapshotInvalidError("Requested source revision is not current");
      }
      const [chunks, source] = await Promise.all([
        listSnapshotChunks(pool, snapshot),
        getSource(pool, target.ownerId, target.notebookId, target.sourceId),
      ]);
      return {
        source_id: target.sourceId,
        revision: target.revision,
        title: source.title,
        word_count: source.word_count ?? 0,
        chunks: chunks.map((c) => ({
          chunk_id: c.chunk_id,
          text: c.text,
          source_id: c.source_id,
          revision: c.revision,
        })),
      };
    },
    async verify(target) {
      await verifyScopeSnapshot(pool, {
        notebook_id: target.notebookId,
        owner_id: target.ownerId,
        sources: [{ source_id: target.sourceId, revision: target.revision }],
      });
    },
  };
}
