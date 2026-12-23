# Quickstart: Checking the Pricing Report (Package 4.6.1)

**Spec**: [spec.md](spec.md) | **Commands**: [contracts/cli.md](contracts/cli.md) | **SRS IDs**: `FR-BI-01..03`, `Gate v4.6`

## 1. Calculations (`Gate v4.6` #1 and #2, no cloud, no cost)

```bash
pnpm test:scripts
```

```bash
pnpm bi:pricing --synthetic
```

**Expected:** All tests pass. The report shows "Watchlist" and "Synthetic data", and its values match the [expected results](../../spec/requirements/v4.6/promo_week_dataset.md#expected-results).

## 2. Reading the report (`FR-BI-03`, by hand, once before release)

1. Turn off the network and open `report.html`. Everything is visible.
2. Look at it at 390 px and 1440 px width. Nothing is cut off, and each rating is readable without colour.
3. Open the print preview. The data label is on every page.
4. Give it to someone without a technical background. They find the overall rating and its reasons in under 3 minutes.

## 3. Simulation against a local copy (`Gate v4.6` #3, no cost)

Start the local application with its fake AI models. Then run one short day of the plan twice. The second run must not ask any question again, and the log must match the `chat.turn` usage events in the output of the local application, counted per outcome.

## 4. Simulated week on `dev` (`Gate v4.6` #3)

**Needs the owner's approval of dates, accounts and budget (`D24`).**

1. Set `startDate` in `scripts/usage-simulation/week.json`, set the sign-in data of each account in the environment and run `pnpm simulate:usage check`.
2. Enter the euro prices of the models and of document recognition in `business-intelligence/pricing/prices.json`.
3. Each day: start the database, run `pnpm simulate:usage run --day <n> --confirm-cloud-run`, then pause the database.
4. After the last day, wait until the bill contains it. Only hosting needs the bill. Create the report within 30 days of the first day.
5. Create the account list, the report and the comparison.

**Expected:** At least 30 active notebooks and 200 attempts, the label "Simulated usage", and the same attempts per outcome as in the log.

## 5. Existing features (`Gate v4.6` #4)

```bash
pnpm lint
```

```bash
pnpm test
```

```bash
pnpm test:e2e
```

```bash
pnpm eval:deterministic
```

The existing `pnpm bi:report:demo` must still work. Its AI cost now uses the shared price list.
