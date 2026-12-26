# Pilot plan: can simulated usage answer the CEO's questions?

**Status:** run on `dev` on 2026-12-23, 03:56 to 04:00 UTC. [Results](#results) · **Date:** 2026-12-23 · **Brief:** [02-brief.md](02-brief.md)

A small run on `dev` before the specification (step 4). It tells us whether the telemetry can support `FR-BI-01` and `FR-BI-02`, and what the
full simulated week would cost. Its numbers were not meant for the CEO's report. The owner changed that on 2026-12-24, see the [brief](02-brief.md#where-the-data-comes-from).

## Results

**The telemetry can answer the CEO's cost questions without any change.** The run made 21 of 22 planned attempts and used about $0.09 of AI
tokens at list prices. It stopped early because the Studio report failed, so the documents-only account asked no question.

| # | Question | Result |
| :-- | :-- | :-- |
| 1 | Tokens linked to outcomes | **Pass.** All 21 attempts link to their AI calls through the trace ID |
| 2 | Follow-ups linked to answers | **Pass.** They have their own trace, but its address contains the message ID. All 15 match one answer. Refusals get none |
| 3 | Cancelled and failed attempts | **Partly.** Leaving after 2.5 seconds did not stop the answer. Both questions were answered, stored and counted as answered. No chat attempt failed, so that case is untested |
| 4 | Clarifications counted as answers | **Not seen.** None in the 19 attempts whose reply type the script logged |
| 5 | Nothing lost | **Pass.** Attempts match the script's log. Tokens in traces and metrics are identical. The worker dropped two telemetry batches, without any effect on these totals |
| 6 | Other accounts left out | **Pass, with a limit.** Traces are matched through the notebook. No other account was active, so this was not really tested |
| 7 | Cost and duration | See below |

**Cost at Google's public list prices** for EU endpoints, read on 2026-12-23. This is not a bill, and it excludes hosting.

| | Until 31 December 2026 | From 1 January 2027 |
| :-- | --: | --: |
| Chat cost per answer, refusals included | $0.0048 | $0.0086 |
| One answered attempt, without follow-ups | $0.0033 | $0.0066 |
| One refused attempt | $0.0021 | $0.0041 |
| 400 attempts like these | $1.55 | $2.78 |

**What surprised us**

1. **The answer model doubles in price on 1 January 2027.** Introductory prices end on 31 December. A price for Chat based on this week's cost would be
   wrong within days. The report must show both.
2. **Answers were often slow.** 9 of 19 timed attempts took over 10 seconds, and the slowest took 49. The time was spent waiting for the model. The cause is
   unknown, and the documents were short.
3. **The Studio report failed** after the model exceeded its time limit twice. A failed call records no tokens, so we cannot see whether it cost anything.
4. **On `dev`, a user who leaves still causes the full cost**, although the code is meant to stop the answer. A local copy did stop it.

**Limits:** 21 attempts, short documents, and refusals that we planned. The answer rate and the unpaid share of this run mean nothing.
The price of the embedding model could not be confirmed, but its share is far below 1%.

## What we needed to learn

This is the plan as written before the run. The middle column came from reading the code.

| # | Question | What the code suggests | Pass |
| :-- | :-- | :-- | :-- |
| 1 | Can the tokens of an attempt be linked to its outcome? | Usage events carry the outcome and a trace ID, but no tokens. AI call traces carry tokens, feature and notebook. Both should share the trace ID | Every answered and refused attempt links to at least one AI call with tokens |
| 2 | Can follow-up suggestions be linked to their answer? | The browser requests them separately, so they probably have another trace ID | Each one can be assigned to exactly one answer |
| 3 | What do cancelled and failed attempts leave behind? | Cancelled: no usage event. Failed AI calls: no tokens | We can say what is recorded and what is missing |
| 4 | Is a counter-question from Chat a useful answer? | Chat can reply with a clarification. The usage event records it as answered | We know how often it happens, so the answer rate can be defined correctly |
| 5 | Is anything lost? | Traces are always recorded | Attempts by outcome match the test runner's log exactly, and tokens in traces match the token metric |
| 6 | Can we leave out other accounts? | Usage events and the token metric carry the user ID. Traces carry only the notebook ID | Totals contain the three pilot accounts only |
| 7 | What do an attempt and a full week cost, and how long do they take? | Unknown. The existing cost estimate uses the wrong prices | Cost and duration per attempt, by outcome |

## The run

Three test accounts, 20 questions, and only documents written for this purpose.

| Persona | Notebooks | Questions | Through | Other activity |
| :-- | --: | --: | :-- | :-- |
| Heavy | 1 | 12 | 9 through the API, 3 in the browser | 3 documents |
| Typical | 2 | 7 | All in the browser | 2 documents each |
| Documents-only | 1 | 1 | Browser | 4 documents, 1 Studio report |

- About 4 of the 20 questions cannot be answered from the documents, so refusals can occur naturally.
- Two extra questions are cancelled while the answer is being created. They are not part of the 20.
- One API request is sent twice with the same request ID. It must count once.
- API questions also request follow-up suggestions, as the browser does.
- The runner logs time, account label, notebook, outcome and duration for every attempt. It logs no passwords or tokens, and it stays local.

The pilot uses a throwaway local script based on the existing [API test client](../../../scripts/cloud-dev/api.mjs) and Playwright. The runner for the full week
is specified and tested as part of the feature.

**Rehearsal on 2026-12-23**, against a local copy of the app with fake AI models. It says nothing about cost or answer quality.

- The runner and the server counted the same attempts, in total and for each notebook.
- A request sent twice counted once. A question cancelled in the browser left no usage event.
- Cancelling through the API could not be tested, because the fake answers arrive too quickly.
- The script refuses to run against anything except a local copy or `dev`, and needs an explicit confirmation for `dev`.

## What happens with the result

| Finding | Next step |
| :-- | :-- |
| All seven pass | Write the specification. The simulated week can run alongside the build, because the telemetry already exists |
| 1 or 2 fails | Add the missing link to the telemetry as a requirement. The week waits until that change is deployed |
| 5 fails | Find out why before anything else. The report cannot be trusted without it |
| 6 fails | Keep everyone else off `dev` during the week, or add the account to the traces |
| The week is too expensive or too slow | Reduce the questions, but not below the minimum sample of 30 notebooks and 200 attempts |

## Limits

- **Cost limit: €5** for the pilot, including the running database. This is a safety limit, not an estimate. The script cannot see the bill, so it enforces the limits on attempts, time and failures below.
- The documents are short (70 to 290 words). Longer documents may cost more per attempt, so the full week needs a margin.
- Stop after 25 attempts, after two hours, or after three failures in a row, whichever comes first.
- Stop the database afterwards, if the pilot started it.
- `dev` currently records complete prompts and answers (`DEV-10`). The documents and questions therefore contain nothing personal or confidential.
- Raw telemetry is never published. Only totals and anonymous findings go into the story.
- Logs are kept for 30 days by default, so the data is exported soon after a run.

## Approvals

Each point needed its own yes from the owner. The owner created the accounts, started the database and started the run.

1. ~~The cost limit.~~ Approved on 2026-12-23: €5.
2. Three test accounts. The owner creates them and sets the passwords. The runner reads those from the local environment. Guest accounts do not work, because they are limited to 30 AI requests.
3. Starting the `dev` database, if it is stopped.
4. The run itself.

If trace data cannot be read as it is, enabling the BigQuery link on `dev` would be a deployment and needs a separate decision.

The full simulated week, its dates and its budget are decided after the pilot, with the measured cost per attempt.
