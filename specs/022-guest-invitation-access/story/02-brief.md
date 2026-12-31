# Business brief: who may try the app, and at what risk?

> **Fictional scenario.** The CEO, the company and the request are invented. The decisions are the owner's own, recorded on 2026-12-21, before the design.
> The engineering work is real.

**Written:** 2026-12-30, after the feature was merged · **Request:** [01-request.md](01-request.md) · **SRS IDs:** `FR-GA-01..06`

This brief was not part of the original work. It puts the recorded requirements and decisions into business terms.

## The decision behind the request

The CEO has to decide whether to hand out invitations. That depends on two answers: what one guest can cost at most, and whether the allowance is enough
to show the value.

**We deliver** personal invitations that end by themselves, a limit for each guest, and a system that sleeps while nobody uses it.

**We do not deliver** public registration, payment, shared notebooks, or invitations sent by the application. The owner sends the link.

## From request to requirement

| The CEO asks for | What the system must do | Requirement |
| :-- | :-- | :-- |
| An invitation that just works | Log the guest in with a link that works once | `FR-GA-01` |
| Access that ends by itself | Lock the account after the agreed time and keep its data | `FR-GA-02` |
| Clear rules for the guest | Show a notice that the guest must accept before the start | `FR-GA-03` |
| No cost while nobody is there | Start the paused system for a valid link only, and pause it again | `FR-GA-04` |
| A fixed limit for each guest | Check the allowance on the server before AI is used | `FR-GA-05` |
| A guest who knows where they stand | Show the time left, the end of the allowance and a contact address | `FR-GA-06` |

The full text is in the [requirement cards](../../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md).

## Decisions by the owner

The specification left three questions open. The owner answered them before the design ([record](../spec.md#clarifications)).

| # | Question | Decision | What follows |
| :-- | :-- | :-- | :-- |
| 1 | What may a guest use? | **Everything, within limits:** 30 AI requests, 200,000 tokens, 3 notebooks | Every feature that uses AI has to respect the limit |
| 2 | What may be recorded? | **Full technical data** in the development environment, after the guest accepts the notice | Guests must not enter personal data |
| 3 | When does the system pause? | **After 30 minutes without use.** A returning guest wakes it again | A guest may have to wait while it starts. The specification sets a limit of 5 minutes |

Tokens are the small pieces of text that AI providers charge for.

## What we will measure with real guests

The questions are from 2026-12-30. The [measures and targets](03-measures.md) were agreed on 2026-12-31, before the first invitation.

| Question | Why it matters |
| :-- | :-- |
| How many invited people opened the link, accepted the notice and asked a question? | Shows where guests give up |
| How many reached the limit? | Shows whether the allowance is large enough |
| What did one guest cost, with and without hosting? | Answers the question about the bill |
| How often did the app refuse to answer? | Shows how often a guest's documents had no answer |
| Did an invalid link ever start the database? | It must never happen |
