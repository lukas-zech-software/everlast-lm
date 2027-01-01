# Package 4.6.1 — Chat Pricing Insights

- **Release:** v4.6
- **Goal:** Give the CEO a short, trustworthy report on Chat usage, cost and repeat use, so that they can decide whether Chat is ready to be priced and where limits belong.
- **FRs:** `FR-BI-01`, `FR-BI-02`, `FR-BI-03` (SRS §3.6)
- **Gate criteria (SRS §5.4):** Gate v4.6 #1 to #4
- **Out of scope:** Prices, tiers, quotas, a paywall or billing; a dashboard inside the application; automatic or scheduled reports; forecasts of revenue, conversion or churn; analytics for shared notebooks (`FR-WM-06`, v6.0).

**Scenario.** The business request is fictional: no CEO, customers or promo exist. The [business brief](../../../specs/023-chat-monetization-report/story/02-brief.md) records the request, the decisions and the thresholds. The CEO's report uses the **usage recorded on `dev`** from 18 to 23 December 2026: the owner's own tests of the application and the pilot. Its telemetry and cost come from the real system. The owner chose this on 2026-12-24 instead of a simulated week. The [synthetic promo week](promo_week_dataset.md) is only the fixed test of the calculations. The two are never mixed in one report.

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules).

## Binding rules for every card in this package

- **Terms.** A *chat attempt* is one `chat.turn` usage event with the outcome `answered`, `refused` or `failed` (`NFR-OBS-04`). An *active* notebook has at least one usage event in the period other than `notebook.deleted`. An *active* account has at least one active notebook.
- **Period.** A period consists of full UTC days. Its start is included and its end is excluded.
- **Selected accounts.** A report can be limited to a list of accounts. The limit applies to every value based on usage events or tokens. Hosting comes from the bill, and document recognition calls name no notebook. Neither can be split by account, so the report says that they cover the whole environment.
- **Read-only.** Creating a report never changes application data, telemetry, quotas or cloud resources.
- **No content (`NFR-SEC-01`).** The report and its data file contain no prompts, answers, source text, titles, file names, names, email addresses or credentials. Accounts and notebooks appear as neutral labels such as "Account 1", never with their internal ID.
- **No guessing.** A value that cannot be calculated is shown as "not available" with the reason. It is never shown as zero.
- **Simulation.** It is available, but the CEO's report does not need it. The simulation uses the application only as a user can, keeps its own log of every attempt, and never writes telemetry, changes outcomes or stages failures. It runs only against a local copy or `dev`, needs an explicit confirmation and the planned UTC date for `dev`, and stops at its limits on attempts, time or consecutive failures, or when that date ends (`D24`).
- **No idle cost (`D4`, `CC-08`).** The package adds no permanently running or paid resource.

---

### FR-BI-01 — Chat Usage, Concentration & Adoption KPIs

| Field | Value |
| :- | :- |
| Release / Package | v4.6 / 4.6.1 |
| Priority (within package) | P1 |
| Actors | Owner (creates the report); CEO (reads it) |
| Depends on | `NFR-OBS-04`, `FR-GC-01`, `FR-WM-07` |
| Evidence status | Not applicable: business request of 2026-12-23 (fictional scenario), no reference-product behaviour |

**Requirement (EARS)**
- *Event:* When the owner requests a report for a period, the system shall calculate from the usage events of that period: active accounts and notebooks; attempts by outcome; and, per account and per notebook, the median number of attempts, the average in the top 10% and the top 10%'s share of all attempts.
- *Event:* When the owner requests a report for a period, the system shall calculate Chat adoption, the share of Chat notebooks with one, two to four, and five or more attempts, the share with two or more attempts, and the share with attempts on two or more UTC days.
- *Ubiquitous:* The system shall calculate medians, top 10% values and repeat use only from accounts or notebooks with at least one attempt.
- *Ubiquitous:* The system shall round the size of the top 10% up to a whole number of at least one.
- *Event:* When the owner supplies a list of accounts, the system shall count only those accounts and shall state how many other active accounts were left out.
- *Unwanted:* If a listed account is not active in the period, then the system shall state how many listed accounts were inactive.
- *Unwanted:* If the period contains no attempts, then the system shall show usage and repeat-use values as "not available" and still show the number of active notebooks.
- *Unwanted:* If the usage data cannot be read completely, then the system shall create no report and shall name the data that is missing. This includes a period that starts more than 30 days (30 × 24 hours) before the report is created, a period without any usage event, recorded AI calls with over 1% fewer tokens than the token metric, and fewer attempts than the action metric. If one of the two metrics has no data although usage was recorded, completeness is unknown and there is no report either.

