---

description: "Task list for Package 4.6.1 — Chat Pricing Insights"
---

# Tasks: Chat Pricing Insights (Package 4.6.1)

**Input**: Design documents from `specs/023-chat-monetization-report/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`)
**Package Source**: `spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `FR-BI-01`, `FR-BI-02`, `FR-BI-03`; used: `NFR-OBS-02`, `NFR-OBS-04`, `NFR-OBS-05`, `NFR-SEC-01` | **Release Gate**: `Gate v4.6`

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS, `CC-06` with a condition), `spec.md` (no open clarifications), `research.md` (R1 to R12), `data-model.md`, `contracts/`, `D34`

**Tests**: MANDATORY (`CC-02`). Tests come from the spec, cite their SRS ID and fail before the code they cover exists. They run locally with Node's test runner and never contact the cloud.

**Organization**: One phase per user story, in the plan's order of work. Outside this file, write `specs/023-chat-monetization-report T001`.

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path`

- **[P]**: Can run at the same time as other [P] tasks in its section: different files, prerequisites complete
- **[Story]**: `[US1]` to `[US4]` from `spec.md`
- **OWNER**: Needs the project owner's action or explicit approval

---

## Phase 1: Setup

**Purpose**: Make sure the build may start, from a known state.

- [X] T001 Confirm that the constitution on `main` lists `v4.6` in its release order and that `Gate v4.6` is an accepted citation, then merge `origin/main` into this branch. **Stop here if it does not** (`Gate v4.6`, `CC-06`) in `.specify/memory/constitution.md` and `scripts/check-spec-integrity.mjs`
- [X] T002 Run `pnpm lint` and `pnpm test:scripts` and record the results as the baseline (`Gate v4.6` #4) in `specs/023-chat-monetization-report/validation.md`

---

## Phase 2: Foundational (blocks all user stories)

**Purpose**: Share code between both reports without changing behaviour, and read the promo week through the same path as real telemetry.

### Part A: Move shared code

The existing six tests in `scripts/test/bi-report.test.mjs` describe the behaviour. They must pass before and after each move.

- [X] T003 Move sign-in, project lookup and the billing query unchanged into `resolveAccessToken`, `resolveProjectId` and `queryBilling`, and import them (`FR-BI-02`, `CC-09`) in `business-intelligence/scripts/google-api.mjs` and `business-intelligence/scripts/bi-report.mjs`
- [X] T004 [P] Move `escapeHtml`, `formatNumber` and `formatCurrency` unchanged and import them (`FR-BI-03`, `CC-09`) in `business-intelligence/scripts/html.mjs` and `business-intelligence/scripts/render-html.mjs`

### Part B: Tests (write first, see them fail)

- [X] T005 Write failing tests for the reader: events and AI calls are joined by trace ID; only `generate_content` and `embed_content` records count as AI calls; a missing cached value is 0; failed calls are counted without tokens; one extra hour is loaded on both sides of the period; events at 2026-12-13 23:59:59 and 2026-12-21 00:00:00 UTC fall outside it; events and AI calls of another service than `everlast-dev-*` are ignored; document recognition calls are read, also from a trace without any AI call; and only the fields listed in `data-model.md` remain, with a planted question, answer and title all dropped (`FR-BI-01`, `FR-BI-02`, `NFR-SEC-01`, `NFR-OBS-02`, `NFR-OBS-04`) in `scripts/test/pricing-telemetry.test.mjs`
- [X] T006 Write failing tests that the promo week, read through `readDataset`, has 20 accounts, 40 active notebooks, 348 answered, 40 refused and 12 failed attempts, 5 cancelled attempts, 4 document recognition calls and the listed days per notebook, and that every special case of the dataset is present (`Gate v4.6` #1, `FR-BI-01`) in `scripts/test/pricing-telemetry.test.mjs`
- [X] T007 Add `scripts/test/pricing-*.test.mjs` to `test:scripts`, so that CI runs every pricing test (`Gate v4.6` #1) in `package.json`

### Part C: Implementation

- [X] T008 Implement `readDataset` for one page of each query (events, AI calls, document recognition calls), with `fetch` and the current time passed in, and keep only `dev` services and the allowed fields (`FR-BI-01`, `FR-BI-02`, `NFR-SEC-01`; R2, R9) in `business-intelligence/pricing/telemetry.mjs` (T005 green)
- [X] T009 Implement `promoWeek`: a stand-in for `fetch` that answers in the format of the Google APIs, plus the made-up prices, the hosting amount and a fixed current time of 2026-12-21, so that the 30-day limit never blocks the synthetic report (`Gate v4.6` #1; R10) in `business-intelligence/pricing/promo-week.mjs` (T006 green)

**Checkpoint**: The existing report is unchanged, and the promo week can be read.

---

## Phase 3: User Story 1 - Compare typical and heavy Chat use (Priority: P1)

**Goal**: Correct usage, concentration, adoption and repeat-use values (`FR-BI-01`).

**Independent Test**: Every usage value of the promo week matches its expected result.

### Tests for User Story 1 (write first, see them fail — `CC-02`)

- [X] T010 [US1] Write failing tests for all 1a, 1b, 4a and 4b values of the [expected results](../../spec/requirements/v4.6/promo_week_dataset.md#expected-results), including the known wrong median of 1.5 per notebook (`FR-BI-01`, FR-001 to FR-004, SC-001) in `scripts/test/pricing-kpis.test.mjs`
- [X] T011 [US1] Write failing tests for the edge cases: top 10% of 1, 10 and 11 accounts gives groups of 1, 1 and 2; a tie at the edge; a notebook with only refused attempts; a notebook that was only deleted; one account with several notebooks; and 5 active notebooks without attempts give 0.0% adoption and "not available" for the rest (`FR-BI-01`, FR-004, FR-006) in `scripts/test/pricing-kpis.test.mjs`
- [X] T012 [US1] Write failing tests for an account list: with 20 listed and 2 other active accounts, no usage value includes the others and the count of 2 is returned; an unknown or inactive listed account is counted as inactive (`FR-BI-01`, FR-005) in `scripts/test/pricing-kpis.test.mjs`

### Implementation for User Story 1

- [X] T013 [US1] Implement the usage part of `calculateKpis`. Shares keep numerator and denominator, and a missing value is `{ status: "not_available", reason }` (`FR-BI-01`, FR-001 to FR-004, FR-006) in `business-intelligence/pricing/kpis.mjs` (T010, T011 green)
- [X] T014 [US1] Implement the account list: filter events by account and AI calls by notebook, and return the numbers of other active and inactive listed accounts (`FR-BI-01`, FR-005; R5) in `business-intelligence/pricing/kpis.mjs` (T012 green)

**Checkpoint**: All usage values of the promo week are correct.

---

## Phase 4: User Story 2 - Know what a useful answer costs (Priority: P1)

**Goal**: Trustworthy cost per answer, unpaid share and cost by feature, in both reports (`FR-BI-02`).

**Independent Test**: Every cost value of the promo week matches its expected result. Removing one price stops the calculation and names the model.

### Tests for User Story 2 (write first, see them fail — `CC-02`)

- [X] T015 [P] [US2] Write failing tests for prices: the $0.0112 example with cached tokens charged once; reasoning tokens charged only as output; price 0 accepted, a negative price rejected; six decimal places accepted, seven rejected; missing source, currency or start date rejected; two entries with the same model, currency and `validFrom` rejected; model names match exactly; an entry without cached input and output prices is accepted, and tokens of those kinds are then reported as missing a price; 4 document recognition calls at $10.00 per 1,000 pages cost exactly $0.60; a call on the start date uses the new price and one on the day before uses the old one (`FR-BI-02`, FR-008, FR-009) in `scripts/test/pricing-prices.test.mjs`
- [X] T016 [US2] Write failing tests for all 2a to 2d, 3a and 3b values of the expected results and the separate $0.0250 for cancelled attempts; the known wrong values $0.0149 and $0.0117 must not appear, and the four groups add up exactly to total AI cost (`FR-BI-02`, FR-010 to FR-014, SC-001, SC-004) in `scripts/test/pricing-kpis.test.mjs`
- [X] T017 [US2] Write failing tests for assigning cost: `notes_assistant` always counts as Chat; follow-ups belong to the latest earlier answer in the same notebook, also across midnight at both ends of the period, and are "not assigned" without one; chat calls without an event are "cancelled" in a finished request and "not assigned" otherwise; an attempt that fails before any AI call costs 0; an attempt that starts before midnight and is recorded after it belongs to the later day; an unlisted feature appears under Other by name (`FR-BI-02`, FR-010, FR-012, FR-013, FR-017) in `scripts/test/pricing-kpis.test.mjs`
- [X] T018 [US2] Write failing tests for missing and mixed data: a model without a price and a model with a price only in another currency each stop the calculation and are named, while unused prices in another currency change nothing; a document recognition call without a price stops the calculation, no call needs no price and costs 0, and a failed call counts like any other; with an account list, document recognition still covers the whole environment; without a bill, only hosting and the full cost are "not available" and Chat's share is still returned; no answered attempt means no cost per answer; with two models whose prices change on different later dates, the next date is used and shown, and a change within the period is not "later"; the number of failed AI calls is returned; with an account list, no token value includes other accounts and calls in a notebook without events are shown as "unknown account" (`FR-BI-02`, FR-005, FR-009, FR-015, FR-016, FR-018, FR-019, FR-020, SC-002) in `scripts/test/pricing-kpis.test.mjs`
- [X] T019 [P] [US2] Write failing tests for the bill: exact period, amounts before credits, `app=everlast-lm` as hosting, Vertex AI and Document AI left out, other services named but not added; hosting is "not available" with the reason without an entry for the last day or in another currency (`FR-BI-02`, FR-014, FR-018, FR-020; R8) in `scripts/test/pricing-billing.test.mjs`
- [X] T020 [P] [US2] Change the existing report's tests and see them fail: cached tokens are charged once, and an unknown model shows "no price", is left out of the total and adds a warning (`FR-BI-02`, FR-008, FR-016; R6) in `scripts/test/bi-report.test.mjs`

### Implementation for User Story 2

- [X] T021 [US2] Implement `loadPrices`, `priceFor`, `tokenCost` and `pageCost` with whole-number arithmetic (`BigInt`) (`FR-BI-02`, FR-008, FR-009, FR-016; R6, R7) in `business-intelligence/pricing/prices.mjs` (T015 green)
- [X] T022 [US2] Enter the dollar list prices of the deployed models and of the models in the current table, each checked on Google's pricing page and with source and start date, including the change on 2027-01-01 (`FR-BI-02`, FR-009, FR-015) in `business-intelligence/pricing/prices.json`
- [X] T023 [US2] Implement the cost part of `calculateKpis`: assignment, groups, later price, cancelled, not assigned and unknown account (`FR-BI-02`, FR-010 to FR-019; R4, R5) in `business-intelligence/pricing/kpis.mjs` (T016, T017, T018 green)
- [X] T024 [US2] Extend `queryBilling` with an exact period and the hosting rules, without changing the existing report's result (`FR-BI-02`, FR-014, FR-018, FR-020; R8) in `business-intelligence/scripts/google-api.mjs` (T019 green)
- [X] T025 [US2] Use the shared price list in dollars and remove the old price table and its fallback (`FR-BI-02`, FR-008, FR-016; R6) in `business-intelligence/scripts/bi-report.mjs` and `business-intelligence/scripts/render-html.mjs` (T020 green)

**Checkpoint**: All values of the promo week are correct, and the existing report no longer borrows prices.

---

## Phase 5: User Story 3 - Decide from one short report (Priority: P1) 🎯 MVP

**Goal**: One file that gives the CEO the rating, the reasons and the limits (`FR-BI-03`).

**Independent Test**: `pnpm bi:pricing --synthetic` creates the report without a network connection: "Watchlist", two reasons, "Synthetic data", correct order, at most 600 words.

### Tests for User Story 3 (write first, see them fail — `CC-02`)

- [X] T026 [P] [US3] Write failing tests for every threshold in the spec, exactly on it and just beside it, including exactly 90% and 89.96%; the worst rating wins and ties name all KPIs; samples of 29 and 30 notebooks and of 199 and 200 attempts; an unrated KPI allows "Watchlist" at best; a small sample and an unrated KPI are named as reasons, but not when a KPI is a "Blocker"; the promo week is "Watchlist" because of 87.0% and 75.0% (`FR-BI-03`, FR-024 to FR-026, SC-002) in `scripts/test/pricing-ratings.test.mjs`
- [X] T027 [P] [US3] Write failing tests for the page: rating, reasons, period, sample and label come first; the four answers follow in order, each starting with a sentence; the stated limits, including that Chat's own counter-questions count as answers; ratings appear as text; 89.96% is shown with enough decimals; 1b says it rests on two accounts; the label is in the print layout; hosting is an estimate for the whole environment; document recognition is an upper estimate of 15 pages per call; at most 600 words; no script and no external address (`FR-BI-03`, FR-020 to FR-023, FR-027, FR-028, SC-005 to SC-007) in `scripts/test/pricing-render.test.mjs`
- [X] T028 [P] [US3] Write failing tests for the command: options and exit codes 0, 1 and 2 of `contracts/cli.md`; periods of 1 and 90 days accepted, 0 and 91 rejected; yesterday accepted as the last day, today rejected; an empty account file rejected; `--synthetic` works only with `--out` and never uses the network or sign-in (`FR-BI-01`, `FR-BI-03`, FR-021, FR-032) in `scripts/test/pricing-report.test.mjs`
- [X] T029 [US3] Write failing tests for the files: `data.json` has every field and KPI of `contracts/report-data.md`; two runs differ only in `createdAt`; each run gets its own folder; a failure during writing leaves no partial folder and earlier reports unchanged; neither file nor any message contains the planted IDs, email address, title, question or trace ID (`FR-BI-03`, `NFR-SEC-01`, FR-021, FR-030, FR-031, SC-008) in `scripts/test/pricing-report.test.mjs`

### Implementation for User Story 3

- [X] T030 [P] [US3] Implement `rateReport` with comparisons by multiplication (`FR-BI-03`, FR-024 to FR-026; R7) in `business-intelligence/pricing/ratings.mjs` (T026 green)
- [X] T031 [P] [US3] Implement `renderPricingReport` from the content of `data.json` only: built-in styles, SVG charts, a content security policy that blocks the network, print layout, and 390 px and 1440 px width (`FR-BI-03`, FR-020 to FR-029; R9) in `business-intelligence/pricing/render.mjs` (T027 green)
- [X] T032 [US3] Implement `runPricingReportCli`: options, order of steps, neutral labels, and writing to a temporary folder that is renamed when complete. For now, only `--synthetic` creates a report (`FR-BI-03`, FR-021, FR-028, FR-030 to FR-032) in `business-intelligence/scripts/pricing-report.mjs` (T028, T029 green)
- [X] T033 [US3] Add the `bi:pricing` command (`FR-BI-03`) in `package.json`

**Checkpoint**: MVP. The CEO's report can be shown with synthetic data (`Gate v4.6` #1 and #2).

---

## Phase 6: User Story 4 - Report on real telemetry from the cloud (Priority: P2)

**Goal**: The same report from telemetry recorded on `dev`, checked against the simulation's own count (`FR-BI-01`, `FR-BI-03`, `Gate v4.6` #3).

**Independent Test**: Run one short day twice against a local copy. No question is asked again, and the log matches the recorded usage events.

### Tests for User Story 4 (write first, see them fail — `CC-02`)

- [X] T034 [P] [US4] Write failing tests for complete reading: several pages; waiting and retrying at the quota; a page that stays missing; a period that starts exactly 30 × 24 hours before the current time and one that starts a second earlier; a period without any `dev` event; exactly 1% fewer tokens than the metric accepted and slightly more rejected; one attempt fewer than the action metric rejected. Each rejection names the missing data (`FR-BI-01`, FR-007; R2, R3) in `scripts/test/pricing-telemetry.test.mjs`
- [X] T035 [P] [US4] Write failing tests for reports from `dev`: "Simulated usage" in the page and the data file, with no option to change it; planned and measured values are named; euros are used, and a model with only a dollar price stops the report; the numbers of left-out and inactive accounts are shown; every request only reads (`FR-BI-01`, `FR-BI-02`, `FR-BI-03`, FR-005, FR-009, FR-028, FR-029, FR-032) in `scripts/test/pricing-report.test.mjs`
- [X] T036 [P] [US4] Write failing tests for the simulation's limits: only a local copy or `dev` is accepted, and both addresses must be the same environment; `dev` needs `--confirm-cloud-run` and the planned UTC date, and the run stops when that date ends; a plan without limits is refused; the run stops at its limits on attempts, time and consecutive failures; sign-in data never appears in the log or in messages (`Gate v4.6` #3, `NFR-SEC-01`, `D24`, FR-034, FR-035) in `scripts/test/usage-simulation.test.mjs`
- [X] T037 [US4] Write failing tests for the log and the comparison: one line per attempt with the fields of `data-model.md`; a started question is never asked again when the day continues; an attempt without a visible result is logged as `unknown`; `compare` returns 0 for equal counts and 1 with the difference per outcome or with unknown results; `accounts` finds IDs through the logged notebooks and prints none (`Gate v4.6` #3, `NFR-SEC-01`, FR-033) in `scripts/test/usage-simulation.test.mjs`, and add that file to `test:scripts` in `package.json`

### Implementation for User Story 4

- [X] T038 [US4] Add paging, waiting, retries and the completeness checks to `readDataset` (`FR-BI-01`, FR-007; R2, R3) in `business-intelligence/pricing/telemetry.mjs` (T034 green)
- [X] T039 [US4] Connect sign-in, telemetry, billing, the account list and the fixed "Simulated usage" label to the command (`FR-BI-01`, `FR-BI-02`, `FR-BI-03`, FR-005, FR-028, FR-029) in `business-intelligence/scripts/pricing-report.mjs` and `business-intelligence/pricing/render.mjs` (T035 green)
- [X] T040 [P] [US4] Implement reading and checking the plan, and write a proposed week with personas, notebooks, documents, questions per day and limits, but without dates, account names or sign-in data (`Gate v4.6` #3, FR-034, FR-035) in `scripts/usage-simulation/plan.mjs` and `scripts/usage-simulation/week.json`
- [X] T041 [P] [US4] Implement the log, the saved progress and the comparison, stored under the ignored folder `reports/usage-simulation/` (`Gate v4.6` #3, FR-033) in `scripts/usage-simulation/log.mjs`
- [X] T042 [US4] Implement the runner for API and browser questions, using `scripts/cloud-dev/{api,stages}.mjs` and Playwright (`Gate v4.6` #3, FR-034; R11) in `scripts/usage-simulation/runner.mjs`
- [X] T043 [US4] Implement `runSimulationCli` with `run`, `check`, `accounts` and `compare`, and add the `simulate:usage` command (`Gate v4.6` #3, FR-033 to FR-035) in `scripts/usage-simulation/cli.mjs` and `package.json` (T036, T037 green)
- [X] T044 [US4] Rehearse one short day twice against a local copy with fake AI models. Count the `chat.turn` events in the output of the local API per outcome, compare them with the log and record the result (`Gate v4.6` #3) in `specs/023-chat-monetization-report/validation.md`

**Checkpoint**: The report can read `dev`, and the simulation is ready. It has not run on `dev`.

---

## Phase 7: Polish & Release Evidence

**Purpose**: Documentation, final checks, and the evidence that needs the owner.

### Before the pull request

- [X] T045 [P] Describe both reports, the price list and how to update it (`FR-BI-02`, `FR-BI-03`) in `business-intelligence/README.md`
- [X] T046 Review the final diff by hand against the plan's boundary table: import directions, no import from `apps/` or `packages/`, no cycle. Record `check:architecture` as UNAVAILABLE for these paths (`FR-BI-01..03`, `CC-09`) in `specs/023-chat-monetization-report/validation.md`
- [X] T047 Bring anything learned while building back into the spec, the requirement card and `D34`, then run `/speckit-analyze` again if a requirement changed (`FR-BI-01..03`, `CC-01`) in `specs/023-chat-monetization-report/spec.md`, `spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md` and `docs/solution-architecture.md`
- [X] T048 Run sections 1 and 5 of `quickstart.md`, `pnpm test:e2e`, `pnpm eval:deterministic`, `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` and `pnpm bi:report:demo`, and record each result, including anything UNAVAILABLE (`Gate v4.6` #1, #2, #4, SC-009, SC-010) in `specs/023-chat-monetization-report/validation.md`
- [X] T054 Write failing tests for the page after the owner's review: four key values in boxes on top, rated KPIs with targets below, one kind of value per table column, reasons for missing values below the table, colours equal to the application's (`FR-BI-03`, FR-022, FR-023, SC-007) in `scripts/test/pricing-render.test.mjs`
- [X] T055 Rebuild the page in the application's design (`FR-BI-03`, FR-021 to FR-023, FR-028; R9) in `business-intelligence/pricing/render.mjs` and `business-intelligence/pricing/page-style.mjs`, with the two fonts in `package.json` (T054 green)
- [X] T056 Write failing tests for the owner's second review: validity of the current prices instead of an empty row, costs sorted, no headers above a single value column, and the note on final hosting amounts (`FR-BI-02`, `FR-BI-03`, FR-015, FR-023, FR-027) in `scripts/test/pricing-kpis.test.mjs` and `scripts/test/pricing-render.test.mjs`
- [X] T057 Implement these changes (`FR-BI-02`, `FR-BI-03`, FR-015, FR-023, FR-027) in `business-intelligence/pricing/{kpis,report-data,render,page-style}.mjs` (T056 green)
- [X] T049 OWNER: Read the synthetic report offline, at both widths and in the print preview. Let someone without a technical background find the rating and reasons in under 3 minutes (`FR-BI-03`, SC-006, SC-007) in `specs/023-chat-monetization-report/validation.md`

### Report on `dev`

The owner decided on 2026-12-24 to use the existing usage on `dev` instead of a simulated week. T050 and T052 are therefore closed without being run.

- [X] T050 OWNER: Decide on the data for the CEO's report: the usage recorded on `dev` from 18 to 23 December 2026, no new accounts and no budget (`Gate v4.6` #3, `D24`) in `specs/023-chat-monetization-report/validation.md`
- [X] T051 Euro prices for the deployed models and for document recognition with their source, read from Google's price list instead of entered by the owner (T067). The price is per 1,000 pages (`FR-BI-02`, FR-009, FR-015) in `business-intelligence/pricing/prices.json`
- [X] T052 Not run: the simulated week. The plan stays in the repository without a start date, so it cannot run on `dev` (`Gate v4.6` #3, FR-035) in `scripts/usage-simulation/week.json`
- [X] T053 Create the report from the usage on `dev` and compare the pilot's part with its log. Record totals and explained differences only, never raw telemetry (`Gate v4.6` #3, `FR-BI-01..03`, SC-003, SC-008) in `specs/023-chat-monetization-report/validation.md`

---

## Dependencies & Execution Order

```text
Setup → Foundational → US1 → US2 → US3 (MVP) → US4 → Before the pull request → Report on dev
```

- **T001 blocks everything.** The constitution change is a separate pull request.
- **US1 → US2**: Cost per attempt needs the attempts, and both change `kpis.mjs`.
- **US3** needs the values of US1 and US2. Ratings (T026, T030) can start earlier.
- **US4**: The simulation (T036, T037, T040 to T043) needs only Phase 2, because `accounts` uses the reader. It can run beside US2 and US3. The report on `dev` (T035, T039) needs US3.
- **Report on `dev`**: It needs US4 and the corrected wording (T068, T069). `Gate v4.6` #3 is met with T053.
- **Flow-back**: If building shows that a rule is wrong, change the spec and the card first (T047), then the code.

### Parallel opportunities

| When | Tasks at the same time |
| :-- | :-- |
| Foundational | T003 and T004 |
| US1 | None. All tasks share two files |
| US2 | T015, T019 and T020 |
| US3 | T026, T027 and T028, then T030 and T031 |
| US4 | T034, T035 and T036, then T040 and T041 |

## Implementation Strategy

1. **MVP first**: Phases 1 to 5 give a complete report with synthetic data and close `Gate v4.6` #1 and #2.
2. **Then real telemetry and simulation** (Phase 6), rehearsed locally at no cost.
3. **Then the CEO's report** from the usage recorded on `dev`.
4. **Commits**: For each story, commit the failing tests first and save their output in `validation.md`. Commit the implementation afterwards.

## Requirement Coverage

| Requirements | Tests | Implementation |
| :-- | :-- | :-- |
| FR-001 to FR-004, FR-006 (`FR-BI-01`) | T005, T006, T010, T011 | T008, T013 |
| FR-005 (`FR-BI-01`) | T012, T018, T035 | T014, T023, T039 |
| FR-007 (`FR-BI-01`) | T034 | T038 |
| FR-008, FR-009, FR-016 (`FR-BI-02`) | T015, T018, T020, T035 | T021, T022, T025, T039, T051 |
| FR-010 to FR-013, FR-015, FR-017, FR-019 (`FR-BI-02`) | T016, T017, T018 | T023 |
| FR-014, FR-018, FR-020 (`FR-BI-02`) | T005, T015, T016, T018, T019, T027 | T008, T021, T023, T024, T031 |
| FR-021 to FR-023, FR-027 (`FR-BI-03`) | T027, T028, T029, T054, T056 | T031, T032, T033, T055, T057 |
| FR-024 to FR-026 (`FR-BI-03`) | T026 | T030 |
| FR-028, FR-029 (`FR-BI-03`) | T027, T035 | T031, T032, T039 |
| FR-030 to FR-032 (`FR-BI-03`, `NFR-SEC-01`) | T005, T028, T029, T035 | T008, T032, T039 |
| FR-033 to FR-035 (`Gate v4.6` #3) | T036, T037 | T040 to T043 |
| SC-001 to SC-010 | T010, T016, T018, T026, T027, T029 | T044, T048, T049, T053 |

## Architecture Task Coverage (mandatory; CC-09)

| Point | Tasks |
| :-- | :-- |
| Behaviour is fixed by tests before code moves (`FR-BI-02`, `FR-BI-03`) | T002, T003, T004 with the existing `scripts/test/bi-report.test.mjs` |
| Every module of the plan's boundary table has a task | `google-api` T003, T024 · `html` T004 · `telemetry` T008, T038 · `promo-week` T009 · `kpis` T013, T014, T023 · `prices` T021, T022 · `ratings` T030 · `render` T031 · command T032, T039 · simulation T040 to T043 |
| Dependency directions on the final diff | T046, by hand. The automated check is UNAVAILABLE for these paths |
| Authorization, scope snapshots, transactions, quotas, cancellation, publication | Not touched. No file in `apps/` or `packages/` changes |
| Legacy exceptions | None used, none added |

## Phase 8: Convergence

- [X] T058 Repeat the boundary review on the final diff, because `page-style.mjs` and the two font packages were added after T046 (`FR-BI-03`), in `specs/023-chat-monetization-report/validation.md` per plan: Dependency review, `CC-09` (partial)
- [X] T059 Give `nextPriceDate` and `laterCostPerAnswer` one correct comment each (`FR-BI-02`) in `business-intelligence/pricing/kpis.mjs` per FR-015 (partial)

## Phase 9: Code Review

Findings of the code review of pull request 283. The tests came first.

- [X] T060 Use the exact median in the sentence about typical use (`FR-BI-01`, `FR-BI-03`) in `business-intelligence/pricing/render.mjs`
- [X] T061 Show amounts for scanned pages with at least two decimals (`FR-BI-02`, `FR-BI-03`) in `business-intelligence/pricing/render.mjs`
- [X] T062 Wait for a slow billing query instead of reading it as an empty bill (`FR-BI-02`, FR-018) in `business-intelligence/scripts/google-api.mjs`
- [X] T063 Repeat the same upload request when a day continues, so that no document is added twice (`Gate v4.6` #3, FR-033) in `scripts/usage-simulation/runner.mjs`, `scripts/usage-simulation/user.mjs` and `scripts/cloud-dev/stages.mjs`
- [X] T064 Let a browser question that cannot be typed or sent fail alone (`Gate v4.6` #3, FR-033) in `scripts/usage-simulation/user.mjs`
- [X] T065 Write failing tests that use Google's client library against a local stand-in, and tests for prices from Google's price list (`FR-BI-02`, FR-009, FR-015, FR-016, FR-018) in `scripts/test/{pricing-billing,pricing-catalog,pricing-report,pricing-prices,bi-report}.test.mjs`
- [X] T066 Read the bill with `@google-cloud/bigquery` instead of own requests, as the owner asked in the review (`FR-BI-02`, FR-014, FR-018) in `business-intelligence/scripts/google-api.mjs`
- [X] T067 Add `pnpm bi:prices`, which reads the euro prices from Google's price list (`FR-BI-02`, FR-009, FR-015) in `business-intelligence/pricing/catalog.mjs` and `business-intelligence/scripts/update-prices.mjs`

## Phase 10: Existing usage instead of a simulated week

- [X] T068 Write failing tests: the report from `dev` says that the usage came from tests, and the price list starts on 2026-12-18 (`FR-BI-02`, `FR-BI-03`, FR-009, FR-029) in `scripts/test/pricing-report.test.mjs` and `scripts/test/pricing-prices.test.mjs`
- [X] T069 Change the wording and the start date of the euro prices, which the bill confirms (`FR-BI-02`, `FR-BI-03`, FR-009, FR-029) in `business-intelligence/pricing/report-data.mjs` and `business-intelligence/pricing/prices.json` (T068 green)
- [X] T070 Write a failing test: the database, servers and storage count as hosting without a label, but not with the label of another app (`FR-BI-02`, FR-014, FR-020) in `scripts/test/pricing-billing.test.mjs`
- [X] T071 Count them as hosting, because the bill shows Cloud Run without labels (`FR-BI-02`, FR-014, FR-020) in `business-intelligence/scripts/google-api.mjs` (T070 green)

## Phase 11: Real guests on `dev`

- [X] T072 Write failing tests: a report on invited guests has the label "Guest usage", counts neither own accounts nor test invitations, charges no document recognition, accepts only the list of the guest tool, and later periods must say whose usage they cover (`FR-BI-01..03`, `FR-GA-01`, `FR-GA-05`, `NFR-SEC-01`, FR-005, FR-028, FR-029) in `scripts/test/pricing-report.test.mjs`
- [X] T073 Add `--guests` and the label (`FR-BI-01..03`, `FR-GA-01`, FR-005, FR-028, FR-029) in `business-intelligence/scripts/pricing-report.mjs` and `business-intelligence/pricing/report-data.mjs` (T072 green)
- [X] T074 Describe the guest report in `business-intelligence/README.md`, `contracts/`, the FR card and `D34` (`CC-01`, `FR-BI-03`)
