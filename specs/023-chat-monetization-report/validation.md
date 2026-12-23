# Validation: Chat Pricing Insights (Package 4.6.1)

**Spec**: [spec.md](spec.md) | **Tasks**: [tasks.md](tasks.md) | **SRS IDs**: `FR-BI-01..03` | **Release Gate**: `Gate v4.6`

Results are recorded as they were at that moment. A check that does not exist is UNAVAILABLE, not passed.

## Baseline (T001, T002, `Gate v4.6` #4)

2026-12-23, after merging `origin/main` (`7e76c600`) and before any code change.

| Check | Result |
| :-- | :-- |
| Constitution on `main` lists `v4.6` (3.1.0), `Gate v4.6` is an accepted citation | PASS |
| `pnpm lint` | PASS |
| `pnpm test:scripts` | PASS, 106 of 106 |

## Shared code moved (T003, T004)

The tests in `scripts/test/bi-report.test.mjs` passed before and after the move, without a change to them.

## Tests before code (`CC-02`)

Each row was run before the code it covers existed. The implementation followed in the next commit.

| Tests | First run | After the implementation |
| :-- | :-- | :-- |
| T005, T006 reader and promo week | FAIL: `promo-week.mjs` not found | T008, T009: 10 of 10 |
| T010 to T012 usage values | FAIL: `kpis.mjs` not found | T013, T014: 12 of 12 |
| T015 prices | FAIL: `prices.mjs` not found | T021, T022: 18 of 18 |
| T016 to T018 cost | FAIL: `prices.mjs` not found | T023: 31 of 31 with the usage tests |
| T019 bill | FAIL: no export `queryHosting` | T024: 7 of 7 |
| T020 existing report | FAIL: `prices.mjs` not found | T025: 6 of 6 |
| T026 ratings | FAIL: `ratings.mjs` not found | T030: 31 of 31 |
| T027 page | FAIL: `render.mjs` not found | T031: 14 of 14 |
| T028, T029 command and files | FAIL: `pricing-report.mjs` not found | T032, T033: 18 of 18 |
| T034 complete reading | FAIL: 11 of 23 | T038: 23 of 23 |
| T035 reports from `dev` | FAIL: 8 of 27 | T039: 27 of 27 |

**Read-only check on `dev`** (2026-12-23, before the simulated week): the reader found the pilot's 21 attempts, 17 answered and 4 refused, and both
metrics confirmed that nothing is missing. It took 17 seconds. The query for document recognition is accepted, but `dev` has no such call yet.
