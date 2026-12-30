# Implementation Plan: Retry limit for crashing jobs

**Branch**: `fix/job-retry-limit` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)
**Package Source**: none (fix of released behaviour, technical due diligence finding F7)
**SRS IDs in Scope**: `FR-WM-01`, `FR-WM-04`, `FR-SI-01`, `FR-SI-05`, `FR-ST-10`, `C-03`, `NFR-SEC-01`, `NFR-OBS-01` | **Release Gate**: none. `Gate v4.5` behaviour stays unchanged
**Input**: [spec.md](spec.md)

## Summary

A crash is only visible when the job comes back. So the limit is checked when a job is claimed, not only when a failure is reported.

1. `claimDueJobs` still returns a job past the limit and says whether its last attempt reported a result (`reclaimed`).
2. `drainJobs` does not run such a job. It calls the give-up handler of its kind, and then marks the job `Dead` with `AttemptsExhausted`.
3. The same step runs when the eighth attempt reports an unexpected error, because that also left the source in `Processing`.

| Kind | Give-up handler | What the user sees |
| :-- | :-- | :-- |
| `ingest` | `failExhaustedIngest` | Source `Failed` with "Processing failed", stored files removed |
| `sync` | `failExhaustedSync` | Sync error, previous Ready revision unchanged |
| `studio` | `StudioJobRunner.failExhausted` | Artifact `Failed`, Retry works |
| `cleanup` | None | Not visible. Tried about once an hour until it succeeds (owner's decision, 2026-12-29) |

**Rejected:** marking the row `Dead` in the claim query. It stops the loop but leaves the source in `Processing`.

## Technical Context

TypeScript on Node.js 26, PostgreSQL 16. No migration, no new dependency, no new service. Tests run with Vitest against PostgreSQL.

- **Leases:** the give-up handlers claim the source operation or artifact first. A live lease makes the claim fail, and the job waits 30 seconds. This gives the
  attempt back, so waiting does not count.
- **Uploads** have no lease. If the eighth attempt is still running after 300 seconds, the source becomes `Failed`. The late result is refused, because only a
  `Processing` source can be published.
- **Running alone:** jobs with two used attempts are claimed one at a time, after all other due jobs. After a longer outage, such jobs are therefore worked off one
  by one.
- **Errors while giving up:** the job stays claimed and becomes due again after 300 seconds. All give-up handlers can be repeated.

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Status | Evidence |
| :-- | :-- | :-- |
| `CC-01` | PASS | Requirements, tests and code cite their SRS IDs. No requirement card changes, because none allows endless retries |
| `CC-02` | PASS | Failing tests committed first: 13 of 16 failed |
| `CC-03` | N/A | No source content is read. Giving a job up never opens the document |
| `CC-04` | PASS | Publication and its fence are unchanged |
| `CC-05` | PASS | Deterministic. Shared contracts are unchanged |
| `CC-06` | PASS | One fix on one branch |
| `CC-07` | PASS | Deleted notebooks are always purged. Logs contain IDs and codes only |
| `CC-08` | PASS | No new resource or cost |
| `CC-09` | PASS | See below |

## Architecture Boundary Evidence (mandatory; CC-09)

Owner of every row: project owner.

| SRS / contract | Module path | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `FR-WM-01`, `FR-WM-04` | `packages/db/src/jobs.ts` | Adapter: claim, failure and due time in SQL | `claimDueJobs`, `failJob` (now returns the status), `JobRecord.reclaimed` | `apps/worker` | none | `apps/worker/test/job-retry-limit.test.ts` LIMIT, CLEANUP, ALONE |
| `FR-WM-01`, `NFR-OBS-01` | `apps/worker/src/jobs.ts` | Workflow: attempt, limit, giving up, error log | `GiveUpHandler`, `ATTEMPTS_EXHAUSTED` inside the worker | `@everlast-lm/{db,cloud,telemetry}` | `apps/worker/src/server.ts` | Same file, all cases |
| `FR-SI-01`, `FR-SI-05` | `apps/worker/src/ingestion/{pipeline,sync}.ts` | Workflow: terminal state of a source or re-sync | `failExhaustedIngest`, `failExhaustedSync` | `@everlast-lm/{db,cloud}` | `apps/worker/src/server.ts` | GIVEUP-01, 02, 03, 05, 07, 08 |
| `FR-ST-10`, `C-03` | `packages/studio/src/{runner,durable-runner}.ts`, `apps/worker/src/studio/handler.ts` | Workflow: terminal state of an artifact | `StudioJobRunner.failExhausted`, also on `createDurableStudioRunner` | `apps/worker` through `@everlast-lm/studio` | `apps/worker/src/server.ts` | GIVEUP-04, GIVEUP-06 |

- **Workflow ownership**: the worker decides when a job ends. `packages/db` keeps all SQL and the lease and fencing rules. Studio keeps its own transitions.
- **Simple CRUD rationale**: none.
- **Dependency review**: no new package edge, deep import or cycle.
- **Legacy exceptions**: none.
- **Check availability**: automated checks and their results are in [validation.md](validation.md).

## Complexity Tracking

None.
