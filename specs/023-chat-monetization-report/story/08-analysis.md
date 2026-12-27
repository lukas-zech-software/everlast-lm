# Analysis: do the documents agree?

> **Fictional scenario.** The CEO, the company and the users are invented. The engineering work is real.

**Date:** 2026-12-23 · **Command:** `/speckit-analyze` · **SRS IDs:** `FR-BI-01..03`, `Gate v4.6`

The analysis compares the specification, plan and tasks with each other, with the requirement cards, the test dataset, the contracts and the
constitution. It ran before any code was written. Suspected contradictions were checked against the application's code and the pilot's telemetry.

## First run

**State checked:** commit `3911a96e`. **Result:** 17 findings: 0 critical, 5 high, 5 medium, 7 low.

| ID | Severity | Where | Finding | Fix |
| :-- | :-- | :-- | :-- | :-- |
| I1 | High | `data-model.md` (Attempt), spec group table, T017 | A `notes_assistant` call without a chat turn is "cancelled" and belongs to Chat in the data model, but to Other in the spec. In the code, every such call is made for a chat turn | Always count `notes_assistant` as Chat |
| I2 | High | FR-009, T018, R6, T035 | The price file holds dollars and euros on purpose, but T018 stops the report as soon as two currencies appear | Each report uses its own currency. A model with a price only in another currency has no price |
| I3 | High | R4, spec entity "AI call", dataset | Follow-up suggestions are counted on the day they start. The answer just before the period is ignored, but its follow-ups start after midnight and would be counted. The spec also links them by message, which the telemetry cannot do | Follow-ups belong to the latest earlier answer in the same notebook |
| U1 | High | FR-018, FR-024, T019 | Without document recognition cost, total AI cost is unknown, but the rated Chat share is still shown. In the promo week it would be 67.4% instead of 61.9%. Close to the 60% threshold, a missing bill could turn "Watchlist" into "Ready" | The cost shares are "not available" and Chat's share is not rated |
| U2 | High | FR-028, `cli.md` | `--project` accepts any project, so telemetry from another environment would be labelled "Simulated usage" | Read only what the `dev` services recorded. No `dev` data means no report |
| I4 | Medium | User Story 4, T044 | The local rehearsal should be compared with the report, but the report can only read `dev` | Compare the log with the usage events in the local application's output |
| U3 | Medium | `data-model.md` (Simulation), `cli.md` | If the connection breaks, the simulation does not know the result of an attempt. No state exists for this | Add the outcome `unknown` and list it separately in the comparison |
| U4 | Medium | FR-009, `data-model.md` (Price entry) | Three prices are required, but an embedding model only has an input price | Leave out prices that do not exist. Tokens without a price stop the report |
| U5 | Medium | FR-022, `report-data.md` | The reasons can only be KPIs. With a sample that is too small and only good KPIs, "Watchlist" would have no reason | A small sample and an unrated KPI can also be reasons |
| U6 | Medium | FR-007, T034 | "30 days ago" can mean the date or the exact time. Counted by date, the first hours may already be deleted | Count 30 × 24 hours from the time of creation |
| A1 | Low | FR-015 | "Later price" is unclear if several models change on different dates | Use the next date after the period on which any price changes |
| C1 | Low | `report-data.md` | The start date of the later price is missing from the data file | Add it |
| C2 | Low | `quickstart.md` section 5, T048 | The guide lists fewer checks than the task | List the same checks |
| I5 | Low | User Story 3, FR-023 | "Five answers" in the story, four in the requirement. The rating is the fifth | Say so |
| I6 | Low | `plan.md`, T028 | One wrong test file, one missing SRS ID, and a read-only test placed before anything is read | Correct the plan and move the test to T035 |
| I7 | Low | FR-BI-01 card, spec edge case | A listed account that only deleted a notebook is neither active nor inactive | Inactive means "not active" |
| U7 | Low | `cli.md`, T036 | Day 2 of the simulation could run on the same date as day 1, which would falsify repeat use | On `dev`, a day runs only on its planned UTC date |

**Coverage**

| Measure | Result |
| :-- | :-- |
| Requirements with a test task and an implementation task | 35 of 35 |
| Success criteria with a task | 10 of 10 |
| Tasks without a requirement or gate | 0 of 53 |
| Expected results of the promo week, recalculated from its tables | All match |
| Duplicated requirements, open placeholders | 0 |

**Constitution**

| Gate | Result |
| :-- | :-- |
| `CC-01`, `CC-02` | Met. Every requirement and task has an SRS ID, and tests come first |
| `CC-03`, `CC-04`, `CC-05`, `CC-07` | Met. The report reads no sources, creates no AI answers and changes no contract. U2 closes a gap in the data label |
| `CC-06` | **Open condition.** The constitution does not list `v4.6` yet. Planning ahead is allowed, building is not. T001 stops the build until the separate pull request is merged |
| `CC-08` | Met. No new service or fixed cost. The simulated week needs its own approval |
| `CC-09` | Met by manual review. Every module in the plan has a task and a test. `check:architecture` does not cover these folders and is UNAVAILABLE |

## Second run

**State checked:** the documents after the fixes. **Result:** all 17 findings are resolved. The fixes had caused two new ones, which are resolved too.

| ID | Severity | Where | Finding | Fix |
| :-- | :-- | :-- | :-- | :-- |
| I8 | Medium | FR-014, FR-018 | One requirement shows the estimated full cost whenever hosting is known, the other also needs document recognition | FR-014 names both |
| I9 | Low | FR-035, `cli.md` | The simulation stops at the end of its planned date only in the contract | Added to the requirement and the card |

After these two fixes, the affected passages were checked again. **No finding is open.** All 35 requirements still have a test task and an implementation task,
and the expected results of the promo week did not change. The condition for `CC-06` remains and blocks the build (T001).

**One result for the owner:** a report without a bill can now be "Watchlist" at best. The simulated week needs its bill before the report is created, as T053 already says.

## Later change: document recognition

**Decided by the owner on 2026-12-23, after the second run.** It replaces the fix for U1 and the result for the owner above.

**The problem:** nobody had planned for it. Reading scanned pages is billed per page, but the telemetry records only the call, not its pages. The fix for U1
took the amount from the bill, so the rating of Chat's share depended on a bill that arrives late.

**How it was decided:** Lukas proposed calculating the cost from usage. The agent pointed out that the page count is not recorded, and proposed recording it.
Lukas rejected that and chose a worst-case estimate.

**The decision:** number of calls × 15 pages × price per page. One call can send at most 15 pages.

**Why:** at the expected use, the amount is too small to matter. A change to the application and a deployment would not be worth it. The rule will be corrected
as soon as the next billing period gives better data.

| | After the second run | Now |
| :-- | :-- | :-- |
| Document recognition | From the bill | Upper estimate from the number of calls, labelled as such |
| Chat's share without a bill | "Not available", not rated | Shown and rated |
| What needs the bill | Hosting and all cost shares | Only hosting, which does not affect the rating |
| Promo week | $0.60 from the bill | $0.60 from 4 calls × 15 pages × $0.01. No expected result changes |

**Is it safe?** Too many pages can only make Chat's share look smaller. The estimate cannot turn "Watchlist" into "Ready", but close to 60% it could do the opposite.

**Still open:** Google's price list names no unit for this price, so "per 1,000 pages" is confirmed when the euro price is entered (T051). The pilot had no scanned
document, so these calls have not been seen in real telemetry yet.
