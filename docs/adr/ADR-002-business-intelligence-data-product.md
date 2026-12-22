# ADR-002: Business Intelligence Data Product & Reporting Layer

* **Status:** Accepted (learning & portfolio exercise, 2026-12-22)
* **Date:** 2026-12-22
* **Extends:** [ADR-001: Idiomatic Observability Architecture](ADR-001-observability-architecture-nestjs-cloud-run.md) (`D28`)
* **Related Docs:** [`business-intelligence/README.md`](../../business-intelligence/README.md), [`docs/TELEMETRY_CATALOG.md`](../TELEMETRY_CATALOG.md)
* **Traceability:** `NFR-OBS-01..05`, `NFR-SEC-01`, `D3`, `D4`, `D24`, `D28`, `CC-08`

---

## 1. Context and Goal

ADR-001 established vendor-neutral OpenTelemetry instrumentation, an OTel Collector sidecar (`spanmetrics`), EU-pinned `_Trace` and `everlast-<env>-logs` (Log Analytics) buckets, and OpenTelemetry Weaver schema governance.

To demonstrate a complete product boundary—from **Business Requirements (SRS) as Input** to **Business Intelligence (BI) Data as Output**—we need structured reporting across four KPI sections:

1. **Cloud Costs** by Google Cloud service or product (`app=everlast-lm`)
2. **AI Usage** (Gemini tokens by model/feature/notebook, latency, and notebook actions)
3. **API & Web Health** (total requests, P95 response time, container load across `web`, `api`, `worker`, and outbound GCP calls)
4. **Errors** (count by severity `WARNING`/`ERROR`/`CRITICAL` and service, plus HTTP 5xx and GCP span errors)

Because Everlast LM is a single-developer learning project (`D4` / `D24`), the solution must add **\$0 fixed idle cost** (`CC-08`), preserve **EU data residency** (`D3` / `D28`), keep telemetry **content-free** (`NFR-SEC-01`), and not require an always-on external data lake.

---

## 2. Decision

We layer a **Weaver-governed Business Intelligence Data Product** and **three complementary consumption surfaces** directly on top of ADR-001's existing observability storage:

1. **Weaver-Generated BI Contracts & Queries (`telemetry/templates/registry/bi/`):**
   `pnpm telemetry:generate` compiles three BI artifacts from `telemetry/registry/*.yaml`:
   - `business-intelligence/contracts/data-product.yaml` (product-owned data contract for external data lake consumers)
   - `business-intelligence/contracts/queries.json` (PromQL + Cloud Run + Cloud Logging queries for both `telemetry_api` and `managed_prometheus` backends)
   - `business-intelligence/sql/everlast_bi_views.sql` (canonical BigQuery Standard SQL views for all 4 KPI sections)
2. **Unified & Log-Analytics Cloud Monitoring Dashboards (`infra/modules/observability/`):**
   - Expand `everlast-<env>-observability` (generated from `dashboard.json.j2`) into all 4 KPI sections by adding `sectionHeader` dividers, Cloud Run platform metrics (`request_count`, `request_latencies`, `container/instance_count`, `container/cpu/utilizations`, `container/billable_instance_time` covering `web`, `api`, and `worker`), `errorReportingPanel`, `logsPanel`, and a Cloud Billing attribution guide.
   - Add a companion Log Analytics SQL dashboard (`everlast-<env>-bi-log-analytics`) using `opsAnalyticsQuery` over the existing EU `everlast-<env>-logs` bucket to visualize error counts by severity and `everlast.usage` product actions.
3. **Opt-In BigQuery Data Product (`enable_bi_bigquery = false` by default):**
   - Reconciling ADR-001 Adoption Record #5 (*"Optional BigQuery sinks and Looker Studio reports are out of scope"* for v4.5), we keep `bigquery.googleapis.com` and BigQuery resources strictly opt-in (`enable_bi_bigquery = false` by default).
   - When enabled, OpenTofu creates a **zero-copy `google_logging_linked_dataset`** over `everlast-<env>-logs` and a curated EU dataset `everlast_bi_<env>` (`europe-west4`, enforced by `postcondition`) with five stable views (`v_cloud_costs_daily`, `v_ai_usage_daily`, `v_product_usage_daily`, `v_api_web_health_daily`, `v_errors_daily`).
   - External company data lakes subscribe via **BigQuery Sharing (Analytics Hub)** + **Dataplex** (zero copy) or scheduled Parquet/BigLake exports—never directly querying raw internal tables.
4. **Local Development & Testing Report Script (`business-intelligence/scripts/bi-report.mjs`):**
   - Fetches live KPIs via Cloud Monitoring PromQL HTTP API, Cloud Logging API, and optional BigQuery Billing export (or runs offline via `--demo`), writes raw `data.json` and a self-contained HTML report (`report.html`) side-by-side into the gitignored `business-intelligence/reports/` directory.

---

## 3. Consequences

### Positive
- **Single Source of Truth:** Telemetry instrumentation, catalog docs, Cloud Monitoring dashboards, BigQuery SQL views, external data contracts, and local reporting scripts all derive from `telemetry/registry/*.yaml`.
- **Zero Idle Cost & EU Residency:** Linked datasets and logical BigQuery views add \$0 idle cost and keep data in `europe-west4`.
- **Zero Breaking Changes:** `enable_bi_bigquery` defaults to `false`, preserving existing OpenTofu plans and API enablement gates until explicitly opted in.
- **Immediate Local Verification:** Anyone cloning the repository can run `pnpm bi:report:demo` to inspect the full 4-section HTML BI report offline.

### Trade-offs & Limitations
- **Cloud Monitoring lacks native Cloud Billing metrics:** Exact invoice totals live in Cloud Billing Reports, Looker Studio over BigQuery, or the local script (`--billing-table`). Cloud Monitoring shows Cloud Run billable instance time and estimated AI cost guidance instead.
- **Vertex AI label attribution:** Resource labels (`app=everlast-lm`) cover Cloud Run, Cloud SQL, GCS, and Secrets, while Vertex AI inference charges are project-level unless request labels are attached; per-feature and per-notebook AI attribution therefore uses OTel `everlast.genai.token.usage`.
