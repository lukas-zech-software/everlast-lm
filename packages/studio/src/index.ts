/**
 * [018-curation-text-studio] T008 — public entrypoint of the shared Studio engine (C-03, FR-ST-10/11, CC-09).
 * Consumed by the backend (inline report runner, suggestions) and the worker (durable outbox runner).
 * Deterministic doubles live in `./testing`; deep imports into `src/**` are not part of the contract.
 */
export { createStudioPluginRegistry, type StudioRegistryOptions } from "./registry.ts";
export {
  StudioJobRunner,
  validateReportPayload,
  validateReportSections,
  type StudioAccessVerifier,
  type StudioJobRunnerDeps,
  type StudioPayloadValidator,
  type StudioScopedContext,
} from "./runner.ts";
export { InlineStudioDispatcher, type StudioDispatcher } from "./dispatcher.ts";
export { createDurableStudioRunner } from "./durable-runner.ts";
export {
  DEFAULT_EVIDENCE_CONCURRENCY,
  processAllOriginalEvidenceBatches,
  verifyEvidenceCoverage,
  type EvidenceBatchLimits,
} from "./evidence.ts";
export { planStudioContext, type StudioContextPlan } from "./context-plan.ts";
export type { StudioContextRuntime } from "./context-cache.ts";
export { ReportGeneratorPlugin } from "./reports/plugin.ts";
export {
  ReportGenerationError,
  type ReportModelClient,
  type ReportSuggestionModel,
} from "./reports/model.ts";
export {
  ReportSuggestionService,
  structuredSuggestionModel,
  SUGGESTIONS_NOT_CONFIGURED,
  type ReportSuggestionClient,
  type SourceGuideProvider,
} from "./reports/suggestions.ts";
export {
  createVertexReportModelFromEnv,
  createVertexStudioContextFromEnv,
  VertexReportModel,
} from "./reports/vertex-model.ts";
export { type BatchLimits } from "./reports/batching.ts";
export { generateMindmap } from "./mindmaps/pipeline.ts";
export { validateMindmapPayload } from "./mindmaps/validation.ts";
export { VertexMindmapModel, type MindmapModelClient } from "./mindmaps/model.ts";
export { generateDataTable } from "./tables/pipeline.ts";
export { validateDataTablePayload } from "./tables/validation.ts";
export { VertexDataTableModel, type DataTableModelClient } from "./tables/model.ts";
export { VertexFlashcardsModel, type FlashcardsModelClient } from "./flashcards/model.ts";
export { VertexQuizModel, type QuizModelClient } from "./quizzes/model.ts";
export {
  VertexLearningOverviewModel,
  type LearningOverviewModelClient,
} from "./learning-overview/model.ts";
export { VertexSlideDeckModel, type SlideDeckModelClient } from "./slides/model.ts";
export { VertexInfographicModel, type InfographicModelClient } from "./infographics/model.ts";
