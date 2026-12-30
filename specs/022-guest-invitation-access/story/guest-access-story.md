# Guest access: let people try the app without risking the AI bill

> **A real need, told afterwards.** No company or CEO is invented here. The need was the owner's own. This text was written on 2026-12-30 from the
> records in this repository, eight days after the feature was merged.

**Status: built, tested and merged. Not deployed, and not yet used by any guest.** The checks below ran on a local copy.
Google Cloud was only read on 30 December, to confirm that the deployed version is older than this feature.

## The problem

Everlast LM is private because reading documents and calling AI models costs money. That also means nobody outside can try it.

The owner's request on 21 December 2026 asked for invitations that:

- log a guest in with one link, without registration
- end after a limited time, for example 24 hours
- stay within a fixed AI allowance
- start the paused system only for a valid link

The third and fourth points make this a business problem and not only a login feature. An open demo has no spending limit. A database that always
runs costs money while nobody is using it.

## What the owner decided

The specification left three questions open. The answers set the product, so they were settled before the design
([record](../spec.md#clarifications)).

| Question | Decision | What it costs |
| :-- | :-- | :-- |
| What may a guest use? | Everything, within limits: 30 AI requests, 200,000 tokens, 3 notebooks | Every feature that calls AI has to respect the limit |
| What may be recorded? | Full technical data in the development environment, after the guest agrees to a notice | Guests must not enter personal data |
| When does the system pause? | After 30 minutes without use. A returning guest wakes it again | A guest may wait while it starts. The specification sets a limit of 5 minutes |

## What changed in the product

[Pull request 275](https://github.com/lukas-zech-software/everlast-lm/pull/275) changed 171 files across the whole application.

| Part | Change |
| :-- | :-- |
| What a guest sees | Invitation, start, welcome, time left, limit reached and expired screens |
| Server | One-time links, sessions that end, and a check of the limit before AI calls |
| Background work | The same check for documents and generated study material, with [one gap](#two-gaps-in-the-limit) |
| Database | Four new tables and additional account fields |
| Cloud setup | A narrow role that the app uses to start and pause the database, and one new secret. No new service |
| Owner's tool | Create, list and revoke invitations from the command line |

**Two decisions carry the design**
([D32](../../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)):

1. **Check the link before starting anything.** The link is checked against a small file, not the database. An invalid link therefore starts nothing
   and costs next to nothing. A separate gateway service was rejected, because it would be one more thing to run.
2. **Reserve the allowance before the AI call, settle it afterwards.** Several requests at the same moment cannot slip past the limit of 30 requests.
   The token limit is [less strict](#two-gaps-in-the-limit). Counting in memory was rejected, because the count would be lost at every restart.

## What was caught

- **Before the merge:** the first version did not check the limit everywhere, for example when notes were turned into a source. The [comparison with
  the specification](../validation.md#convergence-audit-t046t048) found two gaps of this kind and a missing display of the time left. All three were
  closed.
- **Before the merge:** the automatic security scan found an email check that a crafted input could slow down. It was replaced.
- **After the merge:** the owner's tool updated the database structure before every command, even when it only listed guests.
  [Pull request 279](https://github.com/lukas-zech-software/everlast-lm/pull/279) made it stop and report instead.

## How it was checked

The full results from December are in the [validation record](../validation.md).

On 30 December, tests written for this feature ran again on the current version (`0715fc8`): 12 server, database and background tests, 10 web tests,
11 smaller tests and 5 tests of the owner's tool. All passed. They use stand-ins for the AI model and for Google Cloud. The run in a real browser and
the tests of the cloud setup were not repeated.

## What the limit really means

Those tests prove that the limit of 30 requests holds. They do not say whether it is a good limit. A separate check on 30 December counted what uses
it up:

| What happens | AI requests used |
| :-- | --: |
| One document is uploaded and prepared, and the notebook overview appears | 4 |
| The guest asks a question and gets an answer | 2, one of them for suggested follow-up questions |
| The app refuses, because the document has no answer | 1 |
| The AI call fails | 0 |

**With the default of 30 requests and one uploaded text document, the guest got 13 answers. The 14th question was blocked.** The guest is told that AI
use is limited, but sees neither the number nor what is left.

This also contradicts the [pricing story](../../023-chat-monetization-report/story/16-report.md#what-i-recommend). That report recommends not charging
customers for refused answers. Guest access counts them against the allowance.

### Two gaps in the limit

The same check found two places where the feature does less than its [specification](../spec.md) asks for. Both are still open. No guest has been
affected, because the feature is not deployed.

- **The token limit can be passed.** The app checks the tokens used so far, but does not reserve any for calls that are still running. With a limit of
  1,000 tokens, ten calls started at the same moment were all allowed and used 6,000.
- **Reading scanned pages is not limited.** The app reads the text of a scanned document before it checks the limit. A guest with nothing left could
  still start this paid step. In the code, turning audio into text has the same order. That case was not tested.

## What comes next

1. **Close the two gaps.** The token limit has to be strict, because it is what protects the bill.
2. **Count what the guest asks for.** Refused answers and the app's own suggestions should not use up questions. Their tokens should still count.
3. **Show what is left.**
4. **Deploy it and invite a few people.** There is no record of a test with the real database start and pause.
5. **Run the pricing report on their use.** So far, all of its numbers come from one person's tests.

## Who did what

The owner made the request, answered the open questions and merged the work. He directed coding agents through implementation and testing, as the
[README](../../../README.md) describes. The pull request shows an automatic security scan, but no review by a second person.

## Results with guests

Not measured yet. This section stays empty until real guests have used the deployed version.
