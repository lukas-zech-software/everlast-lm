# Validation: Retry limit for crashing jobs

**Date**: 2026-12-30 | **Base**: `main` at `f6bbda21` | **Database**: PostgreSQL 16 in Docker

## Before the change

| Check on `main` | Result |
| :-- | :-- |
| `pnpm test:unit` | PASS, 381 tests |
| `pnpm test:integration` | PASS, 1,213 tests, 4 skipped |
| `pnpm eval:deterministic` | PASS, 108 tests |

**The defect is confirmed.** The new tests were committed before the code. 13 of 16 failed: jobs past the limit ran again, sources stayed in `Processing`,
and nothing was logged. The other three describe behaviour that was already right.

## After the change

| Check | Result |
| :-- | :-- |
| `apps/worker/test/job-retry-limit.test.ts` (`FR-WM-01`, `FR-WM-04`, `FR-SI-01`, `FR-SI-05`, `FR-ST-10`) | PASS, 16 tests |
| `pnpm test:unit` | PASS, 381 tests |
| `pnpm test:integration` | PASS, 1,229 tests, 4 skipped |
| `pnpm eval:deterministic` | PASS, 108 tests |
| `pnpm --filter @everlast-lm/api build`, `pnpm typecheck`, `pnpm lint` | PASS |
| `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` | PASS, 0 findings |
| `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | PASS |
| Run on the deployed `dev` application | UNAVAILABLE, not deployed |

## Boundary review of the final diff (`CC-09`)

- SQL stays in `packages/db`. The worker decides when a job ends. `packages/studio` keeps its own transitions.
- No new package dependency, deep import, exception or suppression.
- Leases, fencing tokens and the publication fence are unchanged. The give-up handlers claim the lease like any other attempt.
- The error log contains the job ID, kind, attempts and error code, and no document text.

## Not covered

- A single dead job, or a cleanup that fails once an hour, sends no alert. The existing alert on error logs (`infra/modules/observability/alerting.tf`) starts at
  five errors in five minutes. The entry has to be looked up in Cloud Logging.
