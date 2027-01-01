# Feature Specification: Chat Pricing Insights (Package 4.6.1)

**Feature Branch**: `023-chat-monetization-report`
**Created**: 2026-12-23
**Status**: Draft
**Package Source**: `spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md`
**SRS IDs in Scope**: `FR-BI-01`, `FR-BI-02`, `FR-BI-03`; used unchanged: `NFR-OBS-02`, `NFR-OBS-04`, `NFR-OBS-05`, `NFR-SEC-01`
**Release & Gate**: `v4.6` (`Gate v4.6`)
**Input**: User description: "Package 4.6.1 Chat Pricing Insights: give the CEO a short report on Chat usage, cost and repeat use, to decide whether Chat is ready to be priced and where limits belong."

> **Fictional scenario.** The CEO, the company and the users are invented. The engineering work is real, and so is the telemetry on `dev`, which the owner
> produced by testing the application. See the [request](story/01-request.md), the [brief](story/02-brief.md) and the [pilot](story/pilot-plan.md).

## Source Traceability & Package Scope *(mandatory)*

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-BI-01` | Chat Usage, Concentration & Adoption KPIs | [FR-BI-01](../../spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md#fr-bi-01--chat-usage-concentration--adoption-kpis) | `D33` |
| `FR-BI-02` | Cost per Useful Answer & Cost by Feature | [FR-BI-02](../../spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md#fr-bi-02--cost-per-useful-answer--cost-by-feature) | `D33`, `D4` |
| `FR-BI-03` | Executive Pricing Readiness Report | [FR-BI-03](../../spec/requirements/v4.6/package_4_6_1_chat_pricing_insights.md#fr-bi-03--executive-pricing-readiness-report) | `D33`, `D24`/`DEV-07` |

- **Within-Release Prerequisites (`spec/requirements/README.md`)**: The usage and token signals of package 4.5.7 (`NFR-OBS-02`, `NFR-OBS-04`) and a passed `Gate v4.5`. Both exist. `C-01`..`C-03` are not used or changed.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only. Only the project owner, who can already read the telemetry, creates a report. The CEO receives the finished file. No application role changes.
- **Data Residency (`D3`)**: No new storage. Telemetry stays where `D28` places it. Reports are stored on the owner's computer.
- **Upstream Flow-Back Status (`CC-01`)**: Pilot findings of 2026-12-23 are already in the FR card. The three open questions were answered on 2026-12-23 and are in the FR card, the brief and the dataset. `CC-06`: constitution 3.1.0 lists `v4.6`, and it was merged before implementation started. Findings of the implementation are in FR-007 and FR-029. The owner reviewed the page on 2026-12-23 and changed its layout: FR-022 and FR-023.

## Clarifications

### Session 2026-12-23

- Q: Should the AI cost of cancelled chat attempts count as unpaid cost? → A: No. It is shown separately and counts toward Chat's share of AI cost.
- Q: How much of the hosting cost should Chat carry in the estimated full cost per answer? → A: The same share as its share of AI cost.
- Q: In which currency should the report calculate AI cost? → A: Euros throughout, like the billing export. The synthetic dataset keeps its made-up dollar prices.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Compare typical and heavy Chat use (Priority: P1)

**SRS IDs**: `FR-BI-01`
**Actors**: Owner (creates the report); CEO (reads it)

The CEO wants to know how much a typical account and notebook use Chat, how far the heaviest ones are from that, how many try Chat at all, and how
many come back. Free limits and Pro allowances depend on it.

**Why this priority**: Every other figure builds on correctly counted attempts, accounts and notebooks.

**Independent Test**: Calculate the usage values for the [synthetic promo week](../../spec/requirements/v4.6/promo_week_dataset.md) and compare each one with its expected result.

**Acceptance Scenarios**:

1. **Given** the synthetic promo week, **When** the owner creates the report for 2026-12-14 to 2026-12-20, **Then** the median is 6 attempts per account and 3 per notebook, the top 10% of accounts made 75.0% of all attempts based on 2 accounts, and Chat adoption is 70.0% based on 40 active notebooks (`FR-BI-01`)
2. **Given** an attempt at 2026-12-13 23:59:59 UTC and one at 2026-12-21 00:00:00 UTC, **When** the owner creates the report for 2026-12-14 to 2026-12-20, **Then** neither attempt changes any value (`FR-BI-01`)
3. **Given** a period with 5 active notebooks and no attempts, **When** the owner creates the report, **Then** Chat adoption is 0.0%, and the median, concentration and repeat-use values are "not available" (`FR-BI-01`)

---

### User Story 2 - Know what a useful answer costs (Priority: P1)

**SRS IDs**: `FR-BI-02`
**Actors**: Owner (creates the report, maintains the prices); CEO (reads it)

The CEO wants the real cost of one useful answer, including the attempts that ended in a refusal or a failure. They also want to see how Chat compares
with documents and Studio, and what happens to the cost when a known price change takes effect.

**Why this priority**: A price for Pro cannot be set without a cost that can be trusted. The existing estimate uses the prices of other models.

**Independent Test**: Calculate all cost values for the synthetic promo week with its made-up prices and compare them with the expected results. Then remove one price and check that no report is created.

**Acceptance Scenarios**:

1. **Given** the synthetic promo week with 348 answered, 40 refused and 12 failed attempts, **When** the owner creates the report, **Then** the AI cost per answer is $0.0129, the unpaid cost share is 9.6%, and the estimated full cost per answer is $0.0503 (`FR-BI-02`)
2. **Given** one call with 10,000 input tokens, of which 2,000 are cached, and 750 output tokens, and prices of $1.00, $0.10 and $4.00 per 1,000,000 tokens, **When** its cost is calculated, **Then** the cost is $0.0112 (`FR-BI-02`)
3. **Given** a price list with a higher price for the answer model from 2027-01-01, **When** the owner creates a report for a week in December 2026, **Then** the AI cost per answer uses the December price, and the cost per answer from 2027-01-01 is shown beside it (`FR-BI-02`)
4. **Given** a model in the data that is missing from the price list, **When** the owner creates the report, **Then** no report is created and the error message names the model (`FR-BI-02`)
5. **Given** cancelled attempts that used tokens, **When** the owner creates the report, **Then** their cost is shown separately, and neither the AI cost per answer nor the unpaid cost share includes it (`FR-BI-02`)
6. **Given** no hosting cost for the period, **When** the owner creates the report, **Then** the AI cost per answer is shown, and the estimated full cost per answer is "not available" with the reason (`FR-BI-02`)
7. **Given** 4 document recognition calls, a price of $10.00 per 1,000 pages and no bill, **When** the owner creates the report, **Then** document recognition costs $0.60 and is marked as an upper estimate of 15 pages per call, and Chat's share of AI cost is still shown and rated (`FR-BI-02`, `FR-BI-03`)

---

### User Story 3 - Decide from one short report (Priority: P1)

**SRS IDs**: `FR-BI-03`
**Actors**: Owner (creates the report); CEO (reads it)

The CEO opens one file and sees the overall rating and four key values first, then the six rated values with their targets. Short answers to the four questions about the numbers follow, each with its sample size. The rating answers the fifth. The
report says openly what the data cannot prove.

**Why this priority**: The CEO asked for a decision aid, not for a set of numbers.

**Independent Test**: Create the report from the synthetic promo week without a network connection. Check its rating, reasons, label, order and length.

**Acceptance Scenarios**:

1. **Given** the synthetic promo week, **When** the owner creates the report, **Then** the overall rating is "Watchlist", the usable answer rate of 87.0% and the 75.0% share of the top 10% of accounts are named as the reasons, and "Synthetic data" is visible beside the rating (`FR-BI-03`)
2. **Given** a period with 29 active notebooks and 400 attempts in which every KPI is in the Ready range, **When** the owner creates the report, **Then** the results are marked as directional and the overall rating is "Watchlist" (`FR-BI-03`)
3. **Given** a usable answer rate of exactly 90%, **When** it is rated, **Then** the rating is "Ready to price" (`FR-BI-03`)
4. **Given** usage data with internal account and notebook IDs, **When** the owner creates the report, **Then** neither the report nor the data file contains an internal ID, a title, a name, an email address or a prompt (`FR-BI-03`, `NFR-SEC-01`)

---

### User Story 4 - Report on real telemetry from the cloud (Priority: P2)

**SRS IDs**: `FR-BI-01`, `FR-BI-03`, `Gate v4.6` #3
**Actors**: Owner (creates the report); CEO (reads it)

No real users exist. The report therefore uses everything that the cloud has recorded on `dev`: the owner's tests of the application and the pilot, 18 to 23
December 2026. The owner decided this on 2026-12-24 instead of running a simulated week. The pilot kept its own count of attempts, which shows whether the
telemetry can be trusted.

**Why this priority**: It needs the first three stories. `Gate v4.6` still requires it before the release.

**Independent Test**: Run a small simulation against a local copy of the application and compare its own log with the usage events that copy recorded.

**Acceptance Scenarios**:

1. **Given** usage recorded on `dev`, **When** the owner creates the report, **Then** "Simulated usage" is visible beside the rating, and the report says that the usage came from tests and which values were measured (`FR-BI-03`)
2. **Given** 20 listed accounts and 2 other active accounts, **When** the owner creates the report for the listed accounts, **Then** no usage or token value includes the 2 other accounts, and the report states that 2 active accounts were left out (`FR-BI-01`)
3. **Given** a finished simulation with its own log, **When** the owner compares it with the report, **Then** the attempts match for each outcome, or every difference is explained (`Gate v4.6` #3)

### Edge Cases *(mandatory)*

**Counting (`FR-BI-01`)**

- **Tie at the edge of the top 10%**: The group size stays the same. The share does not depend on which one is chosen.
- **Only refused or failed attempts**: The notebook counts as having used Chat.
- **Notebook only deleted in the period**: It is not active.
- **One account with several notebooks**: Its attempts are added up for the account values.
- **Listed account that is not active in the period**: The report states how many listed accounts were inactive.

**Cost (`FR-BI-02`)**

- **Cancelled attempt that used tokens**: It is not an attempt. Its cost is shown separately and belongs to the Chat group.
- **User leaves, but the service completes the answer**: It counts as the recorded outcome. The pilot showed this on `dev`.
- **Failed AI call**: It records no tokens, so its cost is unknown. The report states the number of failed AI calls.
- **Attempt that fails before any AI call**: It counts as an attempt with a cost of 0.
- **Follow-up suggestions created after midnight**: They belong to the latest earlier answer in the same notebook, on that answer's day. Without such an answer, their cost is "not assigned".
- **Notes assistant action or Studio "Explain"**: Both publish an answer in Chat and are recorded as a chat turn, so they count as attempts.
- **AI call in a notebook without any usage event**: Its account is unknown. A report limited to listed accounts leaves it out and shows its cost separately.
- **Bill without an entry for the last day of the period**: Hosting is "not available".
- **Scanned document**: The telemetry records the document recognition call, but not its number of pages. Every call counts as 15 pages, the most one call can send, also if it failed. The call names no notebook, so the cost covers the whole environment.
- **Model without cached input or output**: Its price entry leaves those prices out. If such tokens appear anyway, the price is missing.
- **Promotion that Google's price list leaves out**: The price until its last day is reduced, and the full price applies from the next day. The source names the promotion.
- **Price change during the period**: Each call uses the price that applied on its day.
- **Bill in another currency than the prices**: Hosting counts as missing (FR-018), with the reason.
- **Model with a price only in another currency**: Its price is missing, so there is no report. The message names the model and both currencies.

**Report (`FR-BI-03`, `NFR-SEC-01`)**

- **89.96% is displayed as 90.0%**: It is still rated Watchlist. The report shows enough decimals to explain the rating.
- **Two KPIs share the worst rating**: Both are named as reasons.
- **Second report for the same data**: It contains the same values.
- **Usage data that cannot be read completely, or a failure while creating the report**: No report and no partial file. Earlier reports stay unchanged.
- **Reader without access to the telemetry (`FR-WM-04`, `NFR-SEC-02`)**: The report gives no link or access to it.

The source-scope, citation and upload rules of `spec/requirements/README.md` do not apply. The feature reads no sources and generates no AI content.

## Requirements *(mandatory)*

### Terms

- **Attempt**: one recorded chat turn with the outcome answered, refused or failed (`NFR-OBS-04`).
- **Active notebook**: at least one usage event in the period other than its deletion. **Active account**: at least one active notebook.
- **Period**: 1 to 90 full UTC days. The start is included, and the end is excluded and no later than the start of the current day. Default: the last 7 full days.
- **Not available**: shown with its reason, and never as zero.

### Functional Requirements

**Usage and repeat use**

- **FR-001 (`FR-BI-01`)**: *(Event-driven)* When the owner requests a report for a period, the system MUST calculate active accounts, active notebooks and attempts by outcome from the usage events of that period.
- **FR-002 (`FR-BI-01`)**: *(Event-driven)* When the owner requests a report, the system MUST calculate per account and per notebook: the median number of attempts, the average in the top 10%, and the top 10%'s share of all attempts.
- **FR-003 (`FR-BI-01`)**: *(Event-driven)* When the owner requests a report, the system MUST calculate Chat adoption (notebooks with at least one attempt ÷ active notebooks). Among notebooks with an attempt, it MUST also calculate the shares with one, two to four, five or more, and two or more attempts, and the share with attempts on two or more UTC days.
- **FR-004 (`FR-BI-01`)**: *(Ubiquitous)* The system MUST calculate medians, top 10% values and repeat use only from accounts or notebooks with at least one attempt. It MUST round the size of the top 10% up to a whole number of at least one.
- **FR-005 (`FR-BI-01`)**: *(Event-driven)* When the owner supplies a list of accounts, the system MUST limit every value based on usage events or tokens to them. It MUST state how many other active accounts were left out and how many listed accounts were inactive. For telemetry from 2026-12-30 on, when guests could first use `dev`, the owner MUST say whose usage the report covers: listed own accounts, or invited guests.
- **FR-006 (`FR-BI-01`)**: *(Unwanted)* If the period contains no attempts, then the system MUST show the medians, concentration and repeat use as "not available" and still show the number of active notebooks.
- **FR-007 (`FR-BI-01`)**: *(Unwanted)* If the usage data cannot be read completely, then the system MUST create no report and name the missing data. This includes a period that starts more than 30 days (30 × 24 hours) before the report is created, a period without any usage event, recorded AI calls with over 1% fewer tokens than the token metric, and fewer attempts than the action metric. If one of the two metrics has no data although usage was recorded, completeness is unknown and there is no report either.

**Cost**

- **FR-008 (`FR-BI-02`)**: *(Ubiquitous)* The system MUST calculate AI cost from recorded tokens with the price of the model used, separately for uncached input, cached input and output. Cached tokens MUST be charged only at the cached price, and reasoning tokens only as part of output.
- **FR-009 (`FR-BI-02`)**: *(Ubiquitous)* Every price MUST be 0 or higher, per 1,000,000 tokens or, for document recognition, per 1,000 pages. It MUST state its currency, its source and the date from which it applies. All prices used in one report MUST have the same currency: euros for real telemetry, like the billing export, and dollars for the synthetic dataset. The price list can also hold prices in other currencies, but a report MUST NOT use them.
- **FR-010 (`FR-BI-02`)**: *(Event-driven)* When a report is requested, the system MUST assign the AI cost of each attempt to its outcome. This cost covers the question embedding, the answer, code correction and the follow-up suggestions for that answer. It also covers notes assistant calls that publish their answer in Chat.
- **FR-011 (`FR-BI-02`)**: *(Event-driven)* When a report is requested, the system MUST calculate the usable answer rate (answered ÷ all attempts), the AI cost per answer (cost of all attempts ÷ answered attempts) and the unpaid cost share (cost of refused and failed attempts ÷ cost of all attempts).
- **FR-012 (`FR-BI-02`)**: *(Event-driven)* When the data contains cancelled attempts, the system MUST show their cost separately and include it in the Chat group. This cost MUST NOT count toward the AI cost per answer or the unpaid cost share.
- **FR-013 (`FR-BI-02`)**: *(Event-driven)* When a report is requested, the system MUST divide total AI cost into the four groups below. It MUST also show the number of notebooks with document or Studio cost and at most one attempt, with that cost as a share of all token-based cost.
- **FR-014 (`FR-BI-02`)**: *(Event-driven)* When hosting cost for the period is available, the system MUST show an estimated full cost per answer: (Chat's AI cost + Chat's share of hosting) ÷ answered attempts. Chat's share of hosting MUST equal its share of total AI cost. The report MUST label the value as an estimate, and it MUST NOT affect the rating.
- **FR-015 (`FR-BI-02`)**: *(Event-driven)* When the price list contains a price for a model in the data that applies only after the period, the system MUST also show the AI cost per answer on the next date on which such a price applies, together with that date. This value MUST NOT affect the rating. The report MUST state until when the current prices are valid. If no later price is known, it MUST say so and leave the value out.
- **FR-016 (`FR-BI-02`)**: *(Unwanted)* If a model in the data has no price for the period, for one of its kinds of tokens or in the currency of the report, then the system MUST create no report and name the model. The same applies to document recognition if the data contains such a call. It MUST NOT use another model's price.
- **FR-017 (`FR-BI-02`)**: *(Unwanted)* If the outcome of a chat call that used tokens cannot be determined, then the system MUST show its cost as "not assigned" and never add it to answered attempts.
- **FR-018 (`FR-BI-02`)**: *(Unwanted)* If hosting cost is missing, then the system MUST say so, show the estimated full cost as "not available" and still show and rate all other values.
- **FR-019 (`FR-BI-02`)**: *(Unwanted)* If there are no answered attempts, then the system MUST show the cost per answer as "not available".
- **FR-020 (`FR-BI-02`)**: *(Ubiquitous)* Document recognition cost MUST be calculated as the number of calls in the period × 15 pages × the price per page, and the report MUST label it as an upper estimate. Hosting cost MUST come from the bill, before credits and discounts, and MUST include the database, the servers and the storage, even if the bill shows them without a label. The report MUST state that both cover the whole environment and not only the listed accounts. The system MUST NOT convert currencies.

| Group (`FR-BI-02`) | Recorded features |
| :--- | :--- |
| Chat | `chat`, `code_execution`, `follow_ups`, `notes_assistant` |
| Documents | `ingestion`, `source_guide`, plus document recognition (upper estimate) |
| Studio | `report`, `mindmap`, `data_table`, `flashcards`, `quiz`, `quiz_grading`, `learning_overview`, `slide_deck`, `infographic`, `report_suggestions` |
| Other | `overview`, `topic_emoji`, and any feature not listed, shown by name |

**Report**

- **FR-021 (`FR-BI-03`)**: *(Event-driven)* When the KPIs have been calculated, the system MUST create one self-contained report that opens in a browser without a network connection, and one data file with every value in it. Each run MUST have its own folder.
- **FR-022 (`FR-BI-03`)**: *(Ubiquitous)* The report MUST start with its question, the overall rating and the data label. Four key values MUST follow in boxes of equal size, in this order: chat attempts of a typical account, usable answer rate, Chat's share of AI cost, and chat notebooks used on two or more days. Below them MUST come the six rated KPIs with their targets, those that are reasons for the rating first, and then the period and the sample size.
- **FR-023 (`FR-BI-03`)**: *(Ubiquitous)* The report MUST answer the questions in this order: usage, cost per answer, cost by feature, repeat use. Each answer MUST start with one plain sentence, followed by its numbers and sample size. Every table column MUST hold one kind of value in one number format. A value that is not available MUST appear as a dash, with its reason below the table. Tables of cost by group or by feature MUST be sorted by cost, highest first. A table with a single value column MUST NOT show column headers, because its title names the value. The page MUST use the colours and fonts of the application, in its light and dark theme.
- **FR-024 (`FR-BI-03`)**: *(Ubiquitous)* The system MUST rate the six KPIs below from their unrounded values. The overall rating MUST be the worst single rating. Its reasons are everything that would lead to this rating on its own: a KPI, a sample that is too small (FR-025) or a KPI that is not rated (FR-026).
- **FR-025 (`FR-BI-03`)**: *(State-driven)* While the sample has fewer than 30 active notebooks or fewer than 200 attempts, the report MUST mark all results as directional, and the overall rating MUST be no better than Watchlist.
- **FR-026 (`FR-BI-03`)**: *(Unwanted)* If a rated KPI is "not available", then the report MUST show it as not rated, and the overall rating MUST be no better than Watchlist.
- **FR-027 (`FR-BI-03`)**: *(Ubiquitous)* The report MUST state its limits: one short period, no proof of monthly behaviour or willingness to pay, what the cost excludes, and that final hosting amounts are only available for periods that ended at least 3 days ago.
- **FR-028 (`FR-BI-03`)**: *(State-driven)* While the report uses the synthetic dataset, it MUST show "Synthetic data" beside the overall rating and on every printed page. While it uses data from `dev`, it MUST show "Simulated usage" there instead, or "Guest usage" if it covers only invited guests (`FR-GA-01`). The data file MUST carry the same label, and the owner MUST NOT be able to remove it. The system MUST accept only the list of the guest tool for "Guest usage", and MUST leave out the owner's test invitations and every other account. The system MUST read only telemetry recorded by the `dev` services, so that the label is always true.
- **FR-029 (`FR-BI-03`)**: *(State-driven)* While the report uses data from `dev` that is not limited to guests, it MUST state that the usage came from tests of the application, that adoption, concentration and repeat use therefore say nothing about demand, and that answer rate and cost were measured only for the questions asked. While it covers invited guests, it MUST state instead that the guests are fictional and played by automated tests, that their use says nothing about real visitors or demand, that no document recognition is counted, because guests cannot use it (`FR-GA-05`), and that the cost with hosting is an upper estimate.
- **FR-030 (`FR-BI-03`, `NFR-SEC-01`)**: *(Ubiquitous)* The report and its data file MUST NOT contain prompts, answers, source text, titles, file names, names, email addresses, credentials or internal IDs. Accounts and notebooks MUST appear as neutral labels such as "Account 1".
- **FR-031 (`FR-BI-03`)**: *(Unwanted)* If creating the report fails, then the system MUST leave earlier reports unchanged and leave no partial report behind.
- **FR-032 (`FR-BI-01`, `FR-BI-02`, `FR-BI-03`)**: *(Ubiquitous)* Creating a report MUST NOT change application data, telemetry, quotas or cloud resources, and MUST NOT call an AI model.

| KPI (`FR-BI-03`) | Ready to price | Watchlist | Blocker |
| :--- | :--- | :--- | :--- |
| Usable answer rate | ≥ 90% | ≥ 80% and < 90% | < 80% |
| Unpaid cost share | ≤ 10% | > 10% and ≤ 20% | > 20% |
| Share of attempts from the top 10% of accounts | ≤ 50% | > 50% | Never |
| Chat share of AI cost | ≥ 60% | < 60% | Never |
| Chat adoption | ≥ 50% | ≥ 30% and < 50% | < 30% |
| Chat notebooks with two or more attempts | ≥ 60% | ≥ 40% and < 60% | < 40% |

**Simulation**

The simulation is built and tested. The report for the CEO does not need it (decided on 2026-12-24).

- **FR-033 (`Gate v4.6` #3)**: *(Event-driven)* When a simulation runs, it MUST keep its own log of every attempt with time, account label, notebook and outcome, independent of the telemetry. An attempt whose result it could not see MUST be logged as unknown.
- **FR-034 (`Gate v4.6` #3)**: *(Ubiquitous)* A simulation MUST use the application only as a user can, through the browser or the public interface. It MUST NOT write telemetry itself, change recorded outcomes or stage failures.
- **FR-035 (`Gate v4.6` #3, `D24`)**: *(Unwanted)* If the target is neither a local copy nor `dev`, or a run on `dev` was not explicitly confirmed or does not take place on its planned UTC date, then the simulation MUST NOT start. It MUST stop when it reaches its limit on attempts, time or consecutive failures, or when the planned date ends.

### Key Entities *(include if feature involves data)*

- **Usage event** (`NFR-OBS-04`): an existing record of one user action with time, account, notebook, action and outcome. Read only.
- **AI call** (`NFR-OBS-02`): an existing record of one model call with model, feature, notebook, token counts and success. Linked to an attempt by its trace ID. Follow-up suggestions are linked by notebook and time. Read only.
- **Price entry** (`FR-BI-02`): model, prices for input, cached input and output, currency, source and start date. A model can have several entries with different start dates.
- **Document recognition call** (`NFR-OBS-02`): an existing record of one call to the service that reads scanned pages. It has a time, but no page count and no notebook. Read only.
- **Billing amount** (`FR-BI-02`): hosting cost for the period and its currency. Optional.
- **Account list** (`FR-BI-01`): the accounts a report covers. Stays on the owner's computer.
- **Report** (`FR-BI-03`): rating, reasons, KPI values with sample sizes, prices used, data label and limits. Contains no internal IDs.
- **Simulation log** (`Gate v4.6` #3): the simulation's own record of its attempts. Stays on the owner's computer.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-BI-01`, `FR-BI-02`, `FR-BI-03`, `Gate v4.6` #1)**: All values and ratings for the synthetic promo week match the [expected results](../../spec/requirements/v4.6/promo_week_dataset.md#expected-results) (100%).
- **SC-002 (`FR-BI-02`, `Gate v4.6` #2)**: A missing model price prevents the report in 100% of cases. Missing hosting cost and a sample that is too small are shown as specified.
- **SC-003 (`FR-BI-01`, `Gate v4.6` #3)**: The report on the usage recorded on `dev` is created from complete telemetry. A sample below 30 active notebooks or 200 attempts is marked as directional. Where a separate log exists, the attempts match it for each outcome, or every difference is explained.
- **SC-004 (`FR-BI-02`)**: The costs of Chat, Documents, Studio and Other add up to total AI cost.
- **SC-005 (`FR-BI-03`)**: All five CEO questions have an answer or a stated reason why there is none.
- **SC-006 (`FR-BI-03`)**: A reader without a technical background finds the overall rating and its reasons in under 3 minutes. The running text has at most 600 words, not counting tables and chart labels. Checked once by hand before release.
- **SC-007 (`FR-BI-03`)**: The report is readable at 390 px and 1440 px width and shows ratings without relying on colour alone.
- **SC-008 (`NFR-SEC-01`)**: The report and its data file contain no internal ID, personal data or user content.
- **SC-009 (`D4`)**: The feature adds no fixed monthly cost.
- **SC-010 (`Gate v4.6` #4)**: The local automated suites of `Gate v4.5` still pass.

## Assumptions & Out of Scope

- **Assumptions**:
  - The existing telemetry is sufficient. The [pilot](story/pilot-plan.md#results) linked all 21 attempts and all 15 follow-up requests without a telemetry change. Failed chat attempts and longer documents were not tested.
  - Chat sometimes replies with a question of its own. The telemetry records this as answered, and the report follows it. The pilot saw none, so the effect is unknown. The report's limits mention it.
  - Document recognition is so small at the expected use that the worst case is good enough. The owner decided this on 2026-12-23. The rule is reviewed once the bill shows real amounts.
  - The report is in English.
  - Raw telemetry is kept for 30 days by default, so a report must be created within that time.
- **Separate approval**: Running the simulation on `dev` would cost money and needs the owner's approval (`D24`). No run is planned.
- **Out of Scope / Deferred**: Prices, tiers, quotas, a paywall or billing; a dashboard in the application; scheduled reports; sending the report; forecasts of revenue, conversion or churn; gross margin; comparison of two periods; user segments; automatic price updates; currency conversion; shared notebooks (`FR-WM-06`, `v6.0`).

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: None of `C-01`..`C-03`. The feature reads existing telemetry and does not touch authorization, publication, cancellation or application data. `NFR-SEC-01` applies to its output.
- **Review relevance**: R1 to R3 do not apply to application code, because no route, service or shared workflow changes. The plan must confirm this for the final diff.
- **Unresolved ownership questions**: None. The [plan](plan.md) assigns every module (`D34`).
