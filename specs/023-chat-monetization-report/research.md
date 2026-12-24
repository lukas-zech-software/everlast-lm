# Research: Chat Pricing Insights (Package 4.6.1)

**Date**: 2026-12-23 | **Spec**: [spec.md](spec.md) | **SRS IDs**: `FR-BI-01`, `FR-BI-02`, `FR-BI-03`, `NFR-SEC-01`, `NFR-OBS-02`, `NFR-OBS-04`

Sources: the code on this branch, the [pilot](story/pilot-plan.md#results), read-only queries on the pilot's telemetry, and Google's documentation, all read on 2026-12-23.

## R1. Where the report lives (`FR-BI-03`, `D33`)

- **Decision:** A second local command, `pnpm bi:pricing`, beside the existing `pnpm bi:report`. Its code goes into `business-intelligence/pricing/`.
- **Rationale:** The two reports have different readers, periods and rules. The existing one shows technical values and continues with warnings when a query fails. The new one must stop when data is missing. Both share the code for sign-in, billing and prices.
- **Rejected:** A new section in the existing report, because it would mix both rule sets in a script of 961 lines. A page inside the application, because the package excludes it and the CEO needs no account.

## R2. Where the numbers come from (`FR-BI-01`, `FR-BI-02`)

- **Decision:** Read `everlast.usage` events from Cloud Logging and AI calls from Cloud Trace, through their read APIs. Join them by trace ID.
- **Rationale:** Usage events carry account, notebook and outcome, but no tokens. AI calls carry tokens, model, feature and notebook, but no account. The token metric has no outcome and no trace ID, so it cannot answer what a refused attempt costs. The pilot linked all 21 attempts this way.
- **Verified:** On the pilot's ten minutes, the filter `label:gen_ai.operation.name` returned 66 of 328 traces and all 135 AI call records, with the same input tokens (83,816) as an unfiltered read.
- **Document recognition:** These calls are also in Cloud Trace, with `gcp.client.service` = `documentai` and `everlast.gcp.operation` = `process`. A trace can contain such a call without any AI call, so they need a query of their own. This is known from the code. The pilot had no scanned document, so it is not yet seen on `dev`.
- **Limits:** Detailed reads return at most 100 traces per page. The read quota is 300 units per minute, and one call uses 25, so about 12 calls per minute ([quotas](https://docs.cloud.google.com/trace/docs/quotas)). A week of 400 attempts needs an estimated 10 to 20 calls. The reader waits between calls and retries when it reaches the quota.
- **Rejected:** The BigQuery link, although Google recommends it for high volume. It needs a deployment, and this volume is small. The token metric alone, for the reason above.

## R3. How incomplete data is noticed (`FR-BI-01`, FR-007)

- **Decision:** Stop without a report in these cases:
  1. The period starts more than 30 × 24 hours before the report is created, because logs and traces are deleted after 30 days.
  2. A read fails, or a page is missing after the retries.
  3. The recorded AI calls contain over 1% fewer tokens than the independent token metric, or fewer chat attempts than the action metric.
- **Added while building:** The records of the period plus one hour on both sides are compared with the metrics of the period, because metrics are written up to a minute later. A metric without any data also stops the report. Without this rule, a wrong metric name would look like complete data.
- **Verified on 2026-12-23:** Read from `dev`, the pilot's 21 attempts and their tokens match both metrics.
- **Rationale:** Missing AI calls would make Chat look cheaper than it is, without any error. In the pilot, both sources matched exactly. The 1% allows for calls at the edges of the period.
- **Rejected:** A warning in the report. The spec requires no report when data is incomplete.

- **Only `dev`:** Log events and AI calls name the Cloud Run service that recorded them, for example `everlast-dev-api`. The reader keeps only `everlast-dev-*`. If nothing is left, there is no report. The metrics of the completeness check (R3) are not filtered, so chat use in another environment would stop the report instead of distorting it. Today only `dev` is deployed.

## R4. What belongs to one attempt (`FR-BI-02`, FR-010, FR-012, FR-017)

Reading the code changed three assumptions.

| Finding | Decision |
| :-- | :-- |
| Notes assistant actions and Studio's "Explain" publish their answer in Chat and record a chat turn. Notes assistant calls carry the feature `notes_assistant`, which the card put into Other | They stay attempts, because the event counts them. Their AI calls in the same trace belong to the attempt and to Chat. No other `notes_assistant` calls exist, so the feature always belongs to Chat |
| Follow-up suggestions have their own trace. The service creates them only for answers, never for refusals | Assign them to the latest earlier answer in the same notebook. The usage event has no message ID, so an exact link is not possible. It is not needed either, because cost is only added up per outcome |
| A cancelled attempt leaves no event and no log entry. Every failure leaves a `failed` event | Chat calls in a finished request without an event are **cancelled**. Chat calls whose request record is missing are **not assigned**. If a prepared question (notes assistant or "Explain") is sent twice, its second question embedding also counts as cancelled |

- An attempt belongs to the day on which its usage event was recorded. Its AI calls follow it, even if they started before midnight, and so do its follow-up suggestions after midnight. All other calls belong to the day on which they started.
- To find such calls, the reader loads one extra hour on both sides of the period.
- **Rejected:** A new "cancelled" event. It would change the application, and the telemetry already allows the distinction.

## R5. Which account an AI call belongs to (`FR-BI-01`, FR-005)

- **Decision:** Use the notebook. A notebook has exactly one owner (`FR-WM-04`), and usage events carry both IDs. If a notebook has AI calls but no usage event, its account is unknown. A report limited to listed accounts leaves these calls out and shows their cost separately.
- **Rejected:** Adding the account to traces. That needs a deployment and puts more personal data into the telemetry.

## R6. Prices (`FR-BI-02`, FR-008, FR-009, FR-015, FR-016)

- **Decision:** One reviewed file, `business-intelligence/pricing/prices.json`. Each entry has the exact model name, currency, three prices, source and start date. Both reports use it.
- **Euros (changed in the review, 2026-12-24):** `pnpm bi:prices` reads them from Google's [Cloud Billing Catalog](https://docs.cloud.google.com/billing/docs/reference/rest/v1/services.skus/list) with the official library and saves changed prices in the file. The owner checks and commits the change. The entries it reads are the ones that the bill of `dev` names. Google converts the prices, not the command.
- **Promotion:** The catalog lists only the full price of Gemini 3.8 Flash. The bill charges that price too and subtracts "Gemini 3.8 Flash Price Promotion - 50% off" as a credit. The promotion ends on 31 December 2026. `catalog.mjs` therefore states it explicitly and creates two entries. Without it, the cost of December would be twice as high.
- **Precision:** The catalog rounds the price of a single token to a billionth of a euro. Compared with the bill, prices are therefore up to 0.5% lower.
- **Two currencies in one file:** The existing report keeps dollars, as before. The pricing report uses euros for `dev`. Each report uses only entries in its own currency, and the pricing report stops if a model has a price only in another one.
- **Fixes in the existing report:** It charges unknown models at the price of Gemini 2.5 Flash and charges cached tokens twice. The deployed models are not in its table, so its current AI cost is wrong. With the shared file, it charges cached tokens once and shows "no price" for an unknown model.
- **Rejected:** Reading prices from an API while a report is created, because the same report could then change its values. The price export to BigQuery, because it is not switched on and the catalog needs no setup. Taking AI cost from the bill, because the bill does not know features or outcomes.

## R7. Exact arithmetic (`FR-BI-03`, FR-024)

- **Decision:** Calculate money as whole numbers in millionths of a price unit (`BigInt`), and compare shares by multiplication instead of division. Round only for display.
- **Rationale:** Ordinary decimal arithmetic can turn exactly 10% into 10.000000000000002% and change a rating.
- **Rejected:** A decimal library. Two small functions are enough.

## R8. Hosting and document recognition (`FR-BI-02`, FR-014, FR-018, FR-020)

- **Decision:** Extend the existing billing query so that it accepts an exact period. Cloud services labelled `app=everlast-lm` count as hosting. So do Cloud SQL, Cloud Run and Cloud Storage without the label `app`, but not with the label of another app. Vertex AI and Document AI are left out, because their cost is calculated from tokens and calls. Any other project-level service is named in the report and not added.
- **Late data:** The bill arrives hours to days later. If it has no entry for the last day of the period, hosting is "not available". A query that is still running is not an empty bill: Google's library waits for it. After five minutes BigQuery stops the query, and the command reports an error.
- **Document recognition (owner's decision, 2026-12-23):** Number of calls on `dev` × 15 pages × price per page. 15 is the most pages one call can send (`ONLINE_PAGE_LIMIT` in `packages/cloud/src/ocr.ts`). The telemetry has no page count, and at the expected use the cost is too small to matter, so the worst case is good enough.
- **Price:** Google's catalog lists the Layout Parser per page and shows it per 1,000 pages (€9.11, or $10.00, read on 2026-12-24), so one call costs at most €0.14.
- **Effect on the rating:** Too many pages can only make Chat's share look smaller. The estimate therefore cannot turn "Watchlist" into "Ready". Close to the 60% threshold it could do the opposite.
- **Not checked:** No second source confirms the number of these calls, unlike tokens and attempts (R3). A failed read still stops the report.
- **Later:** Compare the estimate with the billed amount after the next billing period and correct the rule.
- **Rejected:** Taking the amount from the bill, because the rated Chat share would then depend on a bill that arrives late. Recording the page count, because it needs a change to the application and a deployment for a negligible amount.
- **Corrected on 2026-12-24:** The first version counted only labelled entries. The bill of `dev` shows Cloud Run without labels, so the servers were missing. The project runs no other Cloud Run services than those of the application.
- **Rejected for hosting:** Typing the amount by hand, because nobody could check it later. Adding labels to Cloud Run, because this needs a deployment and does not change past bills.

## R9. The report file (`FR-BI-03`, FR-021 to FR-031)

- **Decision:** One HTML file with built-in styles, fonts and charts, plus `data.json`. A content security policy blocks every network request. No JavaScript.
- **Design (owner's review, 2026-12-23):** The page uses the colours, fonts and shapes of the application, in light and dark. It copies the colour values, because the report must not import from `apps/`. A test compares the copy with the application's stylesheet. The two fonts are the same packages the application uses, added to the root as development dependencies and built into the file.
- **Charts are part of the tables:** Each row has its name, a bar and its numbers, so that no value appears twice and all values line up. Every column holds one kind of value.
- **Writing:** Both files are written into a temporary folder, which is renamed when complete. A failed run leaves nothing behind. There is no `latest` folder, because it would overwrite an earlier report.
- **Privacy:** The reader keeps only a fixed list of telemetry fields. This matters on `dev`, where traces contain complete questions and answers (`DEV-10`). Raw telemetry is never written to disk. Internal IDs become "Account 1" and "Notebook 1" before rendering.
- **Rejected:** PDF, because it is hard to read on a phone. The browser can still print the report.

## R10. Synthetic promo week (`Gate v4.6` #1)

- **Decision:** A generator creates the promo week as log entries and traces in the format of the Google APIs. They pass through the same reader as real data.
- **Rationale:** The test then covers the join of events and tokens, where mistakes are most likely, and not only the arithmetic.
- **Clock:** The generator also supplies a fixed current time, 2026-12-21. Otherwise the 30-day limit (R3) would block the synthetic report from January on.
- **Rejected:** A prepared table of totals, because it would skip the reader.

## R11. Simulated week (`Gate v4.6` #3, FR-033 to FR-035)

- **Decision:** `pnpm simulate:usage`, started once per simulated day, because repeat use is measured in UTC days. A fixed plan lists accounts, notebooks and questions for each day. Progress is saved, so an interrupted day continues without asking a question or adding a document twice. On `dev`, a day runs only on its planned UTC date.
- **Reused:** The existing API test client in `scripts/cloud-dev/`, Playwright, and what the pilot script taught us. Most questions go through the API and some through the browser.
- **Account list:** The application does not show internal account IDs. A second command finds them through the notebooks in the simulation log.
- **Rejected:** One long run with a changed clock, because Google records real time. A scheduled cloud job, because it would add infrastructure and run without the owner.
- **Not run (2026-12-24):** The owner decided to report on the usage already recorded on `dev`. The top 10% is therefore a single account, and the report says so.

## R12. Tests (`CC-02`)

- **Decision:** Node's built-in test runner, as for the existing BI report, added to `pnpm test:scripts`, which CI already runs. No test needs the cloud.
- **By hand, once before release:** Readability at 390 px and 1440 px, the label on printed pages, and the three-minute reading test.
