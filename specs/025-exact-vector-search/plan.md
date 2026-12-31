# Implementation Plan: Exact vector search

**Branch**: `fix/exact-vector-search` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)
**Package Source**: none (correction of released behaviour, technical due diligence finding F6)
**SRS IDs in Scope**: `FR-GC-01`, `C-02`, `NFR-EVAL-04`, `NFR-PERF-01` | **Release Gate**: none. `Gate v4.5` behaviour stays unchanged
**Input**: [spec.md](spec.md)

## Summary

The owner decided on 2026-12-29 to keep exact search. The query itself stays as it is. Only what it never used is removed:

1. Migration `0003` drops `chunks_embedding_hnsw_idx`. The baseline migration is not edited.
2. `retrieveScopedChunks` no longer sets `hnsw.iterative_scan` and `hnsw.ef_search`.
3. `explainScopedRetrieval` in `@everlast-lm/db/testing` explains the statement that `retrieveScopedChunks` really sends. The retrieval evaluation uses it too,
   instead of a query typed again.
4. Decision `D35` in [solution-architecture.md](../../docs/solution-architecture.md) records the reason, the measured time and the size at which to look again.

**Rejected:** changing the query so that it uses the index. An approximate index can miss near chunks when few sources are selected, and exact search is fast
enough at the current size.

## Technical Context

TypeScript on Node.js 26, PostgreSQL 16 with pgvector 0.8. No new dependency, no new service, no change of the database tier.

- **Deployment**: the API runs the migration at startup. Dropping an index needs a short exclusive lock on `chunks`.
- **Going back**: a later migration can create the index again. It is built from data that stays in the table.

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Status | Evidence |
| :-- | :-- | :-- |
| `CC-01` | PASS | Requirements, tests and code cite their IDs. `D35` and the architecture document are corrected |
| `CC-02` | PASS | Failing tests committed first: 2 of 3 failed |
| `CC-03` | PASS | The deterministic evaluation passes. Results do not change |
| `CC-04` | PASS | Ingestion and publication are unchanged |
| `CC-05` | PASS | Deterministic. Shared contracts are unchanged |
| `CC-06` | PASS | One correction on one branch |
| `CC-07` | PASS | `RET-01`..`RET-05` pass unchanged. No data leaves the database |
| `CC-08` | PASS | No new resource or cost. Less memory used |
| `CC-09` | PASS | See below |

## Architecture Boundary Evidence (mandatory; CC-09)

Owner of every row: project owner.

| SRS / contract | Module path | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `C-02`, `NFR-EVAL-04` | `packages/db/src/scoped-context.ts` | Adapter: the only scoped search | `retrieveScopedChunks`, unchanged | unchanged | unchanged | `packages/db/test/scoped-context.integration.test.ts` RET-01..05 |
| `D1`, `D35` | `packages/db/migrations/0003_drop_unused_vector_index.sql` | Schema | none | none | `runMigrations` at API startup | `scoped-retrieval-plan.integration.test.ts` PLAN-01 |
| `NFR-EVAL-04` | `packages/db/src/testing.ts` | Test support: plan of the real statement | `explainScopedRetrieval`, `PlanNode` from `@everlast-lm/db/testing` | tests and `packages/evals` | none | PLAN-02, PLAN-03 |
| `NFR-PERF-01` | `packages/evals/src/retrieval-calibration.ts` | Evaluation | `calibrateScopedRetrieval`, now with the plan as an object | `@everlast-lm/db`, `@everlast-lm/db/testing` | none | `packages/evals/test/retrieval-calibration.test.ts` |

- **Workflow ownership**: unchanged. All SQL stays in `packages/db`.
- **Simple CRUD rationale**: none.
- **Dependency review**: no new package edge. `packages/evals` already uses `@everlast-lm/db/testing`.
- **Legacy exceptions**: none.
- **Check availability**: automated checks and their results are in [validation.md](validation.md).

## Complexity Tracking

None.
