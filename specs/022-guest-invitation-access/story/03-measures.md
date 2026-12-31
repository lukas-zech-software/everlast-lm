# What we measure with the first guests

> **Fictional scenario.** The CEO, the company, the request and the guests are invented. Automated tests play the guests in the private `dev` environment.
> The measures and targets are the owner's own decision, and the measurements are real.

**Agreed:** 2026-12-31, before the first invitation · **Request:** [01-request.md](01-request.md) · **Brief:** [02-brief.md](02-brief.md)

The targets apply to the **first 5 invited guests**. They will not be changed after the first invitation. A missed target is reported as missed.

| # | Measure | Target |
| :-- | :-- | :-- |
| 1 | Guests who opened the link, accepted the notice and asked a question | At least 3 of 5 asked a question |
| 2 | Guests who reached the limit of 30 requests or 200,000 tokens | At most 1 of 5 |
| 3 | Cost of one guest | At most €1.50 for AI, and at most €3.50 including the database |
| 4 | Questions the app refused, because the documents had no answer | No target. We only count them, because they depend on the guest's documents |
| 5 | Questions that failed because of a technical error | 0 |
| 6 | Starts of the database caused by an invalid link | 0 |

## Where the numbers come from

| # | Source |
| :-- | :-- |
| 1 | The guest list shows who opened the link and who accepted the notice. The pricing report shows how many guests asked a question |
| 2 | The guest list shows the requests and tokens used. Near the token limit, the server log shows whether an action was turned down |
| 3 | AI: the pricing report. Database: its amount on the bill for the same days, divided by the guests who opened their link |
| 4, 5 | The pricing report, which counts answered, refused and failed questions |
| 6 | Google's list of database operations, compared with the server log. Each start must follow a valid link, session or sign-in |

- **The database cost is an upper estimate.** The bill does not show who used the database, so it includes our own use on the same days.
- **Servers and storage** are reported as one amount for the whole environment. They cannot be assigned to one guest.

## Who counts

Only guests who use an invitation. The owner's account and the invitations of the first cloud check are left out. The report shows this use as "Guest usage", never as "Simulated usage".

**Decided on 2026-12-31, after the first visits:** the application stays private, so there will be no real guests. Automated tests play them: each one uses its
own invitation, adds two documents and asks fixed questions. The targets stay the same. **We report every run,** not only the successful ones. Measure 1
therefore shows that the way from the link to an answer works. It does not show whether people like it.

## What we publish

- **Counts, not percentages**, while there are fewer than 10 guests.
- **Nothing that could identify a guest** or repeat what they wrote. The report file itself stays private, because it lists the activity of each account.

## Until when we can measure

Google deletes the records after 30 days. The report must therefore run **at most 29 days after the day of the first guest's first visit**, in UTC.
A first visit on 4 January would mean 2 February at the latest. The bill is final 3 days after the last day of the period.
