# Everlast LM — Business Intelligence

> **Learning & showcase scope:** Everlast LM is a single-developer test and learning project (`D4` / `D24`). There is no real external enterprise data lake attached to this repository and no external consumers reading live production data. Everything in this folder exists as a structured, realistic exercise proving that a product repository can span the full lifecycle from **Business Requirements (Specifications) as Input** to **Governed Business Intelligence Data as Output**, with domain semantics owned where the data is produced.

This README is written for three readers:

- **Managers & Stakeholders** → jump straight to [Quick Links to Live Google Cloud Dashboards](#quick-links-to-live-google-cloud-dashboards) and [KPI Sections](#the-4-kpi-sections).
- **Data Engineers (another subsidiary / central Data Lake team)** → see [End-to-End Data Flow](#end-to-end-data-flow) and [External Data Lake Interface](#external-data-lake-interface-for-data-engineers).
- **Developers (fast local analysis & testing)** → see [Local BI Report Script (JSON + HTML)](#local-bi-report-script-json--html).
- **Anyone deciding on a price for Chat** → see [Pricing Report for Chat](#pricing-report-for-chat).

---

## Quick Links to Live Google Cloud Dashboards

Assuming access to the dev Google Cloud project (`lukas-gcloud-playground`, EU region `europe-west4`), click any link below to view live metrics, costs, logs, and errors directly. *(For another project or environment, replace `lukas-gcloud-playground` in the URL query parameter.)*

| What you want to see | Google Cloud Service | Direct Console Link (`dev`) |
| :--- | :--- | :--- |
| **All-in-One KPI Dashboard** (`everlast-dev-observability`: Costs/Billable Compute, AI Usage, API & Web Health/Load, Errors & Logs) | Cloud Monitoring | [Open Cloud Monitoring Dashboards](https://console.cloud.google.com/monitoring/dashboards?project=lukas-gcloud-playground) |
| **Errors by Severity & Product Usage SQL Dashboard** (`everlast-dev-bi-log-analytics`) | Cloud Monitoring (Log Analytics) | [Open Cloud Monitoring Dashboards](https://console.cloud.google.com/monitoring/dashboards?project=lukas-gcloud-playground) |
| **Cloud Costs by Service & Product** (group by *Service*, filter label `app:everlast-lm`) | Cloud Billing Reports | [Open Cloud Billing Reports](https://console.cloud.google.com/billing/reports?project=lukas-gcloud-playground) |
| **Error Groups & Recurring Exceptions** | Cloud Error Reporting | [Open Error Reporting](https://console.cloud.google.com/errors?project=lukas-gcloud-playground) |
| **Log Analytics SQL Explorer** (`everlast-dev-logs._AllLogs`) | Cloud Logging | [Open Log Analytics](https://console.cloud.google.com/logs/analytics?project=lukas-gcloud-playground) |
| **AI Agent & Request Waterfalls** (reached from chart exemplars) | Cloud Trace | [Open Trace Explorer](https://console.cloud.google.com/traces/explorer?project=lukas-gcloud-playground) |
| **Curated BI Views (`everlast_bi_dev`)** *(when `enable_bi_bigquery = true`)* | BigQuery Studio | [Open BigQuery Studio](https://console.cloud.google.com/bigquery?project=lukas-gcloud-playground) |
| **Combined Executive BI Dashboard** (joins Billing + AI + Web/API + Errors) | Looker Studio | [Connect BigQuery in Looker Studio](https://lookerstudio.google.com/datasources/create) |

> **Finding the two managed dashboards in Cloud Monitoring:** Open the [Dashboards list](https://console.cloud.google.com/monitoring/dashboards?project=lukas-gcloud-playground) and select **`everlast-dev-observability`** (all 4 sections combined) or **`everlast-dev-bi-log-analytics`** (SQL breakdowns of errors by severity and notebook usage actions). Both dashboards are provisioned via OpenTofu in [`infra/modules/observability/`](../infra/modules/observability/main.tf).

---

## The 4 KPI Sections

Every KPI is anchored in the OpenTelemetry Weaver registry ([`telemetry/registry/everlast.yaml`](../telemetry/registry/everlast.yaml)) or native Google Cloud platform telemetry so metrics, dashboards, SQL views, and local reports stay in sync.

| # | Section | Business Questions Answered | Native GCP Source | Curated BigQuery View |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Cloud Costs by Service or Product** | How much does Everlast LM cost per Google Cloud service (Cloud SQL, Cloud Run, Vertex AI, Storage, Logging)? What is the estimated AI spend per feature? | Cloud Billing Reports (resource labels `app=everlast-lm`, `environment`) + Cloud Run `billable_instance_time` | `everlast_bi_<env>.v_cloud_costs_daily` |
| **2** | **AI Usage** | How many Gemini input, output, cache-read, and reasoning tokens are used by model (`flash`, `flash-lite`, `embedding`) and feature (`chat`, `report`, `source_guide`, …)? How fast is GenAI inference (P50/P95)? Which notebook actions happen most? | Cloud Monitoring PromQL (`everlast.genai.token.usage`, `gen_ai.client.*`, `traces.span.metrics.duration`, `everlast.notebook.actions`) + Cloud Trace `_Trace` + Log Analytics `everlast.usage` | `everlast_bi_<env>.v_ai_usage_daily` & `everlast_bi_<env>.v_product_usage_daily` |
| **3** | **API & Web Health, Response Time, Load & Total Requests** | How many total requests hit `everlast-web`, `everlast-api`, and `everlast-worker`? What are P95 response times, 2xx/4xx/5xx ratios, active container instances, CPU load, and outbound GCP call latencies? | Cloud Monitoring: Cloud Run platform metrics (`run.googleapis.com/*`, covering `web`, `api`, `worker`) + OTel `spanmetrics` (`traces.span.metrics.{calls,duration}` by `http.route` and `gcp.client.service`) | `everlast_bi_<env>.v_api_web_health_daily` |
| **4** | **Errors — Count & Severity** | How many `WARNING`, `ERROR`, and `CRITICAL` entries occurred per service (`api`, `worker`, `web`, `render`)? Which HTTP routes returned 5xx and which outbound Google Cloud calls failed? | Cloud Logging Log Analytics (`everlast-<env>-logs`), Cloud Error Reporting, and OTel `spanmetrics` (`status.code="STATUS_CODE_ERROR"`, `error.type`) | `everlast_bi_<env>.v_errors_daily` |

### Domain Interpretation Notes

- **Vertex AI cost attribution:** Infrastructure resources (Cloud Run, Cloud SQL, Cloud Storage, Secrets) are tagged with `app = "everlast-lm"` and `environment` in [`infra/stacks/v1_foundation/main.tf`](../infra/stacks/v1_foundation/main.tf). Project-level Vertex AI / Gemini token charges do not carry resource labels automatically, so `v_cloud_costs_daily` includes project-level AI services and `v_ai_usage_daily` / the local report attribute estimated Gemini spend by `gen_ai.request.model` and `everlast.feature`.
- **Web vs. API instrumentation:** Per [`ADR-001`](../docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md), `everlast-api` and `everlast-worker` run an OpenTelemetry Collector sidecar (providing route-level `spanmetrics` and trace exemplars), `everlast-render` emits trace-correlated structured JSON logs, and `everlast-web` (Next.js) is covered by native Cloud Run platform metrics and Cloud Run request logs.
- **Privacy & content-free guarantee (`NFR-SEC-01`, `D28`):** BI signals carry counts, durations, status codes, severities, model names, feature enums, and opaque internal UUIDs only — never user prompts, document text, model answers, notebook titles, file names, or email addresses.

---

## End-to-End Data Flow

```mermaid
flowchart TB
    subgraph Repo["Product Control Domain (This Repository)"]
        SRS["Business Requirements<br/>(spec/ SRS & FR Cards)"]
        Weaver["OpenTelemetry Weaver Registry<br/>(telemetry/registry/*.yaml)"]
        GenDash["Generated Dashboards<br/>(infra/modules/observability/dashboards/*.json)"]
        GenBI["Generated BI Contract, SQL & Queries<br/>(business-intelligence/contracts & sql)"]
        SRS --> Weaver
        Weaver -- "pnpm telemetry:generate" --> GenDash
        Weaver -- "pnpm telemetry:generate" --> GenBI
    end

    subgraph Runtime["Google Cloud Runtime (europe-west4)"]
        Apps["Cloud Run Services & Jobs<br/>(web, api, worker, render)"]
        Sidecar["OTel Collector Sidecar<br/>(api & worker + spanmetrics)"]
        Apps -- "OTLP spans & token counters" --> Sidecar
    end

    subgraph GCPStorage["Google Cloud Native Storage"]
        CMon["Cloud Monitoring<br/>(OTel Metrics + Cloud Run Platform Metrics)"]
        CTrace["Cloud Trace<br/>(_Trace bucket, europe-west4)"]
        CLog["Cloud Logging + Log Analytics<br/>(everlast-env-logs, europe-west4)"]
        CBill["Cloud Billing<br/>(Reports + BigQuery Export)"]
        Sidecar -- "Telemetry API" --> CMon
        Sidecar -- "Telemetry API" --> CTrace
        Apps -- "Structured JSON stdout/stderr" --> CLog
        Apps -. "Resource labels: app=everlast-lm" .-> CBill
    end

    subgraph DataProduct["Product-Owned BI Interface (europe-west4)"]
        BQ["BigQuery Dataset: everlast_bi_env<br/>(Zero-copy Linked Datasets + Curated Views)"]
        CLog -- "Linked Dataset" --> BQ
        CTrace -- "Linked Dataset" --> BQ
        CBill -- "Billing Export Table" --> BQ
    end

    subgraph Consumers["Dashboards, Local Analysis & External Data Lake"]
        MonDash["Cloud Monitoring Dashboards<br/>(everlast-env-observability & bi-log-analytics)"]
        Looker["Looker Studio<br/>(Executive BI over BigQuery)"]
        Lake["Company-Wide Data Lake<br/>(BigQuery Sharing / Analytics Hub or GCS Parquet)"]
        Local["Local Script (bi-report.mjs)<br/>(data.json + standalone report.html)"]
    end

    CMon --> MonDash
    CLog --> MonDash
    BQ --> Looker
    BQ -- "Zero-copy Data Product Subscription" --> Lake
    CMon --> Local
    CLog --> Local
    CBill --> Local
```

---

## External Data Lake Interface (for Data Engineers)

If a data engineer from another subsidiary or a central company data platform wants to ingest Everlast LM's KPIs into a company-wide data lake, **do not scrape raw application logs, Cloud Monitoring APIs, or internal PostgreSQL tables**. Connect exclusively to Everlast LM's versioned **Data Product interface**:

1. **Contract Specification (Weaver-generated):** [`contracts/data-product.yaml`](contracts/data-product.yaml)
2. **Canonical SQL View Definitions (Weaver-generated):** [`sql/everlast_bi_views.sql`](sql/everlast_bi_views.sql)
3. **Provisioning Module (OpenTofu, opt-in):** [`infra/modules/observability/bi.tf`](../infra/modules/observability/bi.tf) (`enable_bi_bigquery = true`)

### Published Stable Views (`<project_id>.everlast_bi_<env>`)

All views live in **`europe-west4`** (`D3`), have **\$0 idle compute cost** (`D4` / `CC-08`), and expose only **content-free** telemetry (`NFR-SEC-01`).

| View | BI Section | Grain (Primary Dimensions) | Key Measures | Upstream Source |
| :--- | :--- | :--- | :--- | :--- |
| `v_cloud_costs_daily` | 1. Cloud Costs | `usage_date`, `service_description`, `sku_description`, `product_label`, `environment_label`, `currency` | `gross_cost`, `net_cost` | Cloud Billing BigQuery Export |
| `v_ai_usage_daily` | 2. AI Usage | `usage_date`, `service_name`, `gen_ai_provider_name`, `gen_ai_request_model`, `gen_ai_operation_name`, `everlast_feature` | `total_calls`, `failed_calls`, `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `reasoning_output_tokens`, `p50_latency_ms`, `p95_latency_ms` | Linked `_Trace` dataset (`_AllSpans`) |
| `v_product_usage_daily` | 2. AI & Product Usage | `usage_date`, `everlast_action`, `everlast_outcome`, `everlast_studio_artifact_type`, `everlast_source_media_type` | `action_count`, `active_notebooks`, `active_users` | Linked `everlast_<env>_logs_linked` (`_AllLogs`) |
| `v_api_web_health_daily` | 3. API & Web Health | `usage_date`, `service_name`, `http_method`, `status_class` | `total_requests`, `server_error_requests`, `p50_latency_ms`, `p95_latency_ms` | Linked `everlast_<env>_logs_linked` (`_AllLogs`) |
| `v_errors_daily` | 4. Errors | `usage_date`, `service_name`, `severity` | `entry_count`, `affected_traces` | Linked `everlast_<env>_logs_linked` (`_AllLogs`) |

### Recommended Integration Patterns

- **Google Cloud Data Lake (most native — zero copy):**
  1. Product team enables `enable_bi_bigquery = true` in OpenTofu (optionally passing `bi_billing_export_table` and `bi_trace_linked_dataset_id`).
  2. Product team publishes `<project_id>.everlast_bi_<env>` as a **BigQuery Sharing (Analytics Hub)** listing and registers metadata in **Dataplex Universal Catalog**.
  3. Central Data Lake team subscribes to the listing using least-privilege IAM (`roles/bigquery.dataViewer` on the curated dataset only — never direct access to raw `_AllLogs` / `_AllSpans` or Cloud SQL).
- **Non-GCP / Open Table Data Lake (Parquet / Iceberg):**
  - Run a daily BigQuery scheduled query using `EXPORT DATA OPTIONS(format='PARQUET', uri='gs://<lake-landing-bucket>/everlast-lm/<view>/dt=...')` against the five curated views (or expose them via BigLake Apache Iceberg tables in `europe-west4`).
- **Schema Evolution & Compatibility Contract:**
  - Every metric, span, event, and custom enumeration is governed by OpenTelemetry Weaver (`pnpm telemetry:check`).
  - Pull requests run `pnpm telemetry:diff <base-ref>`, which fails CI if any published signal is removed, renamed without deprecation, or changes its unit/instrument.

---

## Local BI Report Script (JSON + HTML)

For development, testing, and quick ad-hoc analysis, this repository includes a zero-dependency local report generator at [`scripts/bi-report.mjs`](scripts/bi-report.mjs). It executes the Weaver-generated queries from [`contracts/queries.json`](contracts/queries.json), saves the raw fetched dataset as JSON, and renders a self-contained HTML dashboard right next to it.

### Quick Start

```bash
# 1. Offline demo mode (no GCP credentials required — uses a synthetic fixture)
pnpm bi:report:demo

# 2. Live Google Cloud report (last 7 days from dev using gcloud ADC credentials)
pnpm bi:report --project lukas-gcloud-playground --env dev --days 7

# 3. Live report with Cloud Billing totals from a regional FOCUS export
pnpm bi:report \
  --project lukas-gcloud-playground \
  --env dev \
  --days 30 \
  --billing-table lukas-gcloud-playground.gcp_billing_immutable_XXXXXX_XXXXXX_XXXXXX_europe_west4.gcp_billing_export_focus_XXXXXX_XXXXXX_XXXXXX

# 4. Re-render HTML from a previously saved local data.json (no network calls)
pnpm bi:report --from-data business-intelligence/reports/latest/data.json
```

Copy the FOCUS table's full `project.dataset.table` ID from BigQuery Studio to replace the example. Standard and detailed billing exports also work. Use `dataset.table` as shorthand when the export is in the report project. You can set the same value in `EVERLAST_BI_BILLING_TABLE` for repeated runs.

The script reads the export's location from BigQuery and runs the query there. `--project` still selects the project whose usage the report covers, even when the export is stored in another project.

### Daily Web Traffic

The chart shows the last `--days` complete UTC calendar days for the environment's Cloud Run web service. Each bar includes all HTTP requests, with HTTP 4xx and 5xx responses stacked within the total. The dashed line marks the median daily total, including days with zero recorded requests. Expand **Exact daily counts** to inspect the figures behind the chart.

### Saved Report

The development snapshot from December 22, 2026 preserves aggregate metrics from the live report. Individual log entries and the billing export identifier were omitted.

- [HTML report](examples/2026-12-22-dev/report.html)
- [Data JSON](examples/2026-12-22-dev/data.json)

### Authentication for Live Mode

The script resolves a bearer token in this order (never printing or storing credentials):
1. `GOOGLE_OAUTH_ACCESS_TOKEN` environment variable (if already set),
2. `gcloud auth application-default print-access-token`,
3. `gcloud auth print-access-token`.

### Output Layout (Gitignored)

Each run creates a timestamped subfolder inside `business-intelligence/reports/` and refreshes `latest/`:

```text
business-intelligence/
└── reports/                                   # Gitignored — never committed!
    ├── 2026-12-22T05-00-00Z-dev-demo/
    │   ├── data.json                          # Raw structured KPI dataset
    │   └── report.html                        # Standalone HTML dashboard (inline CSS + SVG)
    └── latest/
        ├── data.json
        └── report.html
```

Open the report directly in your browser:

```bash
open business-intelligence/reports/latest/report.html
```

---

## Pricing Report for Chat

`pnpm bi:pricing` answers one question: is Chat ready to be priced (`FR-BI-01..03`, `D34`)? It rates six KPIs, creates one short page for a reader without a technical background, and stores every value in `data.json`. It only reads.

The general report above shows how the system runs. This one joins usage events with AI calls, because only that shows what a refused or failed attempt costs.

```bash
# Synthetic week with known results: no sign-in, no network
pnpm bi:pricing --synthetic
```

```bash
# Usage recorded on dev, here the period of the first report
pnpm bi:pricing --from 2026-12-18 --to 2026-12-23 --billing-table <id>
```

```bash
# Own usage since guests can use dev (30 December 2026): list your own accounts, one ID per line
pnpm bi:pricing --from <date> --to <date> --accounts <file> --billing-table <id>
```

```bash
# Invited guests only
pnpm bi:pricing --from <date> --to <date> --guests ~/.config/everlast-lm/guests.json --billing-table <id>
```

- **No real customers.** Reports on our own use of `dev` always carry the label "Simulated usage", because it comes from tests, not from customers. [`pnpm simulate:usage`](../specs/023-chat-monetization-report/contracts/cli.md#pnpm-simulateusage) can add more, but costs money on `dev`. The label cannot be changed.
- **Guests are never mixed with our own use.** A report with `--guests` carries the label "Guest usage" and leaves out all other accounts and the test invitations. See [below](#report-on-invited-guests).
- **Complete or nothing.** Google deletes this telemetry after 30 days. If anything is missing, the command names it and creates no report.
- **Hosting** is the database, servers and storage, plus everything labelled `app=everlast-lm` except AI. It needs the billing export. Without it, only the cost including hosting is "not available".
- Each report gets its own folder in `business-intelligence/reports/pricing/`, which is ignored by Git.

The report behind the [answer to the CEO](../specs/023-chat-monetization-report/story/16-report.md) is saved here, because its telemetry expires in January 2027. It covers 18 to 23 December 2026. All six accounts belong to one person, so it shows our own tests and not customers.

- [Data JSON](examples/2026-12-23-pricing-dev/data.json)
- [HTML report](examples/2026-12-23-pricing-dev/report.html)

All options and exit codes are in the [command contract](../specs/023-chat-monetization-report/contracts/cli.md).

### Report on invited guests

The guests are fictional. Automated tests on `dev` play them, and every report says so.

What we measure and the targets are in the [agreed measures](../specs/022-guest-invitation-access/story/03-measures.md).

1. **Save the guest list** while the database runs. The connection is described in the [deployment guide](../docs/deploy-v4.7-guest-access.md). Keep the file outside the repository, because it contains account IDs and your notes.

   ```bash
   node scripts/guest-admin.mjs list --json > ~/.config/everlast-lm/guests.json
   ```

2. **Run the report** with `--guests`, from the day of the first visit. The last day on which this works is 29 days after that day, in UTC.
3. **Read the cost of one guest.** Divide the total AI cost by the number of active accounts. If the total is above €1.50, run the report once per guest with a shortened list, because the target applies to each guest.
4. **Publish counts only**, never the report itself. It lists the activity of each account.

The command refuses other files, such as a plain list of account IDs. It leaves out every invitation with a note that starts with `smoke-test`, so use that note only for visits that must not count.

### Price List

Both reports use [`pricing/prices.json`](pricing/prices.json). A model without a price is never given the price of another one: `bi:report` shows "no price", and `bi:pricing` stops.

Update the euro prices from Google's price list, then check and commit the change:

```bash
pnpm bi:prices
```

To change another price, add an entry and keep the old one, because old usage keeps its old price:

| Field | Meaning |
| :--- | :--- |
| `model` or `service` | Exact model ID, or `document-recognition` |
| `currency` | `EUR` for `bi:pricing` on `dev`, `USD` for `bi:report` |
| `input`, `cachedInput`, `output` | Price per 1,000,000 tokens as text, for example `"0.825"` |
| `per1000Pages` | Only for document recognition |
| `validFrom` | First UTC day of the price |
| `source` | Where the price was read, and when |

---

## Regenerating BI Contracts & Dashboards

Whenever you add or update a signal in [`telemetry/registry/everlast.yaml`](../telemetry/registry/everlast.yaml), regenerate all code, catalog, dashboard, and BI artifacts in one step:

```bash
pnpm telemetry:check
pnpm telemetry:generate
```

This updates:
- [`contracts/data-product.yaml`](contracts/data-product.yaml)
- [`contracts/queries.json`](contracts/queries.json)
- [`sql/everlast_bi_views.sql`](sql/everlast_bi_views.sql)
- [`infra/modules/observability/dashboards/telemetry_api.json`](../infra/modules/observability/dashboards/telemetry_api.json)
- [`infra/modules/observability/dashboards/managed_prometheus.json`](../infra/modules/observability/dashboards/managed_prometheus.json)

---

## Related Documentation

- [ADR-001: Observability Architecture (OTel Sidecar & Weaver)](../docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md)
- [ADR-002: Business Intelligence Data Product & Reporting Layer](../docs/adr/ADR-002-business-intelligence-data-product.md)
- [Telemetry Catalog (Weaver-generated)](../docs/TELEMETRY_CATALOG.md)
- [Telemetry Registry Source](../telemetry/registry/everlast.yaml)
- [Observability & BI Infrastructure Module](../infra/modules/observability/bi.tf)
- [Solution Architecture (`D3`, `D4`, `D24`, `D28`)](../docs/solution-architecture.md)
