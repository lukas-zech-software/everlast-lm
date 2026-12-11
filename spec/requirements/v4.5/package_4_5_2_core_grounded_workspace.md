# Package 4.5.2 — Core Grounded Workspace

- **Release:** v4.5
- **Goal:** Re-deliver packages 1.2–1.4 (text and PDF ingestion, source scoping and inspector, grounded chat with citations, the full three-pane UI and the evaluation suites) on the new NestJS backend and Next.js frontend.
- **FRs:** No new FRs; applies `FR-PL-01..03`. Re-delivered: `FR-SI-01` (subset A), `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01` (full panels), `NFR-SEC-01`, `NFR-EVAL-01..04`.
- **Gate criteria (SRS §5.4):** Gate v1.0 on the local suites. See [Gate](#gate).
- **Out of scope:** See [Out of scope](#out-of-scope).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including [rebuild parity](../README.md#rebuild-parity-v45) and the [integration branch](../README.md#integration-branch-v45).

## Rebuild scope

Behaviour, numeric limits, error cases and gate checks come from the source cards, as recalibrated by SRS §5.4/§5.5 (`DEV-05`, `DEV-07`, `DEV-09`); they are not repeated here.

| FR | Source card (normative behaviour) | Notes |
| :- | :- | :- |
| `FR-SI-01 (subset A)` | [Package 1.2 — `FR-SI-01`](../v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-01-subset-a--text-markdown-pdf--copied-text-ingestion) | Text, Markdown, PDF, copied text; Gate v1.0 #1 |
| `FR-SI-03` | [Package 1.2 — `FR-SI-03`](../v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-03--granular-source-selection--scoping) |  |
| `FR-SI-04` | [Package 1.2 — `FR-SI-04`](../v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-04--integrated-source-inspector-source-viewer) |  |
| `FR-GC-01` | [Package 1.3 — `FR-GC-01`](../v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-01--strict-grounding-policy) |  |
| `FR-GC-02` | [Package 1.3 — `FR-GC-02`](../v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-02--precise-inline-citations) | `C-01` locators unchanged |
| `FR-GC-03` | [Package 1.3 — `FR-GC-03`](../v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-03--interactive-citation-verification-hover--click) | Gate v1.0 #3 |
| `FR-GC-06` | [Package 1.3 — `FR-GC-06`](../v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-06--persistent-conversation-history) |  |
| `FR-UI-01` | [Package 1.4 — `FR-UI-01`](../v1/package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout) | Panels filled; the shell came with 4.5.1 |
| `NFR-SEC-01` | [Package 1.4 — `NFR-SEC-01`](../v1/package_1_4_ui_skeleton_quality_gates.md#nfr-eval-0104--nfr-sec-01--automated-evaluation--security-gate-suite) |  |
| `NFR-EVAL-01..04` | [Package 1.4 — `NFR-EVAL-01..04`](../v1/package_1_4_ui_skeleton_quality_gates.md#nfr-eval-0104--nfr-sec-01--automated-evaluation--security-gate-suite) | Gate v1.0 #2 |
| `FR-WM-07` (upload path) | [Package 1.1 — `FR-WM-07`](../v1/package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10) | Moved from 4.5.1 (clarified 2026-12-10, `specs/016-platform-foundation`): atomic slot reservation and release, the 200 MB / 500,000-word rejection, dismissing a Failed row without changing occupancy (legacy `API-14`), the "n / N_max" counter with "Add source" disabled at the limit (legacy `WM-E05`). The limits and the quota read came with 4.5.1 |
| `FR-WM-04` (chat scenarios) | [Package 1.1 — `FR-WM-04`](../v1/package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context) | Moved from 4.5.1 (clarified 2026-12-10): the "OMEGA-991" cross-notebook question and the tampered source ID in a chat request. Notebook-level isolation came with 4.5.1 |

## Package duties

- Apply [`FR-PL-01`](package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service), [`FR-PL-02`](package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend) and [`FR-PL-03`](package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate) to every endpoint, view, table and contract of this slice, and extend the `FR-PL-03` proof set to at least one type of this slice.
- Port the matching behaviour tests from the `v4.0-legacy` tag before writing code (`CC-02`); a ported test may change only in paths, field names, status codes and error codes (`DEV-08`).
- Follow the [rebuild parity rule](../README.md#rebuild-parity-v45): every intentional behaviour change needs its own `DEV-xx` entry first.
- Restore the deterministic evals (`NFR-EVAL-02/04`) and the Playwright journeys on the new backend, driven through its `./testing` entry.
- Keep `C-02` as the only source-read path with explicit non-empty Ready `active_source_ids` and submission-time snapshots, and `D13` citation validation before publication.
- Re-test on this slice's real endpoints the `FR-PL-01` rules that 4.5.1 tested only through test-only routes (clarified 2026-12-10): a foreign notebook gets `403` before validation and before any upload bytes are stored; an error after a chat stream has started ends with the chat card's error event. (Clarified 2026-12-10, `specs/017-core-grounded-workspace`: Subset A renders text/PDF via JSON chunk inspection and introduces no binary media or chart endpoints; the embeddable media/chart header rule is re-tested on real endpoints in 4.5.4.)
- Clarified 2026-12-10 (`specs/017-core-grounded-workspace`): `Failed`-row dismissal (`DELETE .../sources/:sourceId/error`, legacy `API-14`) and read-side deleted-source citation/history hygiene (`"Source deleted"`, no snippet, disabled click-through, dependent answers hidden) are delivered here; user-triggered `Ready` source deletion (`FR-SI-05`) arrives in 4.5.4. In local dev/test mode, signed upload capabilities target `PUT /dev-storage/upload/:token` on the backend origin under strict CORS.

## Gate

Gate v1.0 items 1–3 on the local suites. Packages 4.5.2–4.5.4 pass on the *local* automated suites of the re-run gate with unchanged thresholds: deterministic evals (`NFR-EVAL-02/04` strict), PostgreSQL integration, unit tests and Playwright journeys with deterministic model doubles. Judged quality (`NFR-EVAL-01/03`) and live latency limits are measured only in the live run of Gate v4.5 (package 4.5.5).

## Out of scope

- Everything first delivered in v2.0–v4.0 (packages 4.5.3–4.5.5).
- Judged quality runs and live latency (Gate v4.5 live run, package 4.5.5).