**User story:** As the CEO, I want to compare typical accounts and notebooks with the heaviest ones and see how many come back to Chat, so that I can set a Free limit and a Pro allowance that fit real use.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: calculated locally from recorded data, `$0`, no model calls)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Period | Start and end date (UTC) | 1 to 90 full days, ending no later than the start of the current day | Last 7 full days |
| Accounts | List of internal account IDs, read from a local file | At least 1; an unknown ID is counted as inactive | All accounts |
| Top group | Share of accounts or notebooks | 10%, rounded up, at least 1 | 10% |

**Outputs & state**
- Visible: the values above, each with the number of accounts, notebooks or attempts behind it.
- Persisted: only in the report's data file (`FR-BI-03`).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Usage of the promo week
  Given the synthetic promo week
  When the owner creates the report for 2026-12-14 to 2026-12-20
  Then the median is 6 attempts per account and 3 per notebook
  And the top 10% of accounts made 75.0% of all attempts, based on 2 accounts
  And Chat adoption is 70.0%, based on 40 active notebooks

Scenario: Events outside the period are ignored
  Given an attempt at 2026-12-13 23:59:59 UTC and one at 2026-12-21 00:00:00 UTC
  When the owner creates the report for 2026-12-14 to 2026-12-20
  Then neither attempt changes any value

Scenario: Other accounts are left out
  Given 20 listed accounts and 2 other accounts were active in the period
  When the owner creates the report for the listed accounts
  Then no usage or token value includes the 2 other accounts
  And the report states that 2 active accounts were left out

Scenario: Nobody used Chat
  Given a period with 5 active notebooks and no attempts
  When the owner creates the report
  Then Chat adoption is 0.0%
  And the median, concentration and repeat-use values are "not available"
