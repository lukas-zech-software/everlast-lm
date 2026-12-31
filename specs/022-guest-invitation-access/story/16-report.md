# Answer to the CEO: can we invite guests?

> **Fictional scenario.** The CEO, the company and the request are invented. The numbers are real measurements from a local copy of the application, with a
> stand-in for the AI model.

**To:** CEO / Head of Product · **Date:** 2026-12-30 · **Your request:** [01-request.md](01-request.md) · **What we agreed:** [02-brief.md](02-brief.md)

**Almost. Invitations work in our tests, the two gaps in the cost limit are closed, and a guest now gets 30 answers instead of 13. The new version is not
deployed, and no guest has used it.**

This is an interim answer. The results with guests follow once the feature is deployed.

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
| Can a guest start without an account? | Yes. One link logs the guest in without registration, and it works once | Built |
| Does access end by itself? | Yes, after 24 hours, or another time set in the invitation | Built |
| Is there a fixed limit for each guest? | Yes, for requests and for tokens | Built |
| Is the allowance enough to see the value? | One document and 30 answers. Only guests can tell us if that is enough | Open |
| What does a guest see at the limit? | A notice that names the limit, and a contact address. Existing work stays readable. The guest always sees how many requests are left | Built |
| Does an invalid link start the system? | No | Built, not tried in the cloud |
| Does the system go back to sleep? | Yes, after 30 minutes without use | Built, not tried in the cloud |
| Do guests know what we record? | Yes. They must accept a notice before they start | Built |
| Can you see and take back access? | Yes, with a command-line tool | Built |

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

The feature did less here than its [specification](../spec.md) asks for. Both gaps are closed now. No guest was affected, because the feature is not
deployed.

- **The token limit could be passed.** The app checked the tokens used so far, but did not reserve any for calls that were still running. With a limit of
  1,000 tokens, ten calls started at the same moment were all allowed and used 6,000.
- **Reading scanned pages was not limited.** The app read the text of a scanned document before it checked the limit. A guest with nothing left could
  still start this paid step. In the code, turning audio into text had the same order.

## What these numbers cannot tell you

- **What a guest costs.** No real AI model ran in these tests, so there is no amount in euros yet.
- **Whether guests like it.** Nobody outside the project has used it.
- **How long a guest waits for the start.** The start of the real database was not tested.

## What I recommend

1. **Deploy the new version** and check it once with a real invitation.
2. **Agree on what we want to learn** before the first invitation is sent.
3. **Then invite a few people.** Run the pricing report on their use, separately from our own tests.

**Your decision:** do we deploy it and invite the first guests?

## Results with guests

Not measured yet. This section stays empty until real guests have used the deployed version. The [measures and targets](03-measures.md) were agreed
before the first invitation.
