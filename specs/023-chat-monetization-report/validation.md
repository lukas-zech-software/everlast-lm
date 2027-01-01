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
| T036, T037 simulation | FAIL: `cli.mjs` not found | T040 to T043: 31 of 31 |

**Read-only check on `dev`** (2026-12-23, before the simulated week): the reader found the pilot's 21 attempts, 17 answered and 4 refused, and both
metrics confirmed that nothing is missing. It took 17 seconds. The query for document recognition is accepted, but `dev` has no such call yet.

## Rehearsal of the simulation (T044, `Gate v4.6` #3)

2026-12-23, against a local copy with fake AI models. It proves the counting, not the quality or cost of answers. The counts come from the
`chat.turn` events in the output of the local API.

| Rehearsal | Log | API output | Started a second time |
| :-- | :-- | :-- | :-- |
| 16 questions, 10 through the API and 6 in the browser, 1 report | 16 answered | 16 answered | Asked nothing, same counts |
| 8 questions, 4 per channel. The second question is not covered by the document, and the fake model fails on the third | 4 answered, 2 refused, 2 failed | 4 answered, 2 refused, 2 failed | Asked nothing, same counts |

The provoked failure exists only in a temporary copy of the test server. The simulation itself never stages failures (FR-034).

## Boundary review of the final diff (T046, `CC-09`)

`check:architecture` covers `apps/` and `packages/` only, so it is **UNAVAILABLE** for these paths. Reviewed by hand on 2026-12-23, from the list of all
imports in the changed files:

| Rule | Result |
| :-- | :-- |
| Nothing in `apps/` or `packages/` imports the report or the simulation, and they import nothing from there | PASS |
| Only the command imports the calculation modules together. No module imports the command | PASS |
| No import cycle | PASS |
| Only `telemetry.mjs`, `google-api.mjs` and `scripts/usage-simulation/user.mjs` send requests, and `runSimulationCli` asks whether the API is ready | PASS |
| The simulation reaches the application only through its public API and the website | PASS |

Building added `report-data.mjs`, `user.mjs` and `queryHosting` to the design. The boundary table in the plan contains them.

## Final checks (T047, T048, `Gate v4.6` #1, #2, #4, SC-009, SC-010)

2026-12-23, on the code of `8a3ba838`.

| Check | Result |
| :-- | :-- |
| `pnpm lint` | PASS |
| `pnpm test:scripts` | PASS, 288 of 288 |
| `pnpm test` | PASS, 1,815 passed and 4 skipped |
| `pnpm eval:deterministic` | PASS, 108 of 108 |
| `pnpm test:e2e` | PASS, 73 of 73 |
| `pnpm bi:report:demo` | PASS |
| `pnpm bi:pricing --synthetic` | "Watchlist" because of 87.0% and 75.0%. All expected results match |
| Page without a network at 390 px and 1440 px, and as PDF | Nothing is cut off, and the label is on all pages. Checked by the agent, not yet by a reader (T049) |
| `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | PASS |
| New fixed monthly cost | None: no cloud resource was added |

**Flow-back (`CC-01`):** Two requirements became more exact. FR-007 also covers a metric without any data, and FR-029 says that the plan chose the questions.
Both changes are in the spec, the requirement card and the code. `D34` needed no change. The analysis was repeated for these two only: all 35 requirements and
10 success criteria still have tasks.

**Open at that time:** T049 to T053. All were closed later, see below.

## Page rebuilt after the owner's review (T054, T055, `FR-BI-03`, FR-022, FR-023, SC-007)

2026-12-23. The owner looked at the page before the reading test and asked for the application's design, four key values on top, better charts and
tables with comparable columns. The requirements were changed first, then the tests.

| Check | Result |
| :-- | :-- |
| New tests before the code | FAIL: 5 of 18 in `pricing-render.test.mjs` |
| After the change | PASS: all 18, and `pnpm test:scripts` 292 of 292 |
| `pnpm lint`, `node scripts/check-spec-integrity.mjs` | PASS |
| 11 widths from 320 px to 1440 px | No text is cut off and the page never scrolls sideways |
| Light, dark, and print from a dark screen | Readable. Print is always light, with the label on all 7 pages |
| Without a network | Everything is there, including the fonts |
| No chat use at all | Dashes with their reasons. The rating is "Blocker" |

Two existing tests changed: one follows a new class name, and the search for internal IDs skips the built-in fonts, because their encoded bytes can look
like an ID. The browser tests of the application were not repeated, because the application did not change.

## Second review by the owner (T056, T057, FR-015, FR-023, FR-027)

2026-12-23. The owner asked for four changes: no empty row for unknown prices, costs sorted, no headers that add nothing, and a note that final hosting
amounts need 3 days.

| Check | Result |
| :-- | :-- |
| New and changed tests before the code | FAIL: 7 of 53 in `pricing-kpis.test.mjs` and `pricing-render.test.mjs` |
| After the change | PASS: all of them, and `pnpm test:scripts` 296 of 296 |
| `pnpm lint` | PASS |
| Same widths, themes and print as before | PASS. All bars start at the same position |

## Reading test (T049, `FR-BI-03`, SC-006, SC-007)

2026-12-23, on the page after the second review. The owner reported: **PASS**. The time needed and the reader's answers were not recorded.

## Convergence (T058, T059, `CC-09`, `Gate v4.6` #4)

2026-12-23. The code was compared with all 35 requirements, 10 success criteria, 17 acceptance scenarios and the plan. T050 to T053 stay open, because they
need the owner's decisions and the simulated week. Two small gaps were found and closed. Neither changed a result:

1. The boundary review (T046) was older than `page-style.mjs` and the two font packages. It was repeated on the final diff.
2. A code comment about the later price stood above the wrong function.

| Boundary rule, by hand (`check:architecture` is UNAVAILABLE for these paths) | Result |
| :-- | :-- |
| No file in `apps/`, `packages/` or `infra/` changed, and nothing there refers to the report or the simulation | PASS |
| All imports match the boundary table in the plan, without a cycle. Only `render.mjs` imports `page-style.mjs`, which reads the two font packages and nothing from `apps/` | PASS |
| Requests are sent only by the files named in the first review | PASS |

| Check on the final code | Result |
| :-- | :-- |
| `pnpm lint`, `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | PASS |
| `pnpm test:scripts` | PASS, 296 of 296 |
| `pnpm test` | PASS, 1,815 passed and 4 skipped. A first run failed because the address of the test database was not set |
| `pnpm eval:deterministic` | PASS, 108 of 108, after the same correction |
| `pnpm bi:report:demo` | PASS |
| `pnpm test:e2e` | Not repeated locally, because the application did not change. CI runs it on the pull request |