```

**Edge & error cases**
- Two notebooks tie at the edge of the top 10% → the group size stays the same, and the share does not depend on which one is chosen.
- A notebook has only refused or failed attempts → it counts as having used Chat.
- A notebook is only deleted in the period → it is not active.
- One account has several notebooks → its attempts are added up for the account values.

**Measurable criteria**
- All usage, concentration, adoption and repeat-use values match the [expected results](promo_week_dataset.md#expected-results) (100%).

**Deviations from reference:** None.

**Out of scope:** Comparing two periods; user segments; recognising test accounts automatically.

**Open questions:** None.

---

### FR-BI-02 — Cost per Useful Answer & Cost by Feature

| Field | Value |
| :- | :- |
| Release / Package | v4.6 / 4.6.1 |
| Priority (within package) | P1 |
| Actors | Owner (creates the report, maintains prices); CEO (reads it) |
| Depends on | `FR-BI-01`, `NFR-OBS-02`, `NFR-OBS-04`, `NFR-OBS-05` |
| Evidence status | Not applicable: business request of 2026-12-23 (fictional scenario), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* The system shall calculate AI cost from recorded tokens with the price of the model used, separately for uncached input, cached input and output. Cached tokens shall be charged only at the cached price, and reasoning tokens only as part of output.
- *Ubiquitous:* Every price shall state its currency, source and the date from which it applies. All prices used in one report shall have the same currency: euros for real telemetry, like the billing export, and dollars for the synthetic dataset.
- *Unwanted:* If a model in the data has a price only in another currency, then the system shall create no report and shall name the model and both currencies.
- *Event:* When a report is requested, the system shall assign the AI cost of each attempt to that attempt's outcome. The cost of an attempt covers the question embedding, answer generation, code correction and the follow-up suggestions for its answer. It also covers notes assistant calls that publish their answer in Chat.
- *Event:* When a report is requested, the system shall calculate the usable answer rate, the AI cost per answer (cost of all attempts divided by answered attempts) and the unpaid cost share (cost of refused and failed attempts divided by the cost of all attempts).
- *Event:* When a report is requested, the system shall divide total AI cost into Chat, Documents, Studio and Other, and shall show the number of notebooks with document or Studio cost and at most one attempt, with that cost as a share of all token-based cost.
- *Event:* When hosting cost for the period is available, the system shall also show an estimated full cost per answer, with hosting shared according to Chat's share of AI cost.
- *Event:* When the price list contains a price for a model in the data that applies only after the period, the system shall also show the AI cost per answer on the next date on which such a price applies, with that date. This value does not affect the rating. The report shall state until when the current prices are valid. If no later price is known, it shall say so and leave the value out.
- *Unwanted:* If a model in the data has no price for the period or for one of its kinds of tokens, then the system shall create no report and shall name the model. It shall never use another model's price.
- *Unwanted:* If the outcome of a token-using chat call cannot be determined, then the system shall show that cost as "not assigned" and shall never add it to answered attempts.
- *Unwanted:* If hosting cost is not available, then the system shall state that it is missing, show the estimated full cost as "not available", and still show and rate all other values.
- *Ubiquitous:* The system shall calculate document recognition cost as the number of calls in the period × 15 pages × the price per page, and shall label it as an upper estimate. If there is a call but no price, then the system shall create no report.
- *Unwanted:* If there are no answered attempts, then the system shall show cost per answer as "not available".

**User story:** As the CEO, I want to know what one useful answer really costs, including refused and failed attempts, and how Chat compares with the rest of the product, so that I can price Pro without losing money.

**Reference behaviour:** Not applicable.

**Feature groups**

| Group | Recorded features |
| :- | :- |
| Chat | `chat`, `code_execution`, `follow_ups`, `notes_assistant` |
| Documents | `ingestion`, `source_guide`, plus document recognition (upper estimate) |
| Studio | `report`, `mindmap`, `data_table`, `flashcards`, `quiz`, `quiz_grading`, `learning_overview`, `slide_deck`, `infographic`, `report_suggestions` |
| Other | `overview`, `topic_emoji`, and any feature not listed here, shown by name |

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: calculated locally from recorded data, `$0`, no model calls)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Model price | Amount per 1,000,000 tokens for input, cached input and output | Greater than or equal to 0, with currency, source and start date. A price that the model does not have is left out | None: a missing price stops the report |
| Hosting cost | Amount for the period, before credits and discounts. Includes the database, servers and storage, with or without a label in the bill | Same currency as the model prices; never converted silently | Not available |
| Document recognition price | Amount per 1,000 pages | Greater than or equal to 0, with currency, source and start date. Applied to 15 pages per call, the most one call can send | None: a missing price stops the report if there is a call |

**Outputs & state**
- Visible: cost per answer (AI cost, and estimate with hosting), unpaid cost share, cost of cancelled attempts, cost by group, and the prices used.
- Persisted: only in the report's data file (`FR-BI-03`).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Cost per useful answer includes unsuccessful attempts
  Given the synthetic promo week with 348 answered, 40 refused and 12 failed attempts
  When the owner creates the report
  Then the AI cost per answer is $0.0129
  And the unpaid cost share is 9.6%
  And the estimated full cost per answer is $0.0503

Scenario: Cached tokens are charged once
  Given one call with 10,000 input tokens, of which 2,000 are cached, and 750 output tokens
  And prices of $1.00 input, $0.10 cached input and $4.00 output per 1,000,000 tokens
  When its cost is calculated
  Then the cost is $0.0112

Scenario: A known price increase is shown
  Given the price list contains a higher price for the answer model from 2027-01-01
  When the owner creates a report for a week in December 2026
  Then the AI cost per answer uses the December price
  And the cost per answer from 2027-01-01 is shown beside it

Scenario: A model has no price
  Given the data contains a model that is missing from the price list
  When the owner creates the report
  Then no report is created
  And the error message names the model

Scenario: Cancelled attempts are shown separately
  Given cancelled attempts that used tokens
  When the owner creates the report
  Then their cost is shown separately
  And neither the AI cost per answer nor the unpaid cost share includes it

Scenario: Hosting cost is missing
  Given no hosting cost is available for the period
  When the owner creates the report
  Then the AI cost per answer is shown
  And the estimated full cost per answer is "not available" with the reason

Scenario: Document recognition is estimated from the number of calls
  Given 4 document recognition calls and a price of $10.00 per 1,000 pages
  And no bill is available for the period
  When the owner creates the report
  Then document recognition costs $0.60, marked as an upper estimate of 15 pages per call
  And Chat's share of AI cost is still shown and rated
```

