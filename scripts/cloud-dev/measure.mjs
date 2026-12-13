/** [020-active-learning-cutover] T037 — Gate v4.5 latency limits and verdicts (NFR-PERF-01, DEV-07, D24). */

/** P95 limits of SRS §5.4 Gate v4.5 (b), in milliseconds. */
export const LATENCY_LIMITS_MS = Object.freeze({
  chat_ttft: 10_000,
  source_guide: 30_000,
  report: 60_000,
  asr: 120_000,
  sandbox_status: 10_000,
  sandbox_execution: 15_000,
  mindmap: 60_000,
});

export const MIN_SAMPLES = 5;

/** Nearest-rank P95: with five samples it is the slowest one. */
export function p95(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

export function latencyResult(item, samples) {
  const limit = LATENCY_LIMITS_MS[item];
  const name = `latency ${item} <= ${limit / 1000} s`;
  if (samples.length < MIN_SAMPLES) {
    return { name, status: "UNAVAILABLE", detail: `${samples.length} of ${MIN_SAMPLES} samples` };
  }
  const value = Math.round(p95(samples));
  return {
    name,
    status: value <= limit ? "PASS" : "FAIL",
    detail: `P95 ${value} ms, N=${samples.length}`,
  };
}

/** 1: something failed; 2: a gate check did not run; 0 otherwise. Manual checks are listed, not judged. */
export function exitCodeFor(results) {
  if (results.some((r) => r.status === "FAIL")) return 1;
  return results.some((r) => r.status === "UNAVAILABLE" && !r.optional) ? 2 : 0;
}
