# Contract: Commands (`FR-BI-01..03`, `Gate v4.6` #3)

## `pnpm bi:pricing`

Creates one pricing report. Read-only.

| Option | Meaning | Default |
| :-- | :-- | :-- |
| `--synthetic` | Use the promo week, its dates and its made-up prices. No sign-in and no network. Cannot be combined with other options, except `--out` | Off |
| `--from <date> --to <date>` | First and last UTC day, both included. 1 to 90 days, not later than yesterday | Last 7 full days |
| `--accounts <file>` | Local file with one internal account ID per line. At least one. Only own accounts, because the label is "Simulated usage" | All accounts, for periods before 2026-12-30 |
| `--guests <file>` | Report on invited guests only, with the label "Guest usage". The file is the output of `guest-admin list --json`. Invitations with a note that starts with `smoke-test` are left out. Cannot be combined with `--accounts` | Off |
| `--billing-table <id>` | Billing export, as for `pnpm bi:report`. Also read from `EVERLAST_BI_BILLING_TABLE` | Hosting and estimated full cost "not available" |
| `--project <id>` | Google Cloud project | As for `pnpm bi:report` |
| `--out <dir>` | Parent folder of the report folder | `business-intelligence/reports/pricing/` |

Only `dev` can be read, because the labels are defined only for `dev` and the synthetic data. The command ignores telemetry of all other services in the project and creates no report if nothing is left. There is no option to remove or change the label: it follows from the source of the data.
Guests can use `dev` since 2026-12-30, and telemetry does not tell them apart from own accounts. Later periods therefore need `--accounts` or `--guests`.
A period of up to 90 days is valid, but telemetry older than 30 × 24 hours no longer exists. In that case the command stops and says so.

| Exit code | Meaning |
| :-- | :-- |
| 0 | Report created. The paths and the overall rating are printed |
| 1 | No report. The message names what is missing, for example the model without a price |
| 2 | Wrong option |

The output folder is `<from>_<to>-<synthetic, simulated or guests>-<creation time>/` with `report.html` and `data.json`. An existing folder is never changed.
Messages contain no token, internal ID or telemetry content.

## `pnpm bi:prices`

Reads the euro prices of the models on `dev` and of document recognition from Google's price list and saves changed prices in `business-intelligence/pricing/prices.json`. It has no options.

- Older prices stay, because older usage keeps its price. If nothing has changed, the file stays the same.
- It uses the same sign-in as the reports. The Cloud Billing API need not be enabled in the project.
- Exit code 1 if a price is missing or unexpected, for example with another unit. The file is then not changed.

## `pnpm simulate:usage`

Uses the application like a user, for one day of the plan.

| Command | Purpose |
| :-- | :-- |
| `run --day <n>` | Runs day n of the plan and continues an interrupted day |
| `check` | Signs in with each account and does nothing else |
| `accounts --out <file>` | Writes the internal IDs of the simulated accounts to a local file for `--accounts` |
| `compare --report <data.json>` | Compares attempts per outcome with the report. Attempts with an unknown result are listed separately. Exit code 1 if anything differs or is unknown |

- `--plan <file>` uses another plan than `scripts/usage-simulation/week.json`, for example for a rehearsal. `--state <dir>` uses another folder for the log than `reports/usage-simulation/<local or dev>/`.
- The date of day 1 is `startDate` in the plan. The proposed week has none, so it cannot run on `dev` until the owner sets it.
- Exit codes are the same as for `pnpm bi:pricing`. A run that stopped at a limit returns 1.
- Targets come from `SIMULATION_API_URL` and `SIMULATION_WEB_URL`. Only a local copy and the `dev` services are accepted. Both must be the same environment.
- A run on `dev` needs `--confirm-cloud-run`. It starts only on the UTC date planned for that day and stops when that date ends. The command never starts the database.
- Sign-in data comes from the environment only and is never logged.
- The run stops at its limits on attempts, time and consecutive failures. The limits are part of the plan, and a run without limits is refused.
