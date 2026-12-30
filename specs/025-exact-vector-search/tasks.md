# Tasks: Exact vector search

**Input**: [spec.md](spec.md), [plan.md](plan.md) (`CC-01`..`CC-09`)
**SRS IDs in Scope**: `FR-GC-01`, `C-02`, `NFR-EVAL-04`, `NFR-PERF-01`

## Phase 1: User Story 1 - Search finds the nearest passages in the selected sources (Priority: P1)

### Tests for User Story 1

- [x] T001 [US1] Failing tests for the schema, the settings and the plan of the real statement (`C-02`, `NFR-EVAL-04`) in `packages/db/test/scoped-retrieval-plan.integration.test.ts`, with `explainScopedRetrieval` in `packages/db/src/testing.ts`

### Implementation for User Story 1

- [x] T002 [US1] Drop the unused index (`C-02`) in `packages/db/migrations/0003_drop_unused_vector_index.sql`
- [x] T003 [US1] Remove the two unused settings (`C-02`) in `packages/db/src/scoped-context.ts`
- [x] T004 [US1] Explain the real statement in the evaluation (`NFR-EVAL-04`) in `packages/evals/src/retrieval-calibration.ts`
- [x] T005 [US1] Correct the architecture document and add `D35` (`NFR-PERF-01`) in `docs/solution-architecture.md`, and the comments in `infra/`

## Phase 2: Checks

- [x] T006 Boundary review of the final diff and all local checks (`CC-09`, `NFR-EVAL-04`), recorded in [validation.md](validation.md)
