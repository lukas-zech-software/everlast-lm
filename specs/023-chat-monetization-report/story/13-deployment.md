# Merge, release and check

> **Fictional scenario.** The CEO, the company and the users are invented. The merge, the release and the checks are real.

**Nothing was deployed, because this feature does not change the application.** The report is a command that the owner runs on their own computer. It only
reads what the application has already recorded.

## What was merged

| | |
| :-- | :-- |
| Pull request | [283](https://github.com/lukas-zech-software/everlast-lm/pull/283), merged by merge commit on 2026-12-26 at 22:57 UTC |
| Commit | `e6217a585d503eebb13b7ab28d17c66ad4c6c8b8`, with exactly the content that was reviewed |
| Changes in `apps/`, `packages/` and `infra/` | None |
| Checks on `main` after the merge | All passed: [CI](https://github.com/lukas-zech-software/everlast-lm/actions/runs/52021449185), [spec integrity](https://github.com/lukas-zech-software/everlast-lm/actions/runs/52021449182) |
| Release | [v4.6.0](https://github.com/lukas-zech-software/everlast-lm/releases/tag/v4.6.0), published on 2026-12-27 at 03:18 UTC on the merge commit, after the owner approved the notes |

## What `dev` runs

`dev` still runs the version from 2026-12-19 (`fb03db0b`), and its database is stopped. Other work was merged after that version, such as the guest access
of package 4.5.8. It is not on `dev` yet and does not belong to this feature. The report did not need a newer version: it reads the usage that this
version and the one before it recorded.

`/healthz` and `/readyz` were not checked, because no new version was started.

## Check of the merged version

2026-12-26, 23:11 UTC, in a new checkout of the merge commit.

| Check | Result |
| :-- | :-- |
| `pnpm test:scripts` | 319 passed, 0 failed, 1 UNAVAILABLE. That test belongs to the web application and needs a build, which this checkout did not have |
| `pnpm bi:pricing --synthetic` | "Watchlist", with the expected values |
| `pnpm bi:pricing` for 18 to 23 December | "Watchlist". All values are the same as in the [answer to the CEO](16-report.md) |
| `pnpm bi:report:demo` | The older report still works |

Every acceptance scenario of the [specification](../spec.md#user-scenarios--testing-mandatory):

| Scenario | How it was checked | Result |
| :-- | :-- | :-- |
| 1.1 Usage in the promo week | Report: 6 attempts per account, 3 per notebook, top 10% at 75.0%, adoption 70.0% | PASS |
| 1.2 Attempts outside the period | Test | PASS |
| 1.3 No attempts | Test | PASS |
| 2.1 Cost in the promo week | Report: $0.0129 per answer, 9.6% unpaid, $0.0503 with hosting | PASS |
| 2.2 Cost of one call | Test: $0.0112 | PASS |
| 2.3 Later price | Test, and the report from `dev`: €0.0037 now, €0.0069 from 2027-01-01 | PASS |
| 2.4 Missing price | Test | PASS |
| 2.5 Cancelled attempts | Test | PASS |
| 2.6 No hosting cost | Test | PASS |
| 2.7 Document recognition | Test: $0.60 | PASS |
| 3.1 Rating and reasons | Report: "Watchlist" because of 87.0% and 75.0% | PASS |
| 3.2 Sample too small | Test | PASS |
| 3.3 Exactly 90% | Test | PASS |
| 3.4 No internal data | Test, and a search for email addresses and IDs in both reports | PASS |
| 4.1 Report from `dev` | Report: "Simulated usage" beside the rating | PASS |
| 4.2 Only listed accounts | Test | PASS |
| 4.3 Simulation compared with telemetry | Not repeated. Done before the merge, see [validation](../validation.md#rehearsal-of-the-simulation-t044-gate-v46-3) | PASS on 2026-12-23 |
