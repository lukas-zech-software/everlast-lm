/**
 * [018-curation-text-studio] T008 — deterministic Studio doubles for harnesses and tests only
 * (`packages/evals`, `scripts/serve-api.mjs`, package tests; NFR-EVAL-02, C-03). Never imported by production code.
 */
export { DeterministicReportModel } from "./reports/deterministic-model.ts";
export { DeterministicMindmapModel } from "./mindmaps/model.ts";
export { DeterministicDataTableModel } from "./tables/model.ts";
export { DeterministicFlashcardsModel } from "./flashcards/model.ts";
export { DeterministicQuizModel } from "./quizzes/model.ts";
export { DeterministicLearningOverviewModel } from "./learning-overview/model.ts";
export { DeterministicSlideDeckModel } from "./slides/model.ts";
export { DeterministicInfographicModel } from "./infographics/model.ts";
