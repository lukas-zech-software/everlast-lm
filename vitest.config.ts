import { defineConfig } from "vitest/config";

/**
 * Vitest projects (Constitution II, SC-CADENCE):
 * - unit: pure logic, no external services.
 * - integration: real PostgreSQL 16 + pgvector via TEST_DATABASE_URL (fails with UNAVAILABLE when unset).
 * - web: Next.js frontend components and client code in jsdom (FR-PL-02, specs/016).
 * Playwright journeys (*.spec.ts) run separately via `pnpm test:e2e`.
 */
const UNIT = [
  // Package 4.5.1 (specs/016): shared API contracts.
  "packages/contracts/test/api-contracts.test.ts",
  // Package 4.5.3 (specs/018): curation HTTP contracts.
  "packages/contracts/test/curation.test.ts",
  "apps/api/test/config.test.ts",
  "apps/api/test/error-envelope.test.ts",
  "apps/api/test/module-coverage.test.ts",
  "apps/api/test/notebooks.service.test.ts",
  "apps/api/test/endpoint-types.test.ts",
  "apps/api/test/source-guides/guide-generator.test.ts",
  "apps/api/test/source-guides/guide-admission-config.test.ts",
  "packages/evals/test/v3-scale-runner.test.ts",
  "packages/studio/test/studio-context-session.test.ts",
  "packages/studio/test/studio-context-vertex.test.ts",
  "packages/evals/test/latency.test.ts",
  "packages/evals/test/v3-scale-client.test.ts",
  "packages/cloud/test/ocr.test.ts",
  // Grill remediation (failure visibility): pure logging, error-cause and config tests.
  "packages/cloud/test/log.test.ts",
  "packages/cloud/test/structured-generation.test.ts",
  "apps/render/test/render-failure-log.test.ts",
  "apps/worker/test/poll-interval.test.ts",
  "packages/evals/test/release-v1.boundaries.test.ts",
  "packages/evals/test/response-length.test.ts",
  // Package 3.2 (specs/010 T003): pure sandbox adapter/manifest/output/model tests (no database, no provider).
  "packages/evals/test/code-execution-performance.test.ts",
  "packages/evals/test/code-execution-collector.test.ts",
  "packages/evals/test/code-execution-collection-cli.test.ts",
  // Package 3.3 (specs/011 T003): pure mindmap/table pipeline, viewer layout, eval and performance aggregation tests.
  "packages/evals/test/studio-collector.test.ts",
  "packages/studio/test/mindmap.test.ts",
  "packages/studio/test/studio-evidence.test.ts",
  "packages/studio/test/data-table.test.ts",
  "packages/evals/test/studio-structure.eval.test.ts",
  "packages/evals/test/studio-structure-performance.test.ts",
  // Package 3.4 (specs/012): unit tests for context plan, cache lifecycle and reduction.
  "packages/studio/test/studio-context-cache.test.ts",
  "packages/studio/test/studio-context-plan.test.ts",
  "packages/studio/test/studio-reduction.test.ts",
  // Package 4.1 (specs/014 T002): pure active learning pipeline, semantic quiz grader, web viewer, and eval tests.
  "packages/studio/test/flashcards.test.ts",
  "packages/studio/test/quiz.test.ts",
  "packages/studio/test/learning-overview.test.ts",
  "packages/evals/test/studio-active-learning.eval.test.ts",
  // Package 4.2 (specs/015 T002): pure slide deck/infographic pipeline, PPTX/PDF/SVG export, web viewer, and eval tests.
  "packages/studio/test/slide-deck.test.ts",
  "packages/studio/test/infographic.test.ts",
  "packages/evals/test/studio-v4.eval.test.ts",
  // Package 4.5.2 (specs/017 T044): pure chat pipeline, cloud config/module, and eval unit tests.
  "apps/api/test/chat-verifier.test.ts",
  "apps/api/test/chat-context-scope.test.ts",
  "apps/api/test/chat-sanitize.test.ts",
  "apps/api/test/chat-routing.test.ts",
  "apps/api/test/http-failure.test.ts",
  "apps/api/test/chat-session-cleanup.test.ts",
  "apps/api/test/cloud-module.test.ts",
  "packages/evals/test/release-v1.test.ts",
  // PR #230 review: embedding truncation policy (FR-GC-01).
  "packages/cloud/test/embeddings.test.ts",
  // Package 4.5.7 (specs/021 T002, T019): telemetry package and harness tests (no database, no network; NFR-OBS-01..05).
  "packages/telemetry/test/**/*.test.ts",
  "packages/testkit/test/telemetry-harness.test.ts",
  "apps/api/test/telemetry/nest-logger.test.ts",
  "apps/render/test/render-trace-log.test.ts",
  "packages/cloud/test/genai-telemetry.test.ts",
  "packages/studio/test/vertex-model-telemetry.test.ts",
  "packages/studio/test/runner-usage.test.ts",
  // Package 4.5.8 (specs/022): guest invitation contracts, token/config, and cloud lifecycle unit tests.
  "packages/contracts/test/guest.test.ts",
  "apps/api/test/guest-token-config.test.ts",
  "packages/cloud/test/sql-lifecycle.test.ts",
  "packages/cloud/test/guest-gate-storage.test.ts",
];

/**
 * [021-observability-telemetry] T085 — development content mode (DEV-10, D29, FR-036–FR-041): these files run with
 * `EVERLAST_TELEMETRY_CONTENT=full`, which `@everlast-lm/telemetry` reads once when it loads. Every other project
 * keeps the default `redacted` and proves that behaviour unchanged (SC-010).
 */
const UNIT_FULL = ["**/*.full.test.ts"];
const UNIT_FULL_EXCLUDE = ["**/*.full.test.ts", "**/node_modules/**", "**/dist/**"];

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    passWithNoTests: false,
    projects: [
      { extends: true, test: { name: "unit", include: UNIT, exclude: UNIT_FULL_EXCLUDE } },
      {
        extends: true,
        test: {
          name: "unit-full",
          include: UNIT_FULL,
          exclude: ["apps/web/**", "**/node_modules/**", "**/dist/**"],
          env: { EVERLAST_TELEMETRY_CONTENT: "full" },
        },
      },
      {
        extends: true,
        test: {
          name: "web",
          include: ["apps/web/test/**/*.test.{ts,tsx}"],
          environment: "jsdom",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
          exclude: [...UNIT, ...UNIT_FULL_EXCLUDE, "apps/web/**"],
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
