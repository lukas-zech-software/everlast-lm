# Package 4.5.3 — Knowledge Curation & Text Studio

- **Release:** v4.5
- **Goal:** Re-deliver packages 2.1–2.4 (workspace comfort, Source Guides and chat control, notes, text reports) on the new stack and move the Studio engine into its own shared package.
- **FRs:** No new FRs; applies `FR-PL-01..03`. Re-delivered: `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01..04`, `FR-ST-10`, `FR-ST-11`.
- **Gate criteria (SRS §5.4):** Gate v2.0 on the local suites. See [Gate](#gate).
- **Out of scope:** See [Out of scope](#out-of-scope).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including [rebuild parity](../README.md#rebuild-parity-v45) and the [integration branch](../README.md#integration-branch-v45).

## Rebuild scope

Behaviour, numeric limits, error cases and gate checks come from the source cards, as recalibrated by SRS §5.4/§5.5 (`DEV-05`, `DEV-07`, `DEV-09`); they are not repeated here.

| FR | Source card (normative behaviour) | Notes |
| :- | :- | :- |
| `FR-WM-02` | [Package 2.1 — `FR-WM-02`](../v2/package_2_1_workspace_ui_comfort.md#fr-wm-02--metadata--visual-organization) |  |
| `FR-WM-03` | [Package 2.1 — `FR-WM-03`](../v2/package_2_1_workspace_ui_comfort.md#fr-wm-03--home-overview-sorting--pinning) |  |
| `FR-UI-02` | [Package 2.1 — `FR-UI-02`](../v2/package_2_1_workspace_ui_comfort.md#fr-ui-02--theme--language-configuration) |  |
| `FR-SI-02` | [Package 2.2 — `FR-SI-02`](../v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-si-02--automatic-source-guide-quellenüberblick) | Gate v2.0 #1 |
| `FR-GC-04` | [Package 2.2 — `FR-GC-04`](../v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-04--notebook-overview--starter-prompts) |  |
| `FR-GC-05` | [Package 2.2 — `FR-GC-05`](../v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-05--dynamic-follow-up-suggestions) |  |
| `FR-GC-07` | [Package 2.2 — `FR-GC-07`](../v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-07--configurable-personas-goals--response-styles) |  |
| `FR-GC-09` | [Package 2.2 — `FR-GC-09`](../v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-09--response-actions--quality-feedback) |  |
| `FR-NM-01` | [Package 2.3 — `FR-NM-01`](../v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-01--manual-note-creation--editing) |  |
| `FR-NM-02` | [Package 2.3 — `FR-NM-02`](../v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-02--save-chat-response-as-note) | Gate v2.0 #2 |
| `FR-NM-03` | [Package 2.3 — `FR-NM-03`](../v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-03--convert-notes-to-source-1-click-roundtrip) | Gate v2.0 #2 |
| `FR-NM-04` | [Package 2.3 — `FR-NM-04`](../v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-04--contextual-ai-operations-on-selected-notes) |  |
| `FR-ST-10` | [Package 2.4 — `FR-ST-10`](../v2/package_2_4_studio_text_synthesis_reports.md#fr-st-10--standard-report-templates-briefing-doc-study-guide-faq-timeline) | Gate v2.0 #3 |
| `FR-ST-11` | [Package 2.4 — `FR-ST-11`](../v2/package_2_4_studio_text_synthesis_reports.md#fr-st-11--dynamic--custom-prompted-reports) |  |

## Package duties

- Apply [`FR-PL-01`](package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service), [`FR-PL-02`](package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend) and [`FR-PL-03`](package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate) to every endpoint, view, table and contract of this slice, and extend the `FR-PL-03` proof set to at least one type of this slice.
- Port the matching behaviour tests from the `v4.0-legacy` tag before writing code (`CC-02`); a ported test may change only in paths, field names, status codes and error codes (`DEV-08`).
- Follow the [rebuild parity rule](../README.md#rebuild-parity-v45): every intentional behaviour change needs its own `DEV-xx` entry first.
- Extract the Studio registry, runner, dispatcher and generator plugins from `apps/worker` into a new `packages/studio`, used by `apps/api` and `apps/worker`; `C-03` (plugin registry and `Queued → Running → Completed | Failed | Cancelled`) stays unchanged. All existing generator plugins move in this package, including the v3/v4 ones, with their worker tests; only the report generators get API endpoints and UI here (clarified 2026-12-11, specs/018).
- Keep `D12` bounded map-reduce over original chunks for Studio generation.

## Implementation notes

*(2026-12-12, `specs/018-curation-text-studio`)* Implemented with the error codes, endpoint shapes, migrations `0015`/`0016`, Ready-watcher interval and type proofs P8–P9 recorded in the [spec's implementation refinements](../../../specs/018-curation-text-studio/spec.md#implementation-refinements-2026-12-12-speckit-implement-no-scope-change). The `D16` app-scoped store selection is removed (explicit executors; in-memory doubles are test-only); one API instance and in-process background work stay in force.

## Gate

Gate v2.0 items 1–3 on the local suites. Packages 4.5.2–4.5.4 pass on the *local* automated suites of the re-run gate with unchanged thresholds: deterministic evals (`NFR-EVAL-02/04` strict), PostgreSQL integration, unit tests and Playwright journeys with deterministic model doubles. Judged quality (`NFR-EVAL-01/03`) and live latency limits are measured only in the live run of Gate v4.5 (package 4.5.5).

## Out of scope

- Everything first delivered in v3.0–v4.0 (packages 4.5.4–4.5.5).
- Judged quality runs and live latency (Gate v4.5 live run, package 4.5.5).
