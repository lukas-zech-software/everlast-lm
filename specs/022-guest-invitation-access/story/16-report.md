# Answer to the CEO: can we invite guests?

> **Fictional scenario.** The CEO, the company and the request are invented. The numbers are real measurements from a local copy of the application, with a
> stand-in for the AI model.

**To:** CEO / Head of Product · **Date:** 2026-12-30 · **Your request:** [01-request.md](01-request.md) · **What we agreed:** [02-brief.md](02-brief.md)

**Not yet. Invitations are built and work in our tests, but the cost limit still has two gaps, and no guest has used it.**

This is an interim answer. The results with guests follow once the feature is deployed.

## Your questions

| You asked | Answer today | Status |
| :-- | :-- | :-- |
| Can a guest start without an account? | Yes. One link logs the guest in without registration, and it works once | Built |
| Does access end by itself? | Yes, after 24 hours, or another time set in the invitation | Built |
| Is there a fixed limit for each guest? | 30 AI requests hold. The token limit does not always hold | **Gap** |
| Is the allowance enough to see the value? | One document and 13 answers. Only guests can tell us if that is enough | Open |
| What does a guest see at the limit? | A notice and a contact address. Existing work stays readable. The guest never sees how much is left | Built, can be better |
| Does an invalid link start the system? | No | Built, not tried in the cloud |
| Does the system go back to sleep? | Yes, after 30 minutes without use | Built, not tried in the cloud |
| Do guests know what we record? | Yes. They must accept a notice before they start | Built |
| Can you see and take back access? | Yes, with a command-line tool | Built |

How it was built and checked is in [build.md](build.md).

## What one guest gets

| What happens | AI requests used |
| :-- | --: |
| One document is uploaded and prepared, and the notebook overview appears | 4 |
| The guest asks a question and gets an answer | 2, one of them for suggested follow-up questions |
| The app refuses, because the document has no answer | 1 |
| The AI call fails | 0 |

**With 30 requests and one uploaded text document, the guest got 13 answers. The 14th question was blocked.**

In your [request about Chat pricing](../../023-chat-monetization-report/story/01-request.md), you promised never to use up a customer's allowance when the
system refuses to answer. Guest access does not keep that promise yet.

## Two gaps in the limit

The feature does less here than its [specification](../spec.md) asks for. Both gaps are still open. No guest has been affected, because the feature is not
deployed.

- **The token limit can be passed.** The app checks the tokens used so far, but does not reserve any for calls that are still running. With a limit of
  1,000 tokens, ten calls started at the same moment were all allowed and used 6,000.
- **Reading scanned pages is not limited.** The app reads the text of a scanned document before it checks the limit. A guest with nothing left could
  still start this paid step. In the code, turning audio into text has the same order. That case was not tested.

## What these numbers cannot tell you

- **What a guest costs.** No real AI model ran in these tests, so there is no amount in euros yet.
- **Whether guests like it.** Nobody outside the project has used it.
- **How long a guest waits for the start.** The start of the real database was not tested.

## What I recommend

1. **Do not send invitations yet.** Close the two gaps first. The token limit is what protects the bill.
2. **Count only what the guest asks for.** Refused answers and the app's own suggestions should not use up requests. Their tokens should still count.
3. **Show guests what is left.**
4. **Then deploy it and invite a few people.** Run the pricing report on their use, separately from our own tests.

**Your decision:** do we close the gaps and make the allowance fairer before the first invitation?

## Results with guests

Not measured yet. This section stays empty until real guests have used the deployed version.
