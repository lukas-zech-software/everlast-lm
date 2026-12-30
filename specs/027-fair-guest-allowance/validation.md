# Validation: Fair Guest Allowance

SRS IDs: `FR-GA-05`, `FR-GA-07`, `Gate v4.7`. All checks run locally with stand-ins for Google's responses.

## Preconditions (T001, 2026-12-30)

- Constitution 3.2.0 with `v4.7` is on `main` (merge commit `38a7b3af`) and merged into this branch.
- `Gate v4.6`: release `v4.6.0` is published. Its checks are recorded in the [validation of package 4.6.1](../023-chat-monetization-report/validation.md).

## Answers after one real upload, default limits (T002, `Gate v4.7` #1)

Command: `pnpm vitest run --project integration apps/api/test/guest/guest-allowance.acceptance.integration.test.ts`

| Code | Requests used before the first question | Answers | Requests used | Tokens used |
| :--- | ---: | ---: | ---: | ---: |
| Before the change (`5ee91f93`) | 4 | **13** | 30 | 74,457 |

The 14th question was rejected with status 429. The test expects 30 answers and therefore failed as intended.
