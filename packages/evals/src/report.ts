/**
 * Scale benchmark report aggregation (NFR-PERF-01, D27). Gate v1.0 report generation was removed with the v4.0 eval
 * runner in package 4.5.1 (DEV-08) and returns with the rebuilt eval CLI.
 */
import type { BenchmarkObservation } from "@everlast-lm/contracts";
import { aggregateScaleLatency, aggregateScaleConcurrency } from "./latency.ts";

export interface ScaleBenchmarkReport {
  evidence_kind: "aggregation-diagnostic" | "imported-diagnostic" | "ordinary-api-collected";
  release_eligible: false;
  schema: "everlast.scale-v3-report/1";
  benchmark_id: string;
  manifest_hash: string;
  timestamp: string;
  result: "PASS" | "FAIL" | "UNAVAILABLE";
  core: ReturnType<typeof aggregateScaleLatency>;
  concurrency?: ReturnType<typeof aggregateScaleConcurrency> | null;
  restart?: {
    ready_guides_survived: boolean;
    orphaned_pending_regenerated: boolean;
    interrupted_reports_failed_explicit_retry: boolean;
  } | null;
}

export function buildScaleBenchmarkReport(input: {
  evidence_kind?: ScaleBenchmarkReport["evidence_kind"];
  benchmark_id: string;
  manifest_hash: string;
  coreObservations: readonly BenchmarkObservation[];
  concurrencyObservations?: readonly BenchmarkObservation[] | undefined;
  restartEvidence?:
    | {
        ready_guides_survived: boolean;
        orphaned_pending_regenerated: boolean;
        interrupted_reports_failed_explicit_retry: boolean;
      }
    | undefined;
}): ScaleBenchmarkReport {
  if (input.coreObservations.some((o) => o.manifest_hash !== input.manifest_hash))
    throw new Error("Observation/report manifest mismatch");
  const core = aggregateScaleLatency(input.coreObservations);
  const concurrency = input.concurrencyObservations
    ? aggregateScaleConcurrency(input.concurrencyObservations)
    : null;
  let result: "PASS" | "FAIL" | "UNAVAILABLE" = "PASS";
  if (core.result === "FAIL" || concurrency?.result === "FAIL") result = "FAIL";
  else if (core.result === "UNAVAILABLE" || concurrency?.result === "UNAVAILABLE")
    result = "UNAVAILABLE";
  return {
    schema: "everlast.scale-v3-report/1",
    evidence_kind: input.evidence_kind ?? "aggregation-diagnostic",
    release_eligible: false,
    benchmark_id: input.benchmark_id,
    manifest_hash: input.manifest_hash,
    timestamp: new Date().toISOString(),
    result,
    core,
    concurrency,
    restart: input.restartEvidence ?? null,
  };
}
