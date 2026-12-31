# Feature Specification: Retry limit for crashing jobs

**Feature Branch**: `fix/job-retry-limit` | **Created**: 2026-12-30 | **Status**: Implemented
**Package Source**: none. Fix of a defect in released behaviour (`FR-WM-01`, `FR-SI-01`, `FR-SI-05`, `FR-ST-10`), found in the technical due diligence of 2026-12-29 (F7).
**Gates**: `CC-01`..`CC-09`, see [plan.md](plan.md#constitution-check-cc-01cc-09).

## Problem

A job may be tried eight times. Only a handler that reports its failure was counted against that limit. A job that kills the worker, for example by running out of
memory, never reports anything. It became due again after 300 seconds, without end, and its source stayed in `Processing`.

## User Scenarios & Testing

### User Story 1 - A crashing job comes to an end (Priority: P1)

```gherkin
Scenario: The ninth delivery does not run the job again (FR-WM-01, FR-SI-01)
  Given an ingest, sync or studio job whose eight attempts all ended in a crash
  When the worker claims it again
  Then its normal handler is not called
  And the job becomes Dead with the error code AttemptsExhausted

Scenario: The user sees a result (FR-SI-01, FR-SI-05, FR-ST-10)
  Given a job that has used all its attempts
  When the worker gives it up
  Then an import ends as Failed with a message and its stored files are removed
  And a re-sync fails while the previous Ready revision stays available
  And a Studio artifact ends as Failed and can be retried
```

### User Story 2 - A deleted notebook is always purged (Priority: P1)

```gherkin
Scenario: Cleanup never gives up (FR-WM-01, FR-WM-04)
  Given a cleanup job that has failed or crashed eight times
  When it fails again
  Then it stays due, about once an hour, and each failure writes an error to the log
  And it still purges the notebook as soon as the cause is gone
```

## Requirements

- **FR-001** (`FR-WM-01`): A job of kind `ingest`, `sync` or `studio` runs at most eight times, whether an attempt fails or crashes.
- **FR-002** (`FR-WM-01`): Waiting (`deferJob`) never counts as an attempt.
- **FR-003** (`FR-SI-01`, `FR-SI-05`, `FR-ST-10`, `C-03`): Before a job is given up, its source, operation or artifact reaches its own terminal state. A live lease is
  never taken away: the job waits until the lease ends.
- **FR-004** (`FR-WM-01`, `FR-WM-04`): A `cleanup` job is never given up. After eight attempts it is tried about once an hour. Only a job without a deletion ID ends,
  because there is nothing it could purge.
- **FR-005** (`NFR-SEC-01`, `NFR-OBS-01`): A job that becomes `Dead` is logged as an error with its kind, job ID and error code, and without any document text.
- **FR-006** (`FR-WM-01`): A job that has already used two attempts runs alone, so its crash cannot use up the attempts of the jobs beside it.

## Edge Cases

- The eighth attempt of an upload may still be running after 300 seconds, because uploads have no lease. The source then becomes `Failed`, and the late result is
  refused by the existing publication fence.
- If giving a job up fails, for example because the database or storage is unavailable, the job stays due and is given up later.

## Success Criteria

- **SC-001**: The tests in `apps/worker/test/job-retry-limit.test.ts` cover every requirement above and pass against PostgreSQL.
