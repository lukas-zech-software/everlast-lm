# Answer to the CEO: can we invite guests?

> **Fictional scenario.** The CEO, the company, the request and the guests are invented. Automated tests play the guests. The numbers are real measurements,
> either from a local copy of the application with a stand-in for the AI model, or from the private `dev` environment with the real AI model.

**To:** CEO / Head of Product · **Date:** 2026-12-30, updated on 2026-12-31 · **Your request:** [01-request.md](01-request.md) · **What we agreed:** [02-brief.md](02-brief.md)

**Yes. The new version runs in our private `dev` environment, the two gaps in the cost limit are closed, and a guest now gets 30 answers instead of 13.
On 31 December, 15 guests used it. 14 of them asked a question, but 5 of 20 questions failed because of a technical error. What a guest costs is still being
measured.**

This is an interim answer. The costs follow.

## What the check in the cloud showed

One test guest went through the app on `dev` on 30 December, with a limit of 2 requests ([all steps](../../../docs/deploy-v4.7-guest-access.md#7-smoke-check)).

- **An invalid link started nothing.** The database stayed paused.
- **The limit held.** The guest got two answers. The third question was not possible, and the earlier answers stayed readable.
- **The database paused by itself** 30 minutes after the last request.
- **One problem was found and fixed.** The app said "ready" while the database was still starting, so the guest saw an error twice. A start takes 3 to 4
  minutes.
- **Three steps are still open** with the corrected version: the start from a paused database for a returning guest and for the owner, and the lockout of a
  guest whose access was taken back. The start with an invitation worked on 31 December and took 3 minutes 44 seconds. The owner put them off until the other work is finished.

## What changed after the first check

The first check on 30 December found an unfair allowance and two gaps. The sections below describe them as they were found.
[Package 4.7.1](../../027-fair-guest-allowance/spec.md) changed this:

| One uploaded document, default limits | Before | After |
| :-- | --: | --: |
| Requests used before the first question | 4 | **0** |
| Answers | 13 | **30** |
| Tokens used, limit 200,000 | 74,457 | 161,676 |

- **Only results count.** An answer, a finished Studio item or a finished note action uses one request. Refusals, errors and the app's own calls use none.
  Their tokens still count.
- **The token limit holds.** Each AI call reserves the most it can use before it starts. If that does not fit, it does not start.
- **No scans and recordings for guests.** Reading them is paid by page and by minute, so the token limit cannot cover them.
- **Guests see what is left**, and get a warning when less than 20% of the tokens remain.

The checks are in the [validation record](../../027-fair-guest-allowance/validation.md). They ran with a stand-in for the AI model, so the token numbers
are based on averages from our own use.

## Your questions

| You asked | Answer today | Status |
| :-- | :-- | :-- |
| Can a guest start without an account? | Yes. One link logs the guest in without registration, and it works once | Seen on `dev` |
| Does access end by itself? | Yes, after 24 hours, or another time set in the invitation | Seen on `dev` |
| Is there a fixed limit for each guest? | Yes, for requests and for tokens | Request limit seen on `dev`, token limit tested |
| Is the allowance enough to see the value? | One document and 30 answers. Only guests can tell us if that is enough | Open |
| What does a guest see at the limit? | A notice that names the limit, and a contact address. Existing work stays readable. The guest always sees how many requests are left | Seen on `dev` |
| Does an invalid link start the system? | No | Seen on `dev` |
| Does the system go back to sleep? | Yes, after 30 minutes without use | Seen on `dev` |
| Do guests know what we record? | Yes. They must accept a notice before they start | Seen on `dev` |
| Can you see and take back access? | Yes, with a command-line tool | Tool used on `dev`. The lockout itself is tested, but not seen there |

How it was built and checked is in [build.md](build.md).

## What one guest got in the first check

| What happens | AI requests used |
| :-- | --: |
| One document is uploaded and prepared, and the notebook overview appears | 4 |
| The guest asks a question and gets an answer | 2, one of them for suggested follow-up questions |
| The app refuses, because the document has no answer | 1 |
| The AI call fails | 0 |

**With 30 requests and one uploaded text document, the guest got 13 answers. The 14th question was blocked.**

In your [request about Chat pricing](../../023-chat-monetization-report/story/01-request.md), you promised never to use up a customer's allowance when the
system refuses to answer. Guest access did not keep that promise. Now it does.

## Two gaps in the limit

The feature did less here than its [specification](../spec.md) asks for. Both gaps are closed now. No guest was affected, because the feature was not
deployed at that time.

- **The token limit could be passed.** The app checked the tokens used so far, but did not reserve any for calls that were still running. With a limit of
  1,000 tokens, ten calls started at the same moment were all allowed and used 6,000.
- **Reading scanned pages was not limited.** The app read the text of a scanned document before it checked the limit. A guest with nothing left could
  still start this paid step. In the code, turning audio into text had the same order.

## What these numbers cannot tell you

- **What a guest costs.** We only know the most it can be: €1.50 for AI, and about $2 for the database if a guest is active for 24 hours
  ([calculation](../../../docs/deploy-v4.7-guest-access.md#what-it-costs)).
- **Whether guests like it.** The guests are automated tests. Nobody outside the project has used it.

## What comes next

1. **Measure the cost** of the guests with the pricing report, and compare it with the [targets](03-measures.md).
2. **Deploy the longer time limit for answers** ([pull request 313](https://github.com/lukas-zech-software/everlast-lm/pull/313)) and check that questions no longer fail.
3. **Repeat the three open steps** of the check in the cloud.

**Your decision after that:** do we invite more people?

## Results with guests

On 31 December, 15 guests visited in three runs. The [targets](03-measures.md) were agreed for the first five. The other ten are shown too, because they
include the failures.

| # | Measure | Target | First 5 guests | All 15 guests |
| :-- | :-- | :-- | :-- | :-- |
| 1 | Opened the link, accepted the notice and asked a question | At least 3 of 5 | 4 of 5. **Met** | 14 of 15 |
| 2 | Reached the limit of 30 requests or 200,000 tokens | At most 1 of 5 | Not measured yet | Not measured yet |
| 3 | Cost of one guest | At most €1.50 for AI, €3.50 with the database | Not measured yet | Not measured yet |
| 4 | Questions refused, because the documents had no answer | None, only counted | 0 of 4 | 0 of 20 |
| 5 | Questions that failed because of a technical error | 0 | 0 of 4. **Met** | **5 of 20. Missed** |
| 6 | Starts of the database caused by an invalid link | 0 | 0. **Met** | 0 |

- **The five failures** all happened in the second run. The requests to the AI model took too long or were turned down by Google. In the third run, all 10 questions
  were answered. The app was not changed in between, so we cannot say that the problem is solved.
- **One guest of the first five** opened the link, but did not go on.