## Code review (T060 to T064, `FR-BI-01..03`, `Gate v4.6` #3)

2026-12-23. The review of pull request 283 found five problems. All are fixed.

| Check | Result |
| :-- | :-- |
| New tests before the code | FAIL: 7 of 67 in `pricing-billing.test.mjs`, `pricing-render.test.mjs` and `usage-simulation.test.mjs` |
| After the change | PASS: all of them, and `pnpm test:scripts` 303 of 303 |
| `pnpm lint`, `node scripts/check-spec-integrity.mjs`, `pnpm bi:report:demo`, `pnpm bi:pricing --synthetic` | PASS |
| A real browser on a local page whose chat input is disabled | The question fails and the process goes on. Before, it crashed |
| Boundary rules, by hand | PASS. `runner.mjs` now also imports `scripts/cloud-dev/stages.mjs`, as the plan allows |
| A slow query on the real billing export, and a continued upload on `dev` | Not tested. Both are covered with stand-ins only |
| `pnpm test`, `pnpm test:e2e` | Not repeated locally, because the application did not change. CI runs them on the pull request |

## Owner's review: Google's client libraries (T065 to T067, `FR-BI-02`)

2026-12-24. The owner asked for `@google-cloud/bigquery` instead of own requests, and for prices from Google's price list.

| Check | Result |
| :-- | :-- |
| New tests before the code | FAIL: no export `createBigQuery`, `catalog.mjs` not found, no euro prices |
| After the change | PASS: `pnpm test:scripts` 318 of 318 |
| Both billing exports of the project, read with the new code | PASS, same hosting cost from both. This found a bug: one export returns amounts as objects, not as numbers. Fixed, with a test |
| `pnpm bi:prices` twice | PASS: 5 new prices, then "No price has changed" |
| Entries of the price list compared with the bill of `dev` | PASS: the bill names the same entries for all three models. It has no document recognition and no cached tokens yet |
| `pnpm bi:pricing` for the day of the pilot (local only) | PASS: 21 attempts and €0.0043 AI cost per answer, €0.0078 from 1 January. The pilot's own estimate was $0.0048 and $0.0086 |
| Boundary rules, by hand | PASS. Only `google-api.mjs` imports the client libraries. Nothing in `apps/` or `packages/` changed |
| `pnpm lint`, `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity`, `pnpm bi:report:demo`, `pnpm bi:pricing --synthetic` | PASS |
| `pnpm test`, in two halves beside the other checks | FAIL at first: three files hit time limits under this load. PASS for these files on their own, 29 of 29. CI repeats all tests |

## Report for the CEO on existing usage (T050, T053, T068, T069, `Gate v4.6` #3, SC-003, SC-008)

2026-12-24. The owner decided not to run the simulated week and to report on everything `dev` has recorded. The owner confirmed that nobody else used `dev`, so all six
accounts belong to one person.

