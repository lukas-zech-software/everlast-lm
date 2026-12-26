# Business brief: is Chat ready to price?

> **Fictional scenario.** The CEO, the company and the users are invented. The engineering work is real, and so is the telemetry: simulated
> users create it by using the deployed application.

**Status:** confirmed by the CEO · **Date:** 2026-12-23 · **Request:** [01-request.md](01-request.md)

## The decision behind the request

Next week the CEO decides whether to charge for Chat, and where to set the free and Pro limits. Today nobody can say how much a
typical notebook uses Chat, or what a useful answer costs.

**We will deliver** a report the CEO can read in three minutes. It answers the five questions, rates pricing readiness, and says how far
each number can be trusted.

**We will not deliver** prices, tiers, quotas, a paywall, billing, or a live dashboard. Those follow the decision.

## What we measure

A **chat attempt** is one `chat.turn` event with the outcome answered, refused or failed. An **active notebook** has at least one
recorded action in the period other than being deleted. The period is one week of seven full UTC days. See
[where the data comes from](#where-the-data-comes-from).

| # | CEO question | KPI | Calculation |
| :-- | :-- | :-- | :-- |
| 1a | Typical versus heavy use | Attempts per account and per notebook: median, and average in the top 10% | Those with at least one attempt. The top 10% is rounded up to a whole number |
| 1b | Do a few "whales" dominate? | Share of all attempts from the top 10% of accounts, and of notebooks | Their attempts ÷ all attempts |
| 2a | How often does Chat deliver? | Usable answer rate | Answered ÷ all attempts |
| 2b | What does a useful answer cost? | Blended AI cost per answer | AI cost of all attempts ÷ answered attempts, with each token type at its own price |
| 2c | How much is wasted? | Unpaid cost share | AI cost of refused and failed attempts ÷ AI cost of all attempts |
| 2d | What does it cost with hosting? | Estimated full cost per answer | See [how hosting cost is shared](#how-hosting-cost-is-shared) |
| 3a | Is Chat the main cost? | Share of AI cost: Chat, documents, Studio, other | Cost by feature group ÷ total AI cost |
| 3b | Who costs money without chatting? | Notebooks with document or Studio cost and at most one attempt | Count, and that cost ÷ all token-based AI cost |
| 4a | Do people try Chat? | Chat adoption | Notebooks with at least one attempt ÷ active notebooks |
| 4b | Do they come back? | Depth: 1, 2 to 4, or 5 and more attempts; and use on two or more days | Share of notebooks that used Chat |

## Readiness rules

I proposed these thresholds and the CEO accepted them before anyone saw results.

| KPI | Ready to price | Watchlist | Blocker |
| :-- | :-- | :-- | :-- |
| 2a. Usable answer rate | 90% or more | 80% to under 90% | Under 80% |
| 2c. Unpaid cost share | 10% or less | Over 10%, up to 20% | Over 20% |
| 1b. Share of attempts from the top 10% of accounts | 50% or less | Over 50% | None: this calls for a cap, not a delay |
| 3a. Chat share of AI cost | 60% or more | Under 60%: consider limits across features | None |
| 4a. Chat adoption | 50% or more | 30% to under 50% | Under 30% |
| 4b. Notebooks with two or more attempts | 60% or more | 40% to under 60% | Under 40% |

- The overall rating is the worst individual rating.
- With fewer than 30 active notebooks or 200 attempts, every number is marked **directional** and the overall rating cannot be "Ready".
- One week can never prove monthly behaviour. The report always says so, whatever the sample size.

## Can we answer this today?

Checked against the code and telemetry on `main` at `2eaa6567`. The usage tracking exists
([`NFR-OBS-04`](../../../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md#nfr-obs-04--notebook-usage-metrics)). The answers do not.

| Question | Already recorded | Missing |
| :-- | :-- | :-- |
| 1. Usage per notebook | Every attempt, with notebook and account ID | The [current report](../../../business-intelligence/scripts/bi-report.mjs) only shows totals, not medians or concentration |
| 2. Cost per answer | Outcomes, tokens by model, feature and notebook, and hosting cost from the billing export | Correct prices, a link between an attempt's outcome and its tokens, and the hosting share |
| 3. Cost by feature | Tokens for Chat, documents and Studio | Grouping by feature, and document-processing charges that are not billed in tokens |
| 4. Adoption and repeat use | Every action, with its time | The calculation |
| 5. Executive report | Technical BI report | A report for the CEO |

**Four findings affect the cost figures:**

1. **The prices are wrong for our models.** The price table has no entry for the Gemini 3.x models in the
   [last live snapshot](../../../business-intelligence/examples/2026-12-22-dev/data.json). They silently fall back to Gemini 2.5 Flash prices. The report
   needs dated prices for the models in use and must stop on an unknown model instead of guessing.
2. **Cached tokens can be counted twice.** They are part of the input count and are then charged again at the cache price.
3. **The price of the answer model doubles on 1 January 2027.** Found in the [pilot](pilot-plan.md#results) on 2026-12-23. The report shows the cost per answer at both prices.
4. **AI cost is not the full cost.** Hosting and database are extra, so the report also shows an estimate that includes them. Without a price, neither figure is a gross margin.

## Decisions by the CEO

The owner also decided on the same day to deliver this as its own small release, v4.6 (package 4.6.1).

Decided on 2026-12-23, before any results existed.

| # | Question | Decision | What follows |
| :-- | :-- | :-- | :-- |
| 1 | Should limits apply per account or per notebook? | **Per account. Report both.** | Seats are sold per account, and one account can have up to 100 notebooks. The report shows both views, and limits are based on accounts |
| 2 | Is AI cost enough, or is full cost needed? | **Show both.** This changes my proposal of AI cost only | AI cost per answer stays the headline. An estimate including hosting appears beside it and needs a rule for sharing hosting costs |
| 3 | Are the readiness rules and minimum sample acceptable? | **Yes, unchanged.** | They apply to this first report and are reviewed afterwards |
| 4 | Where does the usage data come from? | **Real cloud data from simulated users.** This changes my proposal of a synthetic dataset | The dataset stays as the test of the calculations. A [pilot](pilot-plan.md) comes before the specification |
| 5 | Do cancelled attempts count as unpaid cost? | **No, show them separately.** | Their cost stays visible, but does not raise the unpaid cost share |

### How hosting cost is shared

The CEO accepted this rule on 2026-12-23, in the clarify step.

- Hosting cost is what the database, servers and storage cost during the reporting week, before credits and discounts.
- Chat carries the same share of hosting as its share of total AI cost (KPI 3a).
- Estimated full cost per answer = (AI cost of Chat + Chat's share of hosting) ÷ answered attempts.
- Everything is calculated in euros, like the bill.
- It is labelled as an estimate and does not affect the readiness rating. Hosting is mostly fixed, so this cost per answer falls as usage grows.

## Where the data comes from

*Changed again on 2026-12-24, after the pilot and a trial report on the same data.* **The CEO's report uses what `dev` has already recorded:** the owner's own tests and the pilot,
18 to 23 December, 58 chat attempts in 16 notebooks. The simulated week below was not run. More generated traffic would have cost effort and money and still said nothing about
customers. The thresholds stay as they were, so the report itself says that the sample is too small. The rest of this section is the earlier plan.

*Changed on 2026-12-23, after the first version of this brief and before any results.*

No real users exist. **The report uses a simulated week:** about 20 test accounts use the deployed application on `dev`, mostly through
automated tests. The cloud records their usage, tokens and cost exactly as it would for real people.

- The accounts follow four personas: heavy, typical, one-time and documents-only. The plan for them is committed before the week starts.
- A share of the questions goes through the browser. The rest go through the same public API.
- Refused and cancelled attempts arise naturally. Failures are reported as they happen and never staged.
- The test runner keeps its own count of attempts, to compare with the telemetry.
- The report covers only these accounts and shows "Simulated usage" next to the headline numbers.

**Dates.** Cloud events carry the time at which they happen, so 14 to 20 December cannot be filled afterwards. The report covers the seven days
of the simulation instead. The dates are not decided yet.

**What this can show, and what it cannot**

| Measured by the system | Decided by our simulation plan |
| :-- | :-- |
| Answer rate, cost per answer, unpaid cost and cost by feature, for the questions and documents we chose | Adoption, typical and heavy use, concentration, repeat use |

The right-hand values show that the report works. They say nothing about customers, and nobody has shown that they would pay.

**The calculations are tested separately** with the fixed [promo week dataset](../../../spec/requirements/v4.6/promo_week_dataset.md). Its expected results were
written before the calculation code. It also covers cases that a real run may not produce, such as failed attempts and a model without a price.
Its numbers are never mixed into the report.

## How we know the feature works

| Success criterion | Target |
| :-- | :-- |
| CEO questions answered, each with a number or a stated reason why not | 5 of 5 |
| KPI values that match the expected results of the synthetic dataset | 100% |
| Chat attempts in the report that match the test runner's own count | 100%, or every difference explained |
| Time for a non-technical reader to find the overall rating and the reason for it | Under 3 minutes |
| Prompts, source text, names or email addresses in the report | None |
| New fixed monthly cost | $0 |
