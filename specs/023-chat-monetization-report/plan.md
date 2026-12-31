# Implementation Plan: Chat Pricing Insights (Package 4.6.1)

**Branch**: `023-chat-monetization-report` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)
**Package Source**: `spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md`
**SRS IDs in Scope**: `FR-BI-01`, `FR-BI-02`, `FR-BI-03`; used: `NFR-OBS-02`, `NFR-OBS-04`, `NFR-OBS-05`, `NFR-SEC-01` | **Release Gate**: `Gate v4.6`
**Input**: Feature specification from `/specs/023-chat-monetization-report/spec.md`

## Summary

The owner runs one local command and gets a short report for the CEO: how much Chat is used, what a useful answer costs, and whether Chat is ready to be
priced (`FR-BI-01..03`). It reads the telemetry the application already records and joins usage events with AI calls by trace ID. A second command
can simulate use on `dev`. The CEO's report does not need it: it uses what `dev` recorded from 18 to 23 December 2026 (`Gate v4.6` #3, decided on 2026-12-24). A synthetic week with known results tests the calculations (`Gate v4.6` #1).

The application, its database and the cloud infrastructure do not change. The decisions are in [research.md](research.md) and `D34`.

## Technical Context

**Language/Version**: JavaScript modules (`.mjs`) with JSDoc on Node.js 24 or later, like all root scripts and the existing BI report
**Primary Dependencies**: Google's client libraries `@google-cloud/bigquery` and `@google-cloud/billing`, and `google-auth-library`, which the application already uses. All three only in the root, for local commands. The two font packages of the application are also listed in the root. Node's built-in `fetch` and test runner, the installed Playwright, and `gcloud` for sign-in
**Storage**: Local files only. Reports and simulation logs are ignored by Git
**Authentication & Residency**: The owner's own Google sign-in, read-only. Telemetry stays where `D28` places it (`D3`). Region exceptions: none
**Testing**: `node --test` through `pnpm test:scripts`, which CI already runs. Google APIs are replaced by stubs
**Execution Model**: Deterministic pipeline: read, join, calculate, rate, render. No AI model is called
**Performance Goals**: None in the package. Expected: under a minute for the synthetic report, a few minutes for a week from `dev` because of Google's read quota
**Constraints**: 1 to 90 full UTC days, telemetry kept for 30 days, at most 600 words of running text, 390 px and 1440 px width
**Within-Release Prerequisites**: Package 4.5.7 signals and a passed `Gate v4.5`. `C-01..C-03` are not used

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Every design element cites its SRS ID. Findings from research (R3, R4, R5, R6, R8) are flowed back to the spec, the FR card and `D34` |
| `CC-02` | **II. Test-First** | PASS | PASS | Expected results were written before any code. Tasks must order failing tests first for every requirement, scenario and limit |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | Not affected: no source content is read. The simulation uses the public interface, which applies `C-02` as for any user |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | Not affected: no answers are created or shown. Questions and answers in `dev` traces are dropped while reading (R9) |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | `C-01..C-03` unchanged. Deterministic pipeline, no agent |
| `CC-06` | **V. Release & Package Order** | PASS, with a condition | PASS | Constitution 3.1.0 lists `v4.6` after `v4.5`, and `Gate v4.5` is recorded as passed. Both were merged into this branch before implementation started |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Read-only access with the owner's sign-in. No new role, secret or storage. Output has neutral labels only |
| `CC-08` | **Platform & Cost** | PASS | PASS | Three development dependencies of the root, chosen by the owner in the review. No new service or fixed cost, and nothing is added to the application. Running the simulation on `dev` would need its own budget approval (`D24`). KPI sanity check: 0 failures |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS (manual) | PASS (manual) | Boundary inventory below. The automated checker covers `apps/` and `packages/` only, so it is UNAVAILABLE for these scripts |

## Architecture Boundary Evidence (mandatory; CC-09)

