# Package 4.5.4 — Multimodal Ingestion & Analytics

- **Release:** v4.5
- **Goal:** Re-deliver packages 3.1–3.4 (office, web, audio and video ingestion with sync, the code-execution sandbox, Mindmaps and data tables, long-context scaling) on the new stack.
- **FRs:** No new FRs; applies `FR-PL-01..03`. Re-delivered: `FR-SI-01` (subset B), `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`.
- **Gate criteria (SRS §5.4):** Gate v3.0 on the local suites. See [Gate](#gate).
- **Out of scope:** See [Out of scope](#out-of-scope).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including [rebuild parity](../README.md#rebuild-parity-v45) and the [integration branch](../README.md#integration-branch-v45).

## Rebuild scope

Behaviour, numeric limits, error cases and gate checks come from the source cards, as recalibrated by SRS §5.4/§5.5 (`DEV-05`, `DEV-07`, `DEV-09`); they are not repeated here.

| FR | Source card (normative behaviour) | Notes |
| :- | :- | :- |
| `FR-SI-01 (subset B)` | [Package 3.1 — `FR-SI-01`](../v3/package_3_1_multimodal_ingestion_sync.md#fr-si-01-subset-b--office-web-video--audio-ingestion) | Office, web, audio, video; Gate v3.0 #1 |
| `FR-SI-05` | [Package 3.1 — `FR-SI-05`](../v3/package_3_1_multimodal_ingestion_sync.md#fr-si-05--source-crud-rename-delete--re-synchronization) |  |
| `FR-GC-08` | [Package 3.2 — `FR-GC-08`](../v3/package_3_2_code_execution_sandbox.md#fr-gc-08--secure-code-execution-sandbox-cloud-computer) | Gate v3.0 #2 |
| `FR-ST-08` | [Package 3.3 — `FR-ST-08`](../v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-08--automatic-mindmap-generation) | Gate v3.0 #3 |
| `FR-ST-09` | [Package 3.3 — `FR-ST-09`](../v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-09--mindmap-interactivity-chat-drilldown--export) |  |
| `FR-ST-18` | [Package 3.3 — `FR-ST-18`](../v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-18--studio-structured-data-tables--csvxlsx-export) | Gate v3.0 #3 (CSV/XLSX) |
| `NFR-PERF-01` | [Package 3.4 — `NFR-PERF-01`](../v3/package_3_4_long_context_latency_scaling.md#nfr-perf-01--106-token-context-window--hybrid-rag-latency-scaling) | Verified by the local 100,000-token scale eval (`D27`, `DEV-09`); live TTFT in Gate v4.5 |

## Package duties

- Apply [`FR-PL-01`](package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service), [`FR-PL-02`](package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend) and [`FR-PL-03`](package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate) to every endpoint, view, table and contract of this slice, and extend the `FR-PL-03` proof set to at least one type of this slice.
- Port the matching behaviour tests from the `v4.0-legacy` tag before writing code (`CC-02`); a ported test may change only in paths, field names, status codes and error codes (`DEV-08`).
- Follow the [rebuild parity rule](../README.md#rebuild-parity-v45): every intentional behaviour change needs its own `DEV-xx` entry first.
- Rebuild Google Drive delegated OAuth (`D11`) with the first-party start-ticket redirect: `POST …/authorize` returns a one-time start URL on the API origin; the browser navigates there; the API sets the nonce cookie and redirects to Google; the callback redirects back to the frontend origin.
- Re-test on this slice's real chart and multimodal media endpoints the `FR-PL-01` media and chart rule that 4.5.1 tested only through test-only routes (clarified 2026-12-10): `Cache-Control: private, no-store`, a `Cross-Origin-Resource-Policy` for the frontend origin, and authorisation on every request.
- Run the local scale eval for `NFR-PERF-01`: 105,000-token needle fixture across 40 active sources and the Studio boundary at 99,999 / 100,000 / 100,001 tokens, with deterministic model doubles.

## Gate

Gate v3.0 items 1–3 on the local suites; for `NFR-PERF-01` the local scale eval replaces the retired private benchmark (`D27`). Packages 4.5.2–4.5.4 pass on the *local* automated suites of the re-run gate with unchanged thresholds: deterministic evals (`NFR-EVAL-02/04` strict), PostgreSQL integration, unit tests and Playwright journeys with deterministic model doubles. Judged quality (`NFR-EVAL-01/03`) and live latency limits are measured only in the live run of Gate v4.5 (package 4.5.5).

## Implementation notes (2026-12-13)

- Mindmap and data table jobs keep the v3 cancel action; reports have none.
- The API's inline Studio runner is wired to the long-context runtime (`NFR-PERF-01`); the local scale eval verifies the 99,999 / 100,000 / 100,001 boundary.
- Delegated Drive needs deployment configuration that package 4.5.5 provides (see its package duties).

## Out of scope

- Everything first delivered in v4.0 (package 4.5.5).
- Rebuilding the private `NFR-PERF-01` benchmark tooling (retired by `D27`).
- Judged quality runs and live latency (Gate v4.5 live run, package 4.5.5).
