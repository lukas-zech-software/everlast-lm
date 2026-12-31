# Tasks: Retry limit for crashing jobs

**Input**: [spec.md](spec.md), [plan.md](plan.md) (`CC-01`..`CC-09`)
**SRS IDs in Scope**: `FR-WM-01`, `FR-WM-04`, `FR-SI-01`, `FR-SI-05`, `FR-ST-10`, `C-03`, `NFR-SEC-01`, `NFR-OBS-01`

## Phase 1: User Story 1 - A crashing job comes to an end (Priority: P1)

### Tests for User Story 1

- [x] T001 [US1] Failing tests for the limit, the terminal states, live leases and running alone (`FR-WM-01`, `FR-SI-01`, `FR-SI-05`, `FR-ST-10`) in `apps/worker/test/job-retry-limit.test.ts`

### Implementation for User Story 1

- [x] T002 [US1] Claim repeated jobs alone and report `reclaimed` (`FR-WM-01`) in `packages/db/src/jobs.ts`
- [x] T003 [US1] Give a job up at the limit and log it (`FR-WM-01`, `NFR-OBS-01`, `NFR-SEC-01`) in `apps/worker/src/jobs.ts`
- [x] T004 [US1] Terminal state per kind (`FR-SI-01`, `FR-SI-05`, `FR-ST-10`, `C-03`) in `apps/worker/src/ingestion/`, `apps/worker/src/studio/handler.ts` and `packages/studio/src/`

## Phase 2: User Story 2 - A deleted notebook is always purged (Priority: P1)

### Tests for User Story 2

- [x] T005 [US2] Failing tests for hourly cleanup after crashes and failures (`FR-WM-01`, `FR-WM-04`) in `apps/worker/test/job-retry-limit.test.ts`

### Implementation for User Story 2

- [x] T006 [US2] Never end a cleanup job (`FR-WM-04`) in `packages/db/src/jobs.ts` and `apps/worker/src/jobs.ts`

## Phase 3: Checks

- [x] T007 Boundary review of the final diff and all local checks (`CC-09`, `FR-WM-01`), recorded in [validation.md](validation.md)