Owner of every row: the project owner (single developer).

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-BI-01..03` | `business-intelligence/scripts/pricing-report.mjs` | Command: options, order of steps, exit codes, writing the folder | `runPricingReportCli` | Called by `package.json` and tests. May import all modules below | This file | `scripts/test/pricing-report.test.mjs` |
| `FR-BI-01`, `FR-BI-02` | `business-intelligence/pricing/telemetry.mjs` | Adapter: reads events, AI calls and document recognition calls, keeps allowed fields only, checks completeness | `readDataset` with `fetch` passed in, `IncompleteDataError` | No imports. The command passes in the sign-in | `pricing-report.mjs` | `scripts/test/pricing-telemetry.test.mjs`: pages, quota, missing data, other environments, dropped content |
| `FR-BI-01`, `FR-BI-02` | `business-intelligence/pricing/kpis.mjs` | Calculation only, no input or output | `calculateKpis` | Imports `prices.mjs` | `pricing-report.mjs` | `scripts/test/pricing-kpis.test.mjs`: all expected results |
| `FR-BI-02` | `business-intelligence/pricing/prices.mjs`, `prices.json` | Checks the price list, finds the valid price, calculates cost | `readPriceList`, `loadPrices`, `priceFor`, `tokenCost`, `pageCost`, `PriceError` | Used by both reports. No imports | Both commands | `scripts/test/pricing-prices.test.mjs` |
| `FR-BI-02` | `business-intelligence/pricing/catalog.mjs` | Turns entries of Google's price list into price entries. Calculation only | `CATALOG_SKUS`, `pricesFromCatalog`, `mergePrices` | Imports `prices.mjs` | `update-prices.mjs` | `scripts/test/pricing-catalog.test.mjs` |
| `FR-BI-02` | `business-intelligence/scripts/update-prices.mjs` | Command: reads the price list and saves changed prices in `prices.json` | `runUpdatePricesCli` | Imports `catalog.mjs`, `prices.mjs`, `google-api.mjs` | This file | `scripts/test/pricing-catalog.test.mjs` |
| `FR-BI-03` | `business-intelligence/pricing/ratings.mjs` | Thresholds, minimum sample, overall rating | `rateReport`, `roundedPercent` | No imports | `pricing-report.mjs` | `scripts/test/pricing-ratings.test.mjs`: every threshold and its neighbours |
| `FR-BI-03`, `NFR-SEC-01` | `business-intelligence/pricing/report-data.mjs` | Builds the content of `data.json`: exact values as text, neutral labels, stated limits | `buildReportData` | Imports `ratings.mjs`, `scripts/html.mjs` | `pricing-report.mjs` | `scripts/test/pricing-report.test.mjs`, `scripts/test/pricing-render.test.mjs` |
| `FR-BI-03`, `NFR-SEC-01` | `business-intelligence/pricing/render.mjs` | Turns `data.json` into HTML | `renderPricingReport` | Imports `page-style.mjs` and `scripts/html.mjs` | `pricing-report.mjs` | `scripts/test/pricing-render.test.mjs`: order, labels, words, comparable columns, no network, no private content |
| `FR-BI-03` | `business-intelligence/pricing/page-style.mjs` | Styles and fonts of the page. Colours are a copy of the application's | `STYLE`, `TOKENS` | Reads the two font packages. No import from `apps/` | `render.mjs` | `scripts/test/pricing-render.test.mjs`: every colour equals the one in `apps/web/src/app/globals.css` |
| `Gate v4.6` #1 | `business-intelligence/pricing/promo-week.mjs` | Creates the synthetic week in the format of the Google APIs | `promoWeek` | Used by `--synthetic` and tests | `pricing-report.mjs` | `scripts/test/pricing-telemetry.test.mjs`, `scripts/test/pricing-kpis.test.mjs` |
| `FR-BI-02` | `business-intelligence/scripts/google-api.mjs` | Adapter: sign-in, project, billing query and access to Google's price list | `resolveAccessToken`, `resolveProjectId`, `createBigQuery`, `createCatalog`, `queryBilling`, `queryHosting` | Used by both reports and `update-prices.mjs`. Imports Google's client libraries | The three commands | Existing `scripts/test/bi-report.test.mjs` must pass before and after the move. `scripts/test/pricing-billing.test.mjs`: exact period and hosting rules |
| `FR-BI-03` | `business-intelligence/scripts/html.mjs` | Escaping and number formats, moved out of `render-html.mjs` | `escapeHtml`, `formatNumber`, `formatCurrency` | Used by both renderers | None | Existing `scripts/test/bi-report.test.mjs` |
| `Gate v4.6` #3 | `scripts/usage-simulation/` (`cli.mjs`, `plan.mjs`, `runner.mjs`, `user.mjs`, `log.mjs`, `week.json`) | Simulated users: plan, allowed targets, limits, log, comparison | `runSimulationCli` | Imports `scripts/cloud-dev/{api,stages}.mjs`, Playwright and, only for the `accounts` command, `pricing/telemetry.mjs` and `google-api.mjs`. No application code | `cli.mjs` | `scripts/test/usage-simulation.test.mjs`: targets, limits, continuing, comparison |

- **Workflow ownership**: Authorization, quotas, cancellation and publication stay in the application and are not touched. The report has no write access to anything except its own folder.
- **Simple CRUD rationale**: None added.
- **Dependency review**: New imports exist only between the files above. Nothing in `apps/` or `packages/` imports them, and they import nothing from there. No cycle: the command imports the modules, and the modules do not import the command.
- **Legacy exceptions**: None.
- **Check availability**: `check:architecture` is UNAVAILABLE for these paths. ESLint and Prettier cover them. The dependency review is manual and must be repeated on the final diff.

## Project Structure

### Documentation (this feature)

```text
specs/023-chat-monetization-report/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/           # cli.md, report-data.md
├── checklists/
├── story/               # request, brief, pilot, evidence ledger
└── tasks.md             # created by /speckit-tasks
```

### Source Code

```text
business-intelligence/
├── pricing/             # new: telemetry, kpis, prices, catalog, ratings, report-data, render, page-style, promo-week, prices.json
├── scripts/
│   ├── pricing-report.mjs   # new command
│   ├── google-api.mjs       # moved out of bi-report.mjs
│   ├── html.mjs             # moved out of render-html.mjs
│   ├── bi-report.mjs        # changed: shared prices, no borrowed price, cached tokens once
│   └── render-html.mjs      # changed: shows "no price"
└── README.md            # changed: new command
scripts/
├── usage-simulation/    # new
└── test/                # new: pricing-*.test.mjs, usage-simulation.test.mjs; changed: bi-report.test.mjs
package.json             # changed: bi:pricing, simulate:usage, test:scripts
```

**Structure & File Ownership Decision**: This feature owns `business-intelligence/pricing/` and `scripts/usage-simulation/`. Shared files changed by it are `bi-report.mjs`, `render-html.mjs`, the BI README and `package.json`. Generated files in `business-intelligence/contracts/` and `sql/` are not touched.

**Order of work**: 1. Move the shared code while the existing tests stay green. 2. Prices, KPIs and ratings against the promo week. 3. Report. 4. Reading real telemetry. 5. Simulation. The report can be shown with synthetic data after part 3.

## Risks

| Risk | Answer |
| :--- | :--- |
| Telemetry disappears after 30 days | Create the report within 30 days of the first day. The command stops if data is already gone (R3) |
| The number of scanned pages is not recorded | Every document recognition call counts as 15 pages. This can only make Chat's share look smaller, never larger (R8) |
| No bill for the period | Only hosting and the estimated full cost are "not available". Neither affects the rating |
| Google's read quota slows down a busy week | Wait and retry. If the data stays incomplete, there is no report (R2, R3) |
| Answers on `dev` are slow. In the pilot, 9 of 19 took over 10 seconds | The accounts work one after another. The busiest planned day has 47 questions, so it should take well under the limit of 90 minutes. A day can be continued |
| Failed attempts did not occur in the pilot | Covered by synthetic data. The week reports them only if they really happen (FR-034) |
| Google's price list leaves out the promotion for Gemini 3.8 Flash | `catalog.mjs` states the promotion and its last day. The bill shows it as a credit, so the amount can be checked |

## Complexity Tracking

No violation.

**Addition of 2026-12-31 (T072 to T074, `CC-09`)**: `pricing-report.mjs` reads the list of invited guests as a file, like `--accounts`. It imports nothing from `apps/guest-admin`. No boundary in the table above changes.
