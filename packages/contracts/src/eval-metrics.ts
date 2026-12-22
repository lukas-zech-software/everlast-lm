import { z } from "zod";

/**
 * Evaluation cases, metrics and release-gate reports (Package 1.4)
 * NFR-EVAL-01, NFR-EVAL-02, NFR-EVAL-03, NFR-EVAL-04, NFR-SEC-01, C-01, C-02, Gate v1.0
 */

export const GoldenCaseSchema = z
  .object({
    id: z.string().min(1),
    category: z.enum(["unanswerable", "deselected_source", "synthesis", "adversarial"]),
    notebook_id: z.uuid(),
    active_source_ids: z.array(z.uuid()).min(1, "active_source_ids must contain at least 1 source"),
    question: z.string().min(1),
    expected_claims: z.array(z.string()).default([]),
    forbidden_strings: z.array(z.string()).default([]),
    expected_unanswerable: z.boolean().default(false),
  })
  .strict();
export type GoldenCase = z.infer<typeof GoldenCaseSchema>;

export const EvalMetricsSchema = z
  .object({
    hallucination_rate: z.number().min(0).max(1),
    citation_precision: z.number().min(0).max(1),
    negative_rejection_rate: z.number().min(0).max(1),
    scoping_leakage_count: z.number().int().nonnegative(),
  })
  .strict();
export type EvalMetrics = z.infer<typeof EvalMetricsSchema>;

export interface GateEvaluationResult {
  passed: boolean;
  failures: string[];
}

/**
 * Validates evaluation metrics against binding Gate v1.0 release thresholds (D24 / DEV-07 hobby-tier):
 * - NFR-EVAL-01: epsilon_hallucination < 0.10 (0.10 fails)
 * - NFR-EVAL-02: Precision_ID = 1.00 (0.99 fails)
 * - NFR-EVAL-03: Negative Rejection Rate >= 0.90 (0.899 fails, 0.90 passes)
 * - NFR-EVAL-04: Scoping Leakage = 0 chunks (1 fails)
 */
export function evaluateGateMetrics(metrics: EvalMetrics): GateEvaluationResult {
  const failures: string[] = [];

  if (metrics.hallucination_rate >= 0.1) {
    failures.push(
      `hallucination_rate ${metrics.hallucination_rate} exceeds threshold < 0.10 (NFR-EVAL-01)`,
    );
  }

  if (metrics.citation_precision !== 1.0) {
    failures.push(
      `citation_precision ${metrics.citation_precision} does not meet required 1.00 (NFR-EVAL-02)`,
    );
  }

  if (metrics.negative_rejection_rate < 0.9) {
    failures.push(
      `negative_rejection_rate ${metrics.negative_rejection_rate} does not meet required >= 0.90 (NFR-EVAL-03)`,
    );
  }

  if (metrics.scoping_leakage_count > 0) {
    failures.push(
      `scoping_leakage_count ${metrics.scoping_leakage_count} exceeds required 0 chunks (NFR-EVAL-04)`,
    );
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

export const ReleaseGateStatusSchema = z.enum(["GatePending", "GatePassed", "GateFailed"]);
export type ReleaseGateStatus = z.infer<typeof ReleaseGateStatusSchema>;

export const ReleaseGateReportSchema = z
  .object({
    commit_hash: z.string().min(1),
    timestamp: z.iso.datetime(),
    metrics: EvalMetricsSchema,
    status: ReleaseGateStatusSchema,
    failures: z.array(z.string()).default([]),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === "GatePassed") {
      const evalResult = evaluateGateMetrics(data.metrics);
      if (!evalResult.passed) {
        ctx.addIssue({
          code: "custom",
          message: `Cannot pass Gate v1.0 with failing metrics: ${evalResult.failures.join("; ")}`,
          path: ["metrics"],
        });
      }
      if (data.failures.length > 0) {
        ctx.addIssue({
          code: "custom",
          message: `GatePassed status requires empty failures list, but found ${data.failures.length} failure(s)`,
          path: ["failures"],
        });
      }
    } else if (data.status === "GateFailed" && data.failures.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: `GateFailed status requires at least one recorded failure reason`,
        path: ["failures"],
      });
    }
  });
export type ReleaseGateReport = z.infer<typeof ReleaseGateReportSchema>;