**Edge & error cases**
- A user leaves before the answer is finished, and the service completes it → it counts as the outcome that was recorded. The [pilot](../../../specs/023-chat-monetization-report/story/pilot-plan.md#results) showed this on `dev`.
- Chat replies with a question of its own → the telemetry records it as answered, and the report follows it. The report's limits mention it.
- A cancelled attempt used tokens → it is not an attempt. Its cost is shown separately and belongs to the Chat group. It does not count toward the AI cost per answer or the unpaid cost share.
- A price changes during the period → each call uses the price that applied on its day.
- The bill uses another currency than the prices → hosting counts as missing, with the reason.
- An AI call fails → it records no tokens, so its cost is unknown. The report states the number of failed AI calls.
- Follow-up suggestions have their own trace → their cost belongs to the latest earlier answer in the same notebook, on that answer's day. Without such an answer, it is "not assigned".
- A notes assistant action or Studio's "Explain" publishes an answer in Chat → it is recorded as a chat turn and counts as an attempt.
- An AI call belongs to a notebook without any usage event → its account is unknown. A report limited to listed accounts leaves it out and shows its cost separately.
- The bill has no entry for the last day of the period → hosting is "not available".
- A document is scanned → the telemetry records the call, but not the pages. Every call counts as 15 pages, also if it failed. The owner chose this worst case on 2026-12-23, because the cost is negligible at the expected use. It is reviewed once the bill shows real amounts.
- Google's price list leaves out a promotion → the price until its last day is reduced, and the full price applies from the next day. The source names the promotion.
- An attempt fails before any model call → it counts as an attempt with $0 cost.

**Measurable criteria**
- All cost values match the [expected results](promo_week_dataset.md#expected-results) (100%).
- The costs of Chat, Documents, Studio and Other add up to total AI cost.

**Deviations from reference:** None.

**Out of scope:** Gross margin, since no price exists yet; automatic price updates; currency conversion.

**Open questions:** None. Decided by the owner on 2026-12-23 in `/speckit-clarify`:
1. The cost of cancelled attempts is shown separately and does not count as unpaid Chat cost.
2. Chat carries the same share of hosting as its share of AI cost. The result is a labelled estimate and does not affect the rating.
3. Model prices are in euros, like the billing export. The owner updates them from Google's price list with `pnpm bi:prices` (added on 2026-12-24). The synthetic dataset keeps its made-up dollar prices.

---

### FR-BI-03 — Executive Pricing Readiness Report

| Field | Value |
| :- | :- |
| Release / Package | v4.6 / 4.6.1 |
| Priority (within package) | P1 |
| Actors | Owner (creates the report); CEO (reads it) |
| Depends on | `FR-BI-01`, `FR-BI-02`, `NFR-SEC-01` |
| Evidence status | Not applicable: business request of 2026-12-23 (fictional scenario), no reference-product behaviour |

**Requirement (EARS)**
- *Event:* When the KPIs have been calculated, the system shall create one self-contained report that opens in a browser without a network connection, and one data file with every value in it.
- *Ubiquitous:* The report shall start with its question, the overall rating and the data label. Four key values shall follow in boxes of equal size, in this order: chat attempts of a typical account, usable answer rate, Chat's share of AI cost, and chat notebooks used on two or more days. Below them shall come the six rated KPIs with their targets, those that are reasons for the rating first, and then the period and the sample size.
- *Ubiquitous:* The report shall answer the CEO's questions in this order: usage, cost per answer, cost by feature, repeat use. Each answer shall start with one plain sentence, followed by its numbers and sample size. Every table column shall hold one kind of value in one number format. A value that is not available shall appear as a dash, with its reason below the table. Tables of cost by group or by feature shall be sorted by cost, highest first. A table with a single value column shall not show column headers, because its title names the value. The page shall use the colours and fonts of the application, in its light and dark theme.
- *Ubiquitous:* The system shall rate the KPIs in the table below from their unrounded values. The overall rating shall be the worst single rating. Its reasons are everything that would lead to this rating on its own: a KPI, a sample that is too small, or a KPI that is not rated.
- *State:* While the sample has fewer than 30 active notebooks or fewer than 200 attempts, the report shall mark all results as directional, and the overall rating shall be no better than Watchlist.
- *Ubiquitous:* The report shall state the limits of its data: one short period, no proof of monthly behaviour or willingness to pay, what the cost excludes, and that final hosting amounts are only available for periods that ended at least 3 days ago.
- *State:* While the report uses the synthetic dataset, it shall show "Synthetic data" beside the overall rating and on every printed page, and the data file shall carry the same label.
- *State:* While the report uses data from `dev`, it shall show "Simulated usage" in the same places and shall read only telemetry recorded by the `dev` services. It shall also state that the usage came from tests of the application, that adoption, concentration and repeat use therefore say nothing about demand, and that answer rate and cost were measured only for the questions asked.
- *State:* While the report covers only invited guests (`FR-GA-01`), it shall show "Guest usage" instead of "Simulated usage" and shall count neither the owner's accounts nor test invitations. It shall state that the guests are fictional and played by automated tests. For periods from 2026-12-30 on, when guests could first use `dev`, the owner shall say whether the report covers own accounts or guests.
- *Unwanted:* If a rated KPI is "not available", then the report shall show it as not rated, and the overall rating shall be no better than Watchlist.
- *Unwanted:* If creating the report fails, then the system shall leave earlier reports unchanged and shall not leave a partial report behind.

**User story:** As the CEO, I want a report I can read in under three minutes, with a clear rating and honest limits, so that I can decide in the pricing meeting without technical tools.

**Reference behaviour:** Not applicable.

**Readiness rules** (accepted by the CEO on 2026-12-23, before any results)

| KPI | Ready to price | Watchlist | Blocker |
| :- | :- | :- | :- |
| Usable answer rate | ≥ 90% | ≥ 80% and < 90% | < 80% |
| Unpaid cost share | ≤ 10% | > 10% and ≤ 20% | > 20% |
| Share of attempts from the top 10% of accounts | ≤ 50% | > 50% | Never |
| Chat share of AI cost | ≥ 60% | < 60% | Never |
| Chat adoption | ≥ 50% | ≥ 30% and < 50% | < 30% |
| Chat notebooks with two or more attempts | ≥ 60% | ≥ 40% and < 60% | < 40% |

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: created locally, `$0`, no model calls)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Length of the report's running text | Words | ≤ 600, not counting tables and chart labels | — |
| Minimum sample | Active notebooks and attempts | 30 and 200, both inclusive | — |
| Data label | "Synthetic data" for the dataset, "Simulated usage" for `dev`, "Guest usage" for invited guests on `dev` | Set by the data source; the owner cannot remove it | — |

**Outputs & state**
- Visible: the report file.
- Persisted: report and data file in a folder of their own for each run.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: The promo week is on the watchlist
  Given the synthetic promo week
  When the owner creates the report
  Then the overall rating is "Watchlist"
  And the report names the usable answer rate of 87.0% and the 75.0% share of the top 10% of accounts as the reasons
  And "Synthetic data" is visible beside the rating

Scenario: Usage on dev is labelled as simulated
  Given usage recorded on dev
  When the owner creates the report
  Then "Simulated usage" is visible beside the rating
  And the report says that the usage came from tests and which values were measured

Scenario: Guests are never shown as simulated usage
  Given guests and the owner used dev in the same week
  When the owner creates the report with the list of the guest tool
  Then "Guest usage" is visible beside the rating
  And only the usage of invited guests is counted

Scenario: The sample is too small
  Given a period with 29 active notebooks and 400 attempts in which every KPI is in the Ready range
  When the owner creates the report
  Then the results are marked as directional
  And the overall rating is "Watchlist"

Scenario: A value lies exactly on a threshold
  Given a usable answer rate of exactly 90%
  When it is rated
  Then the rating is "Ready to price"

Scenario: The report is free of private content
  Given usage data with internal account and notebook IDs
  When the owner creates the report
  Then neither the report nor the data file contains an internal ID, a title, a name, an email address or a prompt
```

**Edge & error cases**
- 89.96% is displayed as 90.0% → it is still rated Watchlist, and the report shows enough decimals to explain the rating.
- Two KPIs share the worst rating → both are named as reasons.
- The report is created twice for the same data → both reports contain the same values.

**Measurable criteria**
- All five CEO questions have an answer or a stated reason why there is none.
- A reader without a technical background finds the overall rating and its reasons in under 3 minutes. Checked once by hand before release.
- The report is readable at 390 px and 1440 px width, and does not rely on colour alone to show a rating.

**Deviations from reference:** None.

**Out of scope:** Sending the report; editing it in a browser; other languages than English.

**Open questions:** None.
