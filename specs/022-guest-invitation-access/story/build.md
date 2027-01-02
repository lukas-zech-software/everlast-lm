# What was built and how it was checked

> **Fictional scenario.** The CEO, the company and the request are invented. The guests are invented too: automated tests play them. Everything else on this page is real.

**Written:** 2026-12-30, updated on 2027-01-01, from the records in this repository · **Brief:** [02-brief.md](02-brief.md) · **SRS IDs:** `FR-GA-01..06`

**Status: built, tested and merged on 2026-12-22. The fairer allowance was built, tested and deployed to the private `dev` environment on 2026-12-30. Fictional guests, played by
automated tests, used it on 2026-12-31.**

## What changed in the product

[Pull request 275](https://github.com/lukas-zech-software/everlast-lm/pull/275) changed 171 files across the whole application.

| Part | Change |
| :-- | :-- |
| What a guest sees | Invitation, start, welcome, time left, limit reached and expired screens |
| Server | One-time links, sessions that end, and a check of the limit before AI calls |
| Background work | The same check for documents and generated study material, with [one gap](16-report.md#two-gaps-in-the-limit) that is closed now |
| Database | Four new tables and additional account fields |
| Cloud setup | A narrow role that the app uses to start and pause the database, and one new secret. No new service |
| Owner's tool | Create, list and revoke invitations from the command line |

**Two choices carry the design**
([D32](../../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)):

1. **Check the link before starting anything.** The link is checked against a small file, not the database. An invalid link therefore does not start the
   database. A separate gateway service was rejected, because it would be one more thing to run.
2. **Reserve a request before the AI call, settle it afterwards.** Several requests at the same moment cannot slip past the limit of 30 requests. The
   token limit was [less strict](16-report.md#two-gaps-in-the-limit) at first. Counting in memory was rejected, because the count would be lost at every restart.

## What was caught

- **Before the merge:** the first version did not check the limit everywhere, for example when notes were turned into a source. The [comparison with
  the specification](../validation.md#convergence-audit-t046t048) found two gaps of this kind and a missing display of the time left. All three were
  closed.
- **Before the merge:** the automatic security scan found an email check that a crafted input could slow down. It was replaced.
- **After the merge:** the owner's tool updated the database structure before every command, even when it only listed guests.
  [Pull request 279](https://github.com/lukas-zech-software/everlast-lm/pull/279) made it stop and report instead.
- **While this story was written:** [two gaps in the limit](16-report.md#two-gaps-in-the-limit). Both are closed by the change below.

## The fairer allowance (release v4.7)

The owner decided four things before the work started: only finished results use a request, uploads and quiz grading use none, scans and recordings are off
for guests, and guests see the requests left with a warning near the token limit.

| Choice | Not chosen, and why |
| :-- | :-- |
| Count a request only when the result is published | A higher limit of requests: refusals would still use them up |
| Reserve the largest possible use before each AI call | Checking after the call: this was the gap |
| Turn scans and recordings off for guests | 50 scanned pages per guest: turning both off is simpler and adds no cost |

- **Before the change**, a test with the default limits counted 13 answers. After it, the same test counts 30.
- **While building**, the automatic security review found that a stopped AI call counted too little. It was fixed, with a test.
- **Details:** [specification](../../027-fair-guest-allowance/spec.md), [validation record](../../027-fair-guest-allowance/validation.md) and decision
  [D36](../../../docs/solution-architecture.md).

## How it was checked

The full results from December are in the [validation record](../validation.md).

On 30 December, tests written for this feature ran again on the current version (`0715fc8`): 12 server, database and background tests, 10 web tests,
11 smaller tests and 5 tests of the owner's tool. All passed. They use stand-ins for the AI model and for Google Cloud. The run in a real browser and
the tests of the cloud setup were not repeated.

On the same day, the version from 19 December on `dev` was replaced and checked with one test guest. The [deployment guide](../../../docs/deploy-v4.7-guest-access.md#7-smoke-check)
lists every step with its result, including the one that failed. The cause was fixed on the same day
([pull request 308](https://github.com/lukas-zech-software/everlast-lm/pull/308)). Three steps were not run with the corrected version. The owner accepted that for the release.

## Who did what

This project has one person, Lukas Zech, who is its owner.

- **The owner** engineered the agentic development workflow and made every recorded decision.
- **The workflow** takes a feature from the specification through planning, code and tests almost automatically. It stops when it needs a decision from
  the owner. The three decisions in the [brief](02-brief.md#decisions-by-the-owner) are examples.
- **The coding agents** work through the owner's personal Git account. Commits, pull requests and merges therefore carry the owner's name, and the Git
  history cannot show which of them an agent carried out.
- **No second person reviews pull requests,** because there is none. Pull request 275 shows automatic tests and a security scan.
- **The cloud:** the owner approved the deployment and took the browser steps of the check. The commands were run by an agent.
- **The guests** are automated tests that the owner ran.