| Check | Result |
| :-- | :-- |
| New tests before the code | FAIL: 2 of 47, the wording and the prices from 18 December |
| After the change | PASS: `pnpm test:scripts` 319 of 319. `pnpm lint`, spec integrity, KPI sanity check and both demo reports also pass |
| Report for 18 to 23 December | PASS: Watchlist, "Simulated usage". 58 attempts (51 answered, 7 refused, 0 failed), 16 active notebooks |
| Minimum sample of 30 notebooks and 200 attempts | Not reached. The report marks all results as directional, as FR-025 requires |
| Completeness | PASS. The command compares traces and usage events with two independent metrics and would have stopped |
| Pilot's own log (23 December) | PASS, difference explained: the log has 15 answered and 4 refused, the report 17 and 4. The two extra answers are the questions that the pilot cancelled and the server finished |
| Other 37 attempts (18 and 19 December) | No separate log exists |
| Prices before 23 December | PASS. The bill shows the same prices per token on 18, 19 and 23 December |
| Billed tokens of the region `dev` uses | About 3 to 4% above the recorded input tokens on 18 December. The bill also contains other AI calls in another region, which are not from `dev` |
| 390 px and 1440 px width | PASS. Nothing is cut off, 388 words |
| Internal IDs, email addresses, billing account | PASS. None in the report or its data file |

**Limits:** Six accounts of one person, usage on only three of the six days, and no notebook used for Chat on two days. The hosting amount was read less than
3 days after the period, so it could still change. The section below has the final amount. It does not affect the rating.

## Servers in the hosting cost (T070, T071, `FR-BI-02`, FR-014, FR-020)

2026-12-24. Found while writing the answer to the CEO: the report named Cloud Run as "not included", although the servers belong to hosting.

| Check | Result |
| :-- | :-- |
| Cause | The bill shows Cloud Run without labels, and only labelled entries counted. All its cost is in the region of `dev`, and the project runs only the application's own services |
| New test before the code | FAIL: €6.25 instead of €8.01 |
| After the change | PASS: `pnpm test:scripts` 320 of 320. `pnpm lint`, spec integrity, KPI sanity check and `pnpm bi:report:demo` also pass |
| Report for 18 to 23 December, created again | PASS: hosting €7.59 instead of €5.76, and €0.0652 instead of €0.0503 per answer with hosting. €1.33 of the difference are the servers. The rest reached the bill later. All other values are the same |
| Boundary rules, by hand | PASS. Only `google-api.mjs` changed, with no new import or export |

**Checked again on 2026-12-26**, three days after the period: hosting €7.59 and €0.0652 per answer, a difference of €0.000001 in the total. All other values are the same.

## Report data saved in the repository (`FR-BI-03`, `NFR-SEC-01`, SC-008)

2026-12-30. The published numbers could not be checked from the repository, because reports are ignored by Git and Google deletes the telemetry after 30 days. The
owner approved saving the final run in [`business-intelligence/examples/2026-12-23-pricing-dev/`](../../business-intelligence/examples/2026-12-23-pricing-dev/data.json).

| Check | Result |
| :-- | :-- |
| New test before the files | FAIL: 5 of 5, files not found |
| Final run | PASS. Created on 2026-12-26 at 23:10 UTC: "Simulated usage", 58 attempts, 16 active notebooks, €0.0652 per answer with hosting |
| Results and costs in the [answer to the CEO](story/16-report.md) | PASS, no difference |
| Internal IDs, email addresses, names, project and billing table names | PASS. None in either file |
| Changes to the files | Both files were only formatted with Prettier, like the example from 22 December. Their content is the same |

**Correction:** the brief and the ledger said that simulated users created the usage. The usage comes from the owner's own tests and the pilot, as recorded above on
2026-12-24. Both files now say so, and the answer to the CEO states that all six accounts belong to one person.

## Report on invited guests (T072 to T074, `FR-BI-01..03`, `FR-GA-01`, FR-005, FR-028, FR-029)

2026-12-31. Guests can use `dev` since 2026-12-30. Until now, their usage would have been counted together with the owner's and shown as "Simulated usage".

| Check | Result |
| :-- | :-- |
| New tests before the change | FAIL: 4, because `--guests` did not exist and a mixed report was still created |
| New tests after the change | PASS, with all other tests of the report |
| Report on the guests of the story | PASS on 2027-01-01 for 2026-12-31: 20 guests, label "Guest usage", test invitations left out, 25 answered and 5 failed questions as in the log. The reports for each guest add up to it |

- **Decision of the owner on 2026-12-31:** the application stays private and will have no real guests. The guests are fictional, like the CEO, and automated tests on `dev`
  play them. The report states this.
- Telemetry does not mark guests. The command therefore accepts only the list of the guest tool. It cannot notice a guest who is listed in `--accounts` by mistake.
- `CC-09` manual review: the option and the file check are in the command, the label and the stated limits in `report-data.mjs`. The calculation, the reader and the
  page are unchanged. No new dependency, and no import from `apps/`.
