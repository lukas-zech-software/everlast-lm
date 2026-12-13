/**
 * TEST-ONLY frame-budget aggregation ([019-multimodal-analytics] T041; ported from v4.0-legacy
 * apps/web/src/studio/mindmap-viewer.ts): P95 <= 33.3 ms (DEV-07) over 120-node pan/zoom/expand/collapse.
 */

export const MINDMAP_FRAME_BUDGET_MS = 33.3;
export const MINDMAP_MIN_FRAME_SAMPLES = 20;

export interface MindmapFrameSample {
  frame_index: number;
  operation: "pan" | "zoom" | "expand" | "collapse";
  node_count: number;
  rendered_nodes_before?: number;
  rendered_nodes_after?: number;
  duration_ms: number;
  dropped: boolean;
}

export interface MindmapFrameReport {
  sample_count: number;
  p95_frame_ms: number;
  max_frame_ms: number;
  estimated_fps: number;
  budget_ms: number;
  passed: boolean;
  samples: MindmapFrameSample[];
}

const VALID_FRAME_OPERATIONS = new Set<string>(["pan", "zoom", "expand", "collapse"]);

function validateMindmapFrameSample(
  sample: MindmapFrameSample,
  identities: Set<number>,
  operations: Set<string>,
): void {
  if (
    !Number.isInteger(sample.frame_index) ||
    sample.frame_index < 1 ||
    identities.has(sample.frame_index)
  ) {
    throw new Error("Expected unique positive frame indices; duplicate index");
  }
  identities.add(sample.frame_index);
  if (sample.node_count !== 120) {
    throw new Error("The declared viewer benchmark requires 120 nodes");
  }
  if (!VALID_FRAME_OPERATIONS.has(sample.operation)) {
    throw new Error("Invalid frame operation");
  }
  operations.add(sample.operation);
  if (
    !Number.isFinite(sample.duration_ms) ||
    sample.duration_ms < 0 ||
    typeof sample.dropped !== "boolean"
  ) {
    throw new Error("Invalid frame duration or dropped flag");
  }
}

export function evaluateMindmapFrameSamples(
  samples: readonly MindmapFrameSample[],
  budgetMs = MINDMAP_FRAME_BUDGET_MS,
): MindmapFrameReport {
  if (samples.length < MINDMAP_MIN_FRAME_SAMPLES) {
    throw new Error(
      `Mindmap frame benchmark requires at least ${MINDMAP_MIN_FRAME_SAMPLES} frame samples (received ${samples.length}).`,
    );
  }
  if (!Number.isFinite(budgetMs) || budgetMs <= 0) throw new Error("Invalid frame budget");
  const identities = new Set<number>();
  const operations = new Set<string>();
  for (const sample of samples) {
    validateMindmapFrameSample(sample, identities, operations);
  }
  if (operations.size !== 4) throw new Error("Frame population must include all four operations");
  const durations = samples.map((s) =>
    !Number.isFinite(s.duration_ms) || s.duration_ms < 0 ? Number.POSITIVE_INFINITY : s.duration_ms,
  );
  const sorted = [...durations].sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * sorted.length);
  const p95 = sorted[rank - 1] ?? Number.POSITIVE_INFINITY;
  const max = sorted.at(-1) ?? Number.POSITIVE_INFINITY;
  const fps = p95 > 0 && Number.isFinite(p95) ? Math.min(60, Math.round(1000 / p95)) : 0;
  return {
    sample_count: samples.length,
    p95_frame_ms: p95,
    max_frame_ms: max,
    estimated_fps: p95 <= budgetMs ? 60 : fps,
    budget_ms: budgetMs,
    passed: Number.isFinite(p95) && p95 <= budgetMs && !samples.some((s) => s.dropped),
    samples: [...samples],
  };
}
