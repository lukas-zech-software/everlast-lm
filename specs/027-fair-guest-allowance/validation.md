# Validation: Fair Guest Allowance

SRS IDs: `FR-GA-05`, `FR-GA-07`, `Gate v4.7`. The checks of the gate run locally with stand-ins for Google's responses. What ran on `dev` is listed [separately](#use-on-dev-2026-12-30-to-2027-01-01).

## Preconditions (T001, 2026-12-30)

- Constitution 3.2.0 with `v4.7` is on `main` (merge commit `38a7b3af`) and merged into this branch.
- `Gate v4.6`: release `v4.6.0` is published. Its checks are recorded in the [validation of package 4.6.1](../023-chat-monetization-report/validation.md).

## Answers after one real upload, default limits (T002, `Gate v4.7` #1)

Command: `pnpm vitest run --project integration apps/api/test/guest/guest-allowance.acceptance.integration.test.ts`

| Code | Requests used before the first question | Answers | Requests used | Tokens used |
| :--- | ---: | ---: | ---: | ---: |
| Before the change (`5ee91f93`) | 4 | **13** | 30 | 74,457 |
| After the change | 0 | **30** | 30 | 161,676 |

Before the change, the 14th question was rejected with status 429, so the test failed as intended. After it, the 31st question is rejected with status 429. The 30 answers and the upload fit into the limit of 200,000 tokens.

The token numbers per call come from stand-ins that use the averages of research R7. They are not a measurement of real use.

## All checks (T028 to T030, repeated after T037 to T039, 2026-12-30)

| Check | Result |
| :--- | :--- |
| `pnpm lint` with `ARCHITECTURE_BASE_REF=origin/main` (includes `test:architecture`, `check:architecture`, `check:architecture-artifacts`, formatting) | Pass, 0 architecture findings, 0 exceptions |
| `pnpm typecheck` | Pass |
| `pnpm test` | 1,903 passed, 4 skipped |
| `pnpm eval:deterministic` (`NFR-EVAL-02`, `NFR-EVAL-04`) | 108 passed |
| `pnpm test:scripts` | 354 passed |
| `pnpm test:e2e` | 73 passed, including the guest flow with "14 of 15 requests left" after the first answer |
| `pnpm db:types:check`, `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | Pass |
| Look at the display, 1360 and 390 pixels wide | Welcome screen, upload window, warning and notice are readable |

The 4 skipped tests are not part of this package, which does not change their files.

| `Gate v4.7` | Evidence |
| :--- | :--- |
| #1 30 answers; refusals, errors and own calls use 0 requests | `guest-allowance.acceptance.integration.test.ts`, `guest-allowance.integration.test.ts` (API), `runner-guest-quota.integration.test.ts` |
| #2 Simultaneous calls pass neither limit | 20 simultaneous attempts and calls on two database pools in `packages/db/test/guest-allowance.integration.test.ts`; parallel questions in the API test |
| #3 Used up: 0 AI calls, content stays readable; no recognition for guests | API test, `apps/worker/test/guest-worker.integration.test.ts` |
| #4 Existing suites pass, owner accounts unaffected | Table above; owner cases in the API, Studio, worker and database tests |

## Release v4.7.0 (2027-01-02)

[Release v4.7.0](https://github.com/lukas-zech-software/everlast-lm/releases/tag/v4.7.0) was published on 2027-01-02 at 08:21 UTC on commit `dbfddc3c`, after the owner approved the text, the version and the commit. All checks ran again on this commit on 2027-01-01:

| Check | Result |
| :--- | :--- |
| `pnpm lint` with `ARCHITECTURE_BASE_REF=origin/main`, `pnpm typecheck` | Pass |
| `pnpm test` | 1,926 passed, 4 skipped |
| `pnpm eval:deterministic` (`NFR-EVAL-02`, `NFR-EVAL-04`) | 108 passed |
| `pnpm test:scripts` | 380 passed |
| `pnpm test:e2e` | 73 passed |
| `pnpm type-proofs` | 13 of 13 passed |
| `pnpm db:types:check`, `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | Pass |
| `pnpm audit` | No known vulnerabilities |
| GitHub, same commit | Passed: [CI](https://github.com/lukas-zech-software/everlast-lm/actions/runs/53074833320), [spec integrity](https://github.com/lukas-zech-software/everlast-lm/actions/runs/53074834126) |

The copy of this file in the release still says that the change is not deployed. That was out of date and is corrected here.

## Use on `dev` (2026-12-30 to 2027-01-01)

The change has been on `dev` since 2026-12-30, with the real AI model. All counts are in the [results of package 4.5.8](../022-guest-invitation-access/validation.md#guests-of-the-story-on-dev-2026-12-31-and-2027-01-01-fr-ga-01-fr-ga-0305).

- **Request limit:** a test guest with a limit of 2 requests got two answers and then reached the limit.
- **Fictional guests, played by automated tests:** 30 guests asked 50 questions. 45 were answered and 5 failed.

## What was not checked

- **`UNAVAILABLE`: 30 answers for one guest on `dev`.** No guest there asked that many questions. The number comes from the local acceptance test.
- **`UNAVAILABLE`: the token limit on `dev`.** None of the first 20 guests reached it. The limits of the last ten guests have not been read yet.
- **`UNAVAILABLE`: `pnpm eval:judged`.** It makes paid calls. This change does not touch prompts, search or citation checks. [Pull request 313](https://github.com/lukas-zech-software/everlast-lm/pull/313), which is also in v4.7.0, changed how Chat asks the AI model for the format of its answer.

## Notes on the tests

- **Seen failing first (`CC-02`)**: the acceptance test, the tests of contracts, database and metering, and the interface tests. The detailed API, Studio and worker tests were written after the code they cover. That deviates from the order in `tasks.md`.
- **Found by a detailed test**: the search for new documents runs on a timer and changed the sums of other tests in a slow run. The test now starts it itself, and also proves that it starts nothing for a guest whose allowance is used up.
- **Found by comparing the code with the specification (`/speckit-converge`, T034 to T036)**: the number was not loaded again after a quiz explanation or a mind map question, the overview did not name the limit, and Drive and repeated imports had no test. All three are done.
- **Unstable browser test**: after the overview fix, the page can notice a used-up allowance before the test sends its next question. The test now waits for the page to finish. It then passed 8 of 8 runs.
- **Found by the automatic security review**: a stopped call counted only its input. It now counts the whole output limit too, with a test that failed first.
- **Found by the review of the pull request (T037 to T039)**: an AI agent reviewed it and found three errors at the token limit. A call that did not fit was treated as a rate limit of Google and tried again, a Source Guide that did not fit was stored as failed for good, and a call that was only too large was reported as a reached limit. All three are fixed. Their tests fail without the fixes and pass with them.
