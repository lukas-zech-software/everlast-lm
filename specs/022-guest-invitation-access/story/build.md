# What was built and how it was checked

> **Fictional scenario.** The CEO, the company and the request are invented. Everything on this page is real.

**Written:** 2026-12-30 from the records in this repository · **Brief:** [02-brief.md](02-brief.md) · **SRS IDs:** `FR-GA-01..06`

**Status: built, tested and merged on 2026-12-22. Not deployed, and not yet used by any guest.**

## What changed in the product

[Pull request 275](https://github.com/lukas-zech-software/everlast-lm/pull/275) changed 171 files across the whole application.

| Part | Change |
| :-- | :-- |
| What a guest sees | Invitation, start, welcome, time left, limit reached and expired screens |
| Server | One-time links, sessions that end, and a check of the limit before AI calls |
| Background work | The same check for documents and generated study material, with [one gap](16-report.md#two-gaps-in-the-limit) |
| Database | Four new tables and additional account fields |
| Cloud setup | A narrow role that the app uses to start and pause the database, and one new secret. No new service |
| Owner's tool | Create, list and revoke invitations from the command line |

**Two choices carry the design**
([D32](../../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)):

1. **Check the link before starting anything.** The link is checked against a small file, not the database. An invalid link therefore does not start the
   database. A separate gateway service was rejected, because it would be one more thing to run.
2. **Reserve a request before the AI call, settle it afterwards.** Several requests at the same moment cannot slip past the limit of 30 requests. The
   token limit is [less strict](16-report.md#two-gaps-in-the-limit). Counting in memory was rejected, because the count would be lost at every restart.

## What was caught

- **Before the merge:** the first version did not check the limit everywhere, for example when notes were turned into a source. The [comparison with
  the specification](../validation.md#convergence-audit-t046t048) found two gaps of this kind and a missing display of the time left. All three were
  closed.
- **Before the merge:** the automatic security scan found an email check that a crafted input could slow down. It was replaced.
- **After the merge:** the owner's tool updated the database structure before every command, even when it only listed guests.
  [Pull request 279](https://github.com/lukas-zech-software/everlast-lm/pull/279) made it stop and report instead.
- **While this story was written:** [two gaps in the limit](16-report.md#two-gaps-in-the-limit). Both are still open.

## How it was checked

The full results from December are in the [validation record](../validation.md).

On 30 December, tests written for this feature ran again on the current version (`0715fc8`): 12 server, database and background tests, 10 web tests,
11 smaller tests and 5 tests of the owner's tool. All passed. They use stand-ins for the AI model and for Google Cloud. The run in a real browser and
the tests of the cloud setup were not repeated. There is no record of a test with the real database start and pause.

On the same day, Google Cloud showed that `dev` still runs the version from 19 December, which is older than this feature.

## Who did what

This project has one person, Lukas Zech, who is its owner.

- **The owner** engineered the agentic development workflow and made every recorded decision.
- **The workflow** takes a feature from the specification through planning, code and tests almost automatically. It stops when it needs a decision from
  the owner. The three decisions in the [brief](02-brief.md#decisions-by-the-owner) are examples.
- **The coding agents** work through the owner's personal Git account. Commits, pull requests and merges therefore carry the owner's name, and the Git
  history cannot show which of them an agent carried out.
- **No second person reviews pull requests,** because there is none. Pull request 275 shows automatic tests and a security scan.
