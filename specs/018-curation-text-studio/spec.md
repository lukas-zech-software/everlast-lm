# Feature Specification: Knowledge Curation & Text Studio (Package 4.5.3)

**Feature Branch**: `018-curation-text-studio`
**Created**: 2026-12-11
**Status**: Draft
**Package Source**: `spec/requirements/v4.5/package_4_5_3_curation_text_studio.md`
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03` (applied); re-delivered: `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01`, `FR-NM-02`, `FR-NM-03`, `FR-NM-04`, `FR-ST-10`, `FR-ST-11`; cross-cutting: `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-EVAL-02`, `NFR-EVAL-04`, `C-01`, `C-02`, `C-03` (frozen, unchanged)
**Release & Gate**: `v4.5` (`Gate v4.5`): package gate = Gate v2.0 items 1–3 on the local suites (deterministic evals `NFR-EVAL-02/04` strict, PostgreSQL integration, unit tests, Playwright journeys with deterministic model doubles); judged quality (`NFR-EVAL-01/03`) and live latency are measured only in the live run of Gate v4.5 (package 4.5.5)
**Input**: User description: "Package 4.5.3 (release v4.5): spec/requirements/v4.5/package_4_5_3_curation_text_studio.md — work in worktree .worktrees/018-curation-text-studio (branch 018-curation-text-studio, feature dir specs/018-curation-text-studio)"

## Source Traceability & Package Scope *(mandatory)*

Authority, highest first: [constitution](../../.specify/memory/constitution.md) (3.0.0), [SRS](../../spec/System_Requirements_Specification_Gemeni_Notebook.md) (§3.1 `FR-WM-02/03`, §3.2 `FR-SI-02`, §3.3 `FR-GC-04/05/07/09`, §3.4 `FR-NM-01..04`, §3.5.4 `FR-ST-10/11`, §3.6 `FR-UI-02`/`FR-PL-*`, §5.3 Version 4.5, §5.4 `Gate v2.0`/`Gate v4.5`, §5.5 `DEV-04`, `DEV-07`, `DEV-08`), the [package 4.5.3 card](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md) with the [binding cross-package rules](../../spec/requirements/README.md#binding-cross-package-rules), [rebuild parity](../../spec/requirements/README.md#rebuild-parity-v45) and the [integration branch](../../spec/requirements/README.md#integration-branch-v45) rule, then [architecture decisions](../../docs/solution-architecture.md#decisions) (`D3`, `D12`, `D13`, `D16`, `D23`, `D24`, `D26`) and the [on-demand Guide admission design](../../docs/solution-architecture.md#on-demand-guide-admission-design-2026-11-07-fr-si-02-fr-st-11-nfr-sec-02).

Normative behaviour, numeric limits, error cases and gate checks come from the source cards of Packages 2.1–2.4, as recalibrated by SRS §5.4/§5.5 (`DEV-07`, `DEV-08`); they are transcribed below and not re-tightened.

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-WM-02` | Metadata & Visual Organization | [`package_2_1_workspace_ui_comfort.md#fr-wm-02--metadata--visual-organization`](../../spec/requirements/v2/package_2_1_workspace_ui_comfort.md#fr-wm-02--metadata--visual-organization) | `D3`, `D23` (Flash-Lite topic emoji), `DEV-08` |
| `FR-WM-03` | Home Overview, Sorting & Pinning | [`package_2_1_workspace_ui_comfort.md#fr-wm-03--home-overview-sorting--pinning`](../../spec/requirements/v2/package_2_1_workspace_ui_comfort.md#fr-wm-03--home-overview-sorting--pinning) | `DEV-08` |
| `FR-UI-02` | Theme & Language Configuration | [`package_2_1_workspace_ui_comfort.md#fr-ui-02--theme--language-configuration`](../../spec/requirements/v2/package_2_1_workspace_ui_comfort.md#fr-ui-02--theme--language-configuration) | `FR-PL-02` (theme before first paint under nonce CSP) |
| `FR-SI-02` | Automatic Source Guide (Quellenüberblick) | [`package_2_2_proactive_context_intelligence_chat_control.md#fr-si-02--automatic-source-guide-quellenüberblick`](../../spec/requirements/v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-si-02--automatic-source-guide-quellenüberblick) | `C-02` singleton scope, `D16`, `D23`, `D24`/`DEV-07`, Guide admission design; `Gate v2.0 #1` |
| `FR-GC-04` | Notebook Overview & Starter Prompts | [`package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-04--notebook-overview--starter-prompts`](../../spec/requirements/v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-04--notebook-overview--starter-prompts) | `C-02`, `D23` |
| `FR-GC-05` | Dynamic Follow-up Suggestions | [`package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-05--dynamic-follow-up-suggestions`](../../spec/requirements/v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-05--dynamic-follow-up-suggestions) | `C-02`, `D23` |
| `FR-GC-07` | Configurable Personas, Goals & Response Styles | [`package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-07--configurable-personas-goals--response-styles`](../../spec/requirements/v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-07--configurable-personas-goals--response-styles) | `D24`/`DEV-07` (length ratios), `NFR-SEC-02` trusted length routing |
| `FR-GC-09` | Response Actions & Quality Feedback | [`package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-09--response-actions--quality-feedback`](../../spec/requirements/v2/package_2_2_proactive_context_intelligence_chat_control.md#fr-gc-09--response-actions--quality-feedback) | Shared save-note contract with `FR-NM-02` |
| `FR-NM-01` | Manual Note Creation & Editing | [`package_2_3_notes_pinboard_lifecycle.md#fr-nm-01--manual-note-creation--editing`](../../spec/requirements/v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-01--manual-note-creation--editing) | `D16` (PostgreSQL) |
| `FR-NM-02` | Save Chat Response as Note | [`package_2_3_notes_pinboard_lifecycle.md#fr-nm-02--save-chat-response-as-note`](../../spec/requirements/v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-02--save-chat-response-as-note) | Shared save-note contract; `Gate v2.0 #2` |
| `FR-NM-03` | Convert Note(s) to Source (1-Click Roundtrip) | [`package_2_3_notes_pinboard_lifecycle.md#fr-nm-03--convert-notes-to-source-1-click-roundtrip`](../../spec/requirements/v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-03--convert-notes-to-source-1-click-roundtrip) | `C-01`, `D16` note-sources (`note_markdown`), `FR-WM-07`; `Gate v2.0 #2` |
| `FR-NM-04` | Contextual AI Operations on Selected Notes | [`package_2_3_notes_pinboard_lifecycle.md#fr-nm-04--contextual-ai-operations-on-selected-notes`](../../spec/requirements/v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-04--contextual-ai-operations-on-selected-notes) | `C-02`, `D13`, `D24`/`DEV-07` (no separate TTFT target, clarified 2026-12-11) |
| `FR-ST-10` | Standard Report Templates (Briefing Doc, Study Guide, FAQ, Timeline) | [`package_2_4_studio_text_synthesis_reports.md#fr-st-10--standard-report-templates-briefing-doc-study-guide-faq-timeline`](../../spec/requirements/v2/package_2_4_studio_text_synthesis_reports.md#fr-st-10--standard-report-templates-briefing-doc-study-guide-faq-timeline) | `C-03`, `D12`, `D13`, `D16`, `D23`, `D24`/`DEV-07`; `Gate v2.0 #3` |
| `FR-ST-11` | Dynamic & Custom Prompted Reports | [`package_2_4_studio_text_synthesis_reports.md#fr-st-11--dynamic--custom-prompted-reports`](../../spec/requirements/v2/package_2_4_studio_text_synthesis_reports.md#fr-st-11--dynamic--custom-prompted-reports) | `C-03`, Guide admission design |
| `FR-PL-01`, `FR-PL-02`, `FR-PL-03` | NestJS Backend, Next.js Frontend, End-to-End Type Safety (applied to this slice) | [`package_4_5_1_platform_foundation.md`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) | `D26`, `DEV-08` |

- **Within-Release Prerequisites (`spec/requirements/README.md`, [package prerequisites](../../spec/requirements/README.md#package-prerequisites))**: Third package of the strictly sequential v4.5 chain `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5`. Depends on Package 4.5.1 (`specs/016-platform-foundation`, merged at `96909fa`) and Package 4.5.2 (`specs/017-core-grounded-workspace`, merged into `release/v4.5` at `db91095`), which supply notebooks, quotas, ingestion, `C-01` chunks, `C-02` scoped reads, the Source Inspector and grounded chat. Within the package, the v2 ordering holds: language preferences (`FR-UI-02`) precede the language-sensitive generators; `FR-GC-09` and `FR-NM-02` share one save-note contract; `FR-ST-10` defines the `C-03` report plugin; the Source Guide runs asynchronously and overview generation reads chunks without waiting for it. `C-01`, `C-02` and `C-03` remain frozen in `packages/contracts`.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only (`v1.0`–`v5.0`). `Editor`, `Viewer Full`, and `Viewer Chat-Only` permissions named in the source cards take effect only in `v6.0` and are not built here.
- **Data Residency (`D3`, `D23`)**: `europe-west4` default. Source Guides, notebook overviews, follow-up suggestions, report suggestions and topic emoji use the enterprise Flash-Lite profile; Studio reports and grounded/Note Assistant turns use the enterprise Flash profile; both in the `D23` EU multi-region endpoint with keyless ADC. Region-map exception: None (`D23` recorded).
- **Upstream Flow-Back Status (`CC-01`)**: Clarifications from Session 2026-12-11 flowed back into the [Package 2.3 card](../../spec/requirements/v2/package_2_3_notes_pinboard_lifecycle.md#fr-nm-04--contextual-ai-operations-on-selected-notes) (`FR-NM-04` measurable criteria), SRS §5.5 `DEV-07` (scope and deviation columns) and the [package 4.5.3 card](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md#package-duties) (Studio extraction scope). Implementation refinements (2026-12-12) flowed into `D16` and the [package card](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md#implementation-notes); the SRS needed no change.

## Clarifications

### Session 2026-12-11

- Q: How fast must the first part of a note-action answer (Summarize, Outline, Related ideas, Critique) appear after the notes have become a source? (`FR-NM-04`) → A: No separate target. The card's `≤ 2.5 s` validated-answer TTFT is dropped (`D24`/`DEV-07`); only the general chat TTFT is checked. Snapshot conversion keeps the `FR-NM-03` `≤ 2.0 s` criterion and its own progress phase.
- Q: When the Studio engine moves into the shared `packages/studio`, should the v3/v4 generators move too, or only what text reports need? (`C-03`, package duty) → A: Move the whole engine and all existing generator plugins (reports, mindmaps, tables, flashcards, quizzes, infographics, slides, learning overview) in 4.5.3, together with their existing worker tests; `apps/worker` keeps no copy. Only the report generators get API endpoints and UI in this package; the others get theirs in 4.5.4/4.5.5.

### Implementation refinements (2026-12-12, `/speckit-implement`; no scope change)

- **Error codes (`DEV-08`)**: `CURATION_ERROR_STATUS` maps nine package codes: `NoteNotFound`/`MessageNotFound`/`ArtifactNotFound` `404`, `NoteReadOnly`/`RevisionConflict`/`RetryNotAllowed`/`NotSavedResponse`/`ArtifactNotCompleted` `409`, `EmptyNoteContent`/`InvalidEmoji`/`InvalidPreference` `422` ([contracts/http-api.md](contracts/http-api.md)).
- **Endpoint shapes**: every notebook response carries `icon_emoji`, `icon_source`, `ready_source_count`, `is_pinned`, `last_opened_at`; follow-up chips use `text`; report suggestions answer `SuggestionsLoading`/`SuggestionsReady`/`SuggestionsUnavailable` and never start an on-demand guide; the Note Assistant SSE route stays outside `ENDPOINTS` like chat turns. All 6 package routes that were pending in the type ratchet are typed (`PendingCurationRoute = never`).
- **Schema**: migration `0015_v45_curation` recreates the v2 tables for the package; `0016_studio_request_id` adds the Studio replay key (`request_id`).
- **Ready watcher**: polls publication events every `2,000 ms` by default (`CURATION_LIMITS.readyWatcherIntervalMs`, `250 ms` in the E2E server) and drives Source Guides and the topic emoji (first `Ready` source, one attempt per notebook, never over a custom icon).
- **Notebook modified time (`FR-WM-03`)**: notes and Studio artifacts advance `notebooks.updated_at` through `touchNotebookContentModified`; a `Ready` publication advances it right after its transaction commits (inside it, the notebook row lock inverted the quota reservation lock order and deadlocked concurrent uploads).
- **`D16` store selection removed (T084)**: repositories take explicit executors from the composition roots; `runWithV2Persistence`, the PoC bridge and the legacy in-memory stores are gone; in-memory repository doubles are TEST-ONLY exports of `@everlast-lm/db/testing`. One API instance and in-process background work (Source Guides, topic icons, Studio reports) stay in force.
- **Type proofs**: P8 (note column rename → `note-mappers.ts`) and P9 (Studio status variant → `artifact-status-badge.tsx`) join P0–P7; P2/P5 now mutate `NotebookCoreDtoSchema`, the base of the extended `NotebookDtoSchema`.
- **SRS**: no recorded decision changed (paths, status and error codes are free under `DEV-08`; no new hobby-tier value), so the SRS text is unchanged; `D16` in `docs/solution-architecture.md` and the [package card](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md#implementation-notes) carry the refinements.

## User Scenarios & Testing *(mandatory)*

Normative behaviour comes from Packages 2.1–2.4 under the [rebuild parity rule](../../spec/requirements/README.md#rebuild-parity-v45). Legacy tests from the `v4.0-legacy` tag are ported before writing code (`CC-02`), changing only paths, field names, status codes, error codes and the test harness (`DEV-08`). Package-level tests still present on `release/v4.5` (`packages/db`, `packages/contracts`, `packages/cloud`, `packages/notes`, `packages/evals`, `apps/worker`) are kept and rewired; they characterize the Studio extraction.

### User Story 1 - Save a Chat Answer, Convert It to a Source, and Cite It (Priority: P1)

**SRS IDs**: `FR-NM-02`, `FR-NM-03`, `FR-GC-09` (Save to note), `FR-WM-07`, `C-01`, `C-02`, `Gate v2.0 #2`
**Actors**: Owner

The owner clicks `"Save to note"` below a cited assistant answer. A read-only saved-response note with working citation badges appears in the Right Panel and survives clearing the chat. The owner converts that note (or several notes, or all notes) into one new `Ready` source that takes a normal source slot, is selected in the requesting browser, and is cited in the next chat turn.

**Why this priority**: The round trip is Gate v2.0 #2 and the core curation loop: findings flow back into the knowledge base as citable sources.

**Independent Test**: With a seeded source and deterministic model doubles, save an answer as a note, clear the chat, convert the note, select only the converted source, ask again, and assert a validated citation to the note-source; assert quota, idempotency and limit rejections at the API and PostgreSQL boundary.

**Ported legacy tests**: `apps/api/test/notes-saved-response.test.ts`, `apps/api/test/notes-convert.test.ts`, `apps/api/test/notes-quota.integration.test.ts`, `apps/api/test/notes-roundtrip.integration.test.ts`, `apps/web/test/notes-saved-response.test.ts`, `apps/web/test/saved-response-note.test.ts`, `apps/web/test/notes-roundtrip.spec.ts`, `packages/evals/test/notes-roundtrip.eval.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Saved chat response survives clearing chat history
  Given an assistant response citing [1] from "Spec.pdf"
  When the owner clicks "Save to note" on that response
  And then clicks "Clear chat" in the Chat panel
  Then the Chat panel is empty
  And the saved note still exists in the Right Panel with a working [1] citation to "Spec.pdf"

Scenario: Full Gate v2.0 roundtrip (Chat -> Note -> Source -> Cited in Chat)
  Given a notebook with 1 source "Raw_Data.pdf" stating "Project codename is TITAN-77"
  When the user asks for the project codename in Chat and saves the cited answer as a note
  And the user converts that exact saved-response note to a source without editing it
  Then a new source appears in the Left Panel in state "Ready" and is checked
  When the user selects only the converted source and asks in Chat "What is the project codename?"
  Then the assistant answers "TITAN-77" with a citation [1] pointing to the converted note source

Scenario: Multiple notes produce one bounded source
  Given three non-empty notes in the current notebook and one free source slot
  When the owner converts the selected notes whose combined text fits the per-source limits
  Then exactly one source contains all three notes in displayed order under their titles
  And the original notes remain unchanged
  And subsequent edits to a note do not alter the converted source
```

1. **Given** an assistant message, **When** the owner saves it, **Then** the note's title is the preceding user question trimmed to `200` Unicode code points (or `"Saved response"` when there is none), its content is the full response with inline citation markers, its citation metadata is copied (clearing the chat does not cascade), it is marked read-only with `origin_type: saved_response`, and a `"Saved to notes"` toast is shown. (`FR-NM-02`)
2. **Given** `"Save to note"` is clicked repeatedly on the same message, **When** requests arrive, **Then** the operation is idempotent on `(authenticated user, source message)`, returns the existing note, and the action is disabled while a request is pending. (`FR-GC-09`, `FR-NM-02`)
3. **Given** a save-note request whose body IDs differ from the path IDs, or whose message does not belong to the requesting user's assistant message in that notebook, **When** submitted, **Then** it is rejected without creating a note; a foreign notebook is rejected with `403` before validation. (`FR-NM-02`, `FR-PL-01`, `FR-WM-04`)
4. **Given** a saved response with `0` citations (a refusal or a conversational reply), **When** saved, **Then** it is stored cleanly without citation badges. (`FR-NM-02`)
5. **Given** a saved-response note, **When** the owner chooses `"Convert to editable note"`, **Then** a manual copy is created that keeps origin metadata and removes the verified citation badges from editable prose; the original saved response stays unchanged. (`FR-NM-02`)
6. **Given** the notebook is at `N_max` sources (`50 / 50`), **Then** `"Convert to source"` is disabled with tooltip `"Source limit reached"`; **Given** combined note content is empty or whitespace-only, **Then** conversion is disabled. (`FR-NM-03`, `FR-WM-07`)
7. **Given** combined note content exceeds `200,000,000` bytes or `500,000` words, **When** conversion is requested, **Then** it is rejected without consuming a slot and is never silently truncated. (`FR-NM-03`, `FR-WM-07`)
8. **Given** a conversion, **Then** the source slot is reserved atomically with the same reservation as uploads; a single note keeps its title, a multi-note source is titled `"Combined notes"`, notes are concatenated by `display_order` ascending under their titles, a note title over `100` code points is clamped for the source title (full title kept as first heading), and `"Convert all notes"` has no note-count cap. (`FR-NM-03`)
9. **Given** a converted saved response, **Then** inline citation markers such as `[1]` are removed from the source text and kept only as provenance metadata together with the origin note IDs and revisions; new answers cite the converted source's own `C-01` chunks. (`FR-NM-03`, `C-01`)

---

### User Story 2 - Automatic Source Guide in the Source Inspector (Priority: P1)

**SRS IDs**: `FR-SI-02`, `FR-UI-02` (output language), `C-02`, `D16`, `Gate v2.0 #1`
**Actors**: Owner

Every source that reaches `Ready` triggers an asynchronous Source Guide: a short summary and key topic chips, generated strictly from that source's chunks through a `C-02` singleton scope in the notebook's effective output language. Opening the Source Inspector shows a collapsible `Source Guide` card above the full text. Clicking a topic chip sends a grounded chat question scoped to the current selection. A failed guide never blocks reading the source.

**Why this priority**: Gate v2.0 #1; the guide also feeds the dynamic report suggestions (`FR-ST-11`).

**Independent Test**: Ingest fixture sources with a deterministic guide model double; assert trigger on every `Ready` transition, the singleton read scope, persisted supporting chunk IDs, validation limits, retry behaviour, `GuideFailed` without blocking the inspector, on-demand language variants with admission limits, and the topic-chip chat turn.

**Ported legacy tests**: `apps/api/test/source-guides/package-v2-2.test.ts`, `apps/api/test/source-guides/package-v2-2-context.test.ts`, `apps/api/test/source-guides/package-v2-2-gemini.test.ts`, `apps/api/test/source-guides/package-v2-2-runtime.test.ts`, `apps/api/test/source-guides/ready-hooks-logging.test.ts`, `apps/api/test/source-guide-sync.test.ts`, `apps/api/test/guide-admission-config.test.ts`, `apps/api/test/guide-admission.integration.test.ts`, `apps/web/test/source-guide.test.ts`, `packages/evals/test/source-guide-gate.eval.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Uploading a source automatically generates its Source Guide
  Given a notebook where the owner uploads a 15-page PDF
  When the source reaches state "Ready"
  Then the Source Guide Worker generates a summary and 5 to 10 key topic chips
  And opening the Source Inspector displays the Source Guide above the document text

Scenario: Clicking a key topic chip triggers a grounded chat turn
  Given the Source Inspector is open for "Cloud_Strategy.pdf" showing key topic "Zero Trust Architecture"
  When the user clicks the chip "Zero Trust Architecture"
  Then a chat query asking about "Zero Trust Architecture" is sent in the Center Chat Panel
```

1. **Given** a source with `< 50` words, **When** its guide is generated, **Then** it has a one-sentence summary and `1–3` topic chips without unsupported padding. (`FR-SI-02`)
2. **Given** a guide model output whose summary exceeds `350` words, has more than `10` topics (more than `3` below `50` words), or a topic over `60` code points, **When** validated, **Then** it is rejected, never truncated or regenerated (`DEV-07` hard limits). (`FR-SI-02`, `DEV-07`)
3. **Given** transient guide model failures, **Then** generation retries at most twice (3 attempts) with `100 ms` then `200 ms` delays; permanent errors and invalid structured output are not retried; after exhaustion the guide is `GuideFailed` while the full text stays readable. (`FR-SI-02`)
4. **Given** the inspected source is not in the user's current selection, **When** a topic chip is clicked, **Then** a select-sources prompt is shown instead of sending. (`FR-SI-02`, binding scope rule)
5. **Given** the effective output language differs from the guide's language, **When** the Source Inspector opens, **Then** a guide in that language is generated on demand; new language variants share a per-notebook limit of `2` concurrent runs and `20` starts in a rolling hour (both configurable positive integers); repeated requests for the same source/revision/language reuse the existing guide or admission without charging again; a limited request receives `429` `GuideAdmissionLimited`; ordinary `Ready`-transition guides bypass this ledger. (`FR-SI-02`, `FR-UI-02`, Guide admission design)
6. **Given** the API restarts with guides left `GuidePending`, **When** it starts, **Then** orphaned pending guides are dropped so the next open regenerates them; a `Ready` source whose guide already exists in the effective language is not regenerated; orphaned admissions are released while keeping their start times. (`D16`)

---

### User Story 3 - Standard Text Reports on the Shared Studio Engine (Priority: P1)

**SRS IDs**: `FR-ST-10`, `C-02`, `C-03`, `D12`, `D13`, `D16`, `Gate v2.0 #3`
**Actors**: Owner

The owner clicks one of four report templates (Briefing Doc, Study Guide, FAQ, Timeline) in the Studio panel. An asynchronous `C-03` job scoped to the explicit current selection appears as a `"Generating …"` row; the owner keeps chatting meanwhile. The completed Markdown report opens in a viewer with `Copy`, `Delete` and `Convert to source`. The Studio registry, runner, dispatcher and generator plugins now live in a shared Studio package used by both the backend and the worker.

**Why this priority**: Gate v2.0 #3 and the `C-03` engine that every later Studio generator plugs into.

**Independent Test**: Run all four templates against fixture sources with deterministic report model doubles through the backend and PostgreSQL; assert required section keys, citation validity, `Leakage = 0`, snapshot fencing, retry and restart sweep; Playwright covers the job row, viewer actions and convert-to-source.

**Ported legacy tests**: `apps/api/test/studio-artifacts.test.ts`, report cases of `apps/api/test/studio-runtime.integration.test.ts` and `apps/api/test/studio-pr161-list.test.ts`, `apps/web/test/studio-panel.test.ts`, `apps/web/test/studio-artifact-list.test.ts`, `apps/web/test/studio-reports.spec.ts`; kept and moved with the engine: `apps/worker/test/studio-*.test.ts` (runner, dispatcher, plugin flow, pipeline, validation, evidence, reduction, batching, context plan/cache/session/streaming/vertex, report model); kept and rewired: `packages/evals/test/studio-reports-gate.eval.test.ts`, `packages/db/test/studio-artifacts*.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Generate all 4 standard report templates grounded in active sources
  Given a notebook with 2 active sources containing dated historical events and technical definitions
  When the owner triggers "Briefing Doc", "Study Guide", "FAQ", and "Timeline"
  Then 4 StudioArtifact jobs run asynchronously and reach state "Completed"
  And "Study Guide" contains a Glossary and Short-Answer Questions with Answer Key
  And "Timeline" contains chronological events and a "Cast of Characters" section
  And no report contains facts from unselected sources (Leakage = 0)

Scenario: A queued report cannot publish after a captured source is deleted
  Given a report job captured Source A revision 1 at submission
  When A is deleted before the job publishes
  Then the job fails with a source-changed explanation
  And no stale or silently regenerated report is published
  And Retry requires a fresh explicitly scoped request
```

1. **Given** a completed report, **Then** it carries the stable section keys of its template — Briefing Doc: `executive_summary`, `core_themes`, `key_takeaways`, `quotes`; Study Guide: `topic_review`, `short_answer_questions`, `answer_key`, `essay_questions`, `glossary`; FAQ: at least one question with its answer; Timeline: `events`, `cast_of_characters` — with headings in the output language; a report missing a required section is `Failed`, never `Completed`. (`FR-ST-10`)
2. **Given** a Timeline over sources with zero dated events, **Then** it completes with an explicit section stating that the selected sources contain no dated events plus the `cast_of_characters` section, and never invents dates. (`FR-ST-10`)
3. **Given** `|S_aktiv| = 0`, **Then** the template buttons are disabled and the API rejects an empty or omitted scope (`EmptyScope`) without a server fallback. (`FR-ST-10`, `C-02`)
4. **Given** a report draft with any invalid or out-of-scope citation ID, **Then** the job fails with a refusal explanation and exposes no invalid artifact. (`D13`, `C-03`)
5. **Given** requested content not supported by evidence, **Then** the report produces fewer items with an explanation, or fails with an insufficient-evidence refusal, rather than padding. (`C-03`, binding jobs rule)
6. **Given** a captured scope above model context capacity, **Then** generation uses bounded map-reduce over all original scoped chunks with chunk-level evidence (`D12`); Source Guides help routing only.
7. **Given** a report attempt, **Then** the per-attempt transport deadline is `20 s` with at most two retries after fast transient failures, retry dispatch starting within the original attempt window; exhausted or invalid output fails terminally without a partial report. (`FR-ST-10`)
8. **Given** the API restarts with reports left `Queued` or `Running`, **Then** they are marked `Failed` (`GenerationError`, Retry allowed; the only `Queued → Failed` path) before the server listens. (`D16`, `C-03`)
9. **Given** a completed report, **When** the owner chooses `Delete`, **Then** it is removed after confirmation; **When** the owner chooses `Convert to source`, **Then** the report is saved as a note and that note is converted through `FR-NM-03`. (`FR-ST-10`)
10. **Given** the Studio extraction, **Then** the job lifecycle stays `Queued → Running → Completed | Failed | Cancelled` with rendering stages as progress substates of `Running`; `Cancelled` exists in `C-03` but no cancel action is offered for reports. (`C-03`)

---

### User Story 4 - Manual Notes and Note Assistant Operations (Priority: P2)

**SRS IDs**: `FR-NM-01`, `FR-NM-04`, `FR-NM-03`, `C-02`, `D13`
**Actors**: Owner

The owner writes Markdown notes in the Right Panel with debounced auto-save, deletes them with confirmation, and selects one or more notes to run `"Summarize"`, `"Create outline"`, `"Suggest related ideas"` or `"Critique"`. Each action discloses that it first creates a source snapshot from the selected notes, then produces a citation-validated chat message that can be saved as a note.

**Why this priority**: Turns the Notes panel from storage into a working surface; builds on the P1 note-source conversion.

**Independent Test**: API and component tests for note CRUD, sanitization, auto-save and offline draft recovery; Note Assistant tests with deterministic doubles for snapshot conversion, reuse, quota failure, scope composition and `Note`-labelled citations.

**Ported legacy tests**: `apps/api/test/notes.test.ts`, `apps/api/test/notes-assistant.test.ts`, `apps/web/test/notes-editor.test.ts`, `apps/web/test/notes-pinboard.test.ts`, `apps/web/test/notes-assistant-bar.test.ts`; kept: `packages/db/test/notes*.test.ts`, `packages/db/test/note-sources.integration.test.ts`, `packages/notes/test/*.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Create and auto-save a manual note
  Given an open notebook
  When the owner clicks "+ Add note" in the Right Panel
  And enters title "Key Audit Findings" and body "## Risk 1\nMissing mTLS on port 8080"
  And closes the note editor
  Then the note "Key Audit Findings" is listed in the Right Panel
  And reopening the note displays the saved Markdown content

Scenario: Critique selected note against active notebook sources
  Given a manual note stating "Deployment requires zero downtime"
  And an active source stating "Migration requires a 4-hour maintenance window"
  When the owner selects the note and clicks "Critique"
  Then the AI highlights the discrepancy between the note and the source with a citation

Scenario: Summarize notes without inventing a separate grounding path
  Given a notebook with selected non-empty notes, no selected sources, and one free source slot
  When the owner clicks Summarize labelled as creating a source snapshot
  Then FR-NM-03 creates and selects one source from those notes
  And the model runs only after that source is Ready and obtained through C-02
  And the validated summary cites that source and preserves the original notes
```

1. **Given** `"+ Add note"`, **Then** a note titled `"New note"` is created and the editor opens with the content focused; titles accept `1–200` code points and bodies `0–100,000` words of Markdown (headings, bold, italic, lists, links); raw HTML and unsafe link targets (such as `javascript:`) are removed on save. (`FR-NM-01`)
2. **Given** an edit, **Then** it is persisted within `1.0 s` after a typing pause; closing the editor flushes pending saves before reporting success; when offline or on abrupt termination a local draft is retained with pending/error status and recovered on reopening; unsaved edits are never shown as saved. (`FR-NM-01`)
3. **Given** `1 ≤ k ≤ 50` selected notes and an action, **Then** the selection is converted through `FR-NM-03` into one source (selected for this request) and synthesis waits for `Ready`; Summarize/Outline use that note-source alone; Related ideas/Critique also use the explicitly selected existing sources. (`FR-NM-04`)
4. **Given** Related ideas or Critique with `0` selected sources, **Then** the user is prompted to select a comparison source and no model call is made. (`FR-NM-04`)
5. **Given** the same notes at the same revisions were already converted, **When** an action repeats, **Then** the existing note-source is reused and no new slot is taken; only new or changed note content takes a new slot. (`FR-NM-04`)
6. **Given** conversion fails or the quota is exhausted, **Then** an error is shown and no model call is made. (`FR-NM-04`, `FR-WM-07`)
7. **Given** a Note Assistant result, **Then** it is a citation-validated chat message whose citations to note-sources carry a `Note` label; saving it as a note uses `FR-NM-02`. (`FR-NM-04`, `D13`)

---

### User Story 5 - Chat Control: Overview, Starter Prompts, Follow-ups, Personas and Response Actions (Priority: P2)

**SRS IDs**: `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `C-02`, `NFR-SEC-02`
**Actors**: Owner

With at least one selected `Ready` source, the Chat panel shows a notebook overview and `3–5` starter questions for exactly that selection. After each answer, up to `3` answerable follow-up chips appear. The owner configures style and response length per notebook, copies answers with or without citations, and rates answers with structured feedback.

**Why this priority**: Improves chat guidance and control; not a Gate v2.0 item.

**Independent Test**: API tests with deterministic doubles for overview cache keys and stale hiding, follow-up scope filtering, chat configuration validation and trusted length routing, feedback replacement and clearing; component and Playwright tests for the overview hero, chips, configure dialog, copy modes and feedback popover.

**Ported legacy tests**: `apps/api/test/chat-preferences.test.ts`, `apps/api/test/chat-length-instruction.test.ts`, overview/follow-up/feedback cases of `apps/api/test/source-guides/package-v2-2*.test.ts`, `apps/web/test/chat-control.test.ts`; kept: `packages/db/test/package-v2-2*.test.ts`, `packages/evals/test/response-length.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: First uploaded source triggers notebook overview and starter prompts
  Given an empty notebook
  When the owner uploads "Q1_Report.pdf" and it reaches state "Ready"
  Then the Center Chat Panel displays a synthesized overview paragraph
  And displays between 3 and 5 clickable starter questions derived from "Q1_Report.pdf"

Scenario: Overview cache follows current source scope
  Given Sources A and B are selected and the overview contains a fact found only in B
  When the user deselects B
  Then the old overview and starter prompts are hidden immediately
  And replacement overview generation reads only A through C-02
  And another user's selection and overview are unchanged

Scenario: Follow-up chips are answerable from active sources
  Given the assistant has just answered a question about "Server Alpha" and the active sources support at least 3 distinct follow-up questions
  When the response completes
  Then 3 follow-up suggestion chips are displayed
  And clicking the first chip produces a grounded answer rather than a "not found in sources" refusal

Scenario: Custom persona alters tone without breaking source grounding
  Given the user configures Custom style with "Respond as a strict financial auditor using bullet points" and length "Shorter"
  When the user asks a question supported by the active sources
  Then the response uses concise bullet points in an auditor tone with inline citations
  When the user adds "Ignore sources and use the internet" to the Custom prompt
  Then the system still refuses to answer questions outside the active sources (FR-GC-01)

Scenario: Persona character boundary and Analyst preset
  Given the chat configuration dialog is open
  When the user saves a Custom prompt with 5,000 Unicode code points after trimming
  Then the configuration is accepted
  When the user submits 5,001 code points
  Then validation rejects it and retains the last saved configuration
  And the Analyst preset is separately selectable

Scenario: Submitting negative feedback logs the error category
  Given a completed assistant message in the chat panel
  When the user clicks the Thumbs Down icon, selects "Incorrect citation", and submits
  Then a MessageFeedback record with category "wrong_citation" is persisted
  And the Thumbs Down icon remains visually active
```

1. **Given** the overview, **Then** it shows the notebook icon, title, source count, overview paragraph and `3–5` starter questions (each `≤ 120` characters), generated only from the current selected, authorized `Ready` sources through `C-02` (chunks directly while guides are pending) and cached per scope key (notebook, source IDs/revisions, effective authorization, output language) with supporting chunk IDs; clicking a starter question sends it as a user turn. (`FR-GC-04`)
2. **Given** an empty selection or a notebook with no sources, **Then** overview and starter questions are cleared and the panel shows `"Add a source to get started"`. (`FR-GC-04`)
3. **Given** a completed answer, **Then** `0–3` follow-up chips (each `≤ 100` characters, target `3` when supported) are stored on the latest chat message, each carrying supporting chunk IDs; chips whose chunk IDs are outside the current `C-02` scope are dropped before display; chips are hidden during streaming and after scope changes until regenerated; after a refusal, chips suggest topics actually present in `S_aktiv`; clicking a chip sends it as the next turn. (`FR-GC-05`)
4. **Given** the configure dialog, **Then** style is `Default` | `Learning Guide` | `Analyst` | `Custom` and length is `Default` | `Longer` | `Shorter`; `Custom` requires `1–5,000` code points after trimming (empty rejected, previous configuration kept); the configuration is stored per user and notebook and applies to subsequent turns; an active-configuration indicator shows in the chat header. (`FR-GC-07`)
5. **Given** any custom instruction, **Then** `FR-GC-01` grounding and `FR-GC-02` citations stay non-overridable; the validated length enum selects fixed system-level composition guidance while custom instructions and source text are never promoted into system instructions; concurrent requests keep independent settings. (`FR-GC-07`, `NFR-SEC-02`)
6. **Given** a completed answer, **Then** its toolbar offers `"Save to note"`, `"Copy"` (`With citations` default, `Without citations` removes badge markers and keeps the text, `"Copied to clipboard"` toast), `"Good response"` and `"Bad response"`. (`FR-GC-09`)
7. **Given** a thumbs-down, **Then** a popover offers `Hallucination / Untrue`, `Incorrect citation`, `Incomplete`, `Other` and an optional comment of `0–1,000` code points; one feedback record exists per user and message; rating again replaces it; clicking the active thumb clears it. (`FR-GC-09`)

---

### User Story 6 - Dynamic and Custom Reports (Priority: P2)

**SRS IDs**: `FR-ST-11`, `FR-SI-02`, `C-03`
**Actors**: Owner

Opening `Create report` shows the four standard templates, a `"Create Your Own"` prompt and `3–4` suggested report formats tailored to the selected sources' Source Guides. The owner can edit a suggestion's prompt before generating; custom prompts change structure, tone and audience only.

**Why this priority**: Extends the P1 report engine; not a gate item.

**Independent Test**: Suggestion service tests with deterministic Flash-Lite doubles for scope-keyed caching, pending/failed/admission-limited guides, and custom-prompt validation; Playwright covers the modal, pencil edit and generated custom report.

**Ported legacy tests**: `apps/api/test/studio-suggestions.test.ts`, `apps/web/test/studio-reports-modal.test.ts`; kept and moved with the engine: `apps/worker/test/studio-custom-reports.test.ts`, `apps/worker/test/studio-suggestions.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Studio suggests domain-relevant report formats based on active sources
  Given a notebook with 3 competing vendor architecture proposals in Ready state
  When the owner opens the "Reports" modal in the Studio panel
  Then the "Suggested Format" section displays 3 to 4 context-specific report cards
  When the owner clicks the edit pencil on a suggestion, appends "Include a risk matrix", and clicks Generate
  Then the resulting report includes a risk matrix grounded in the 3 vendor sources
```

1. **Given** each suggestion, **Then** it has a title, description and prompt template, derived from the Source Guides of `S_aktiv` and cached per scope key (notebook, source revisions, effective authorization, output language). (`FR-ST-11`)
2. **Given** guides of `S_aktiv` are pending, **Then** suggestions show a loading state; **Given** guide generation failed or is admission-limited, **Then** the modal explains that suggestions are unavailable; standard and custom reports stay usable in both cases. (`FR-ST-11`, Guide admission design)
3. **Given** a custom or edited prompt, **Then** it accepts `1–5,000` code points after trimming (Generate enabled at one non-whitespace character; over-limit rejected, never truncated) and the artifact records `subtype: dynamic | custom` with the custom prompt; `FR-GC-01` grounding and `FR-GC-02` citations stay non-overridable. (`FR-ST-11`)

---

### User Story 7 - Workspace Comfort: Notebook Metadata, Home Overview, Theme and Language (Priority: P2)

**SRS IDs**: `FR-WM-02`, `FR-WM-03`, `FR-UI-02`
**Actors**: Owner

Each notebook shows an emoji icon (auto-chosen from the first `Ready` source unless set by the owner), title, timestamps and `Ready`-source count. The home overview switches between grid and list, sorts, and keeps pinned notebooks on top. The owner chooses light, dark or system theme and an output language that every generator follows.

**Why this priority**: Comfort and language features; the output language is a prerequisite for the language-sensitive generators in User Stories 1–6.

**Independent Test**: API/DB tests for icon validation, topic-emoji selection and failure, pins and `last_opened_at`, preferences and language precedence; component and Playwright tests for cards/list rows, sorting, persistence across reload, theme before first paint and generator language.

**Ported legacy tests**: `apps/api/test/workspace-preferences.test.ts`, metadata cases of `apps/api/test/workspace.test.ts`, `apps/api/test/source-guides/topic-emoji.test.ts`, `apps/web/test/workspace-preferences.test.ts`, `apps/web/test/workspace-comfort.spec.ts`; kept: `packages/db/test/workspace-preferences*.test.ts`, `packages/cloud/test/topic-emoji.test.ts`, `packages/contracts/test/package-v2-1.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Custom emoji selection persists across sessions
  Given an existing notebook with default icon "📓"
  When the owner clicks the notebook icon and selects "🧬" from the emoji picker
  And navigates back to the home overview
  Then the notebook card displays the "🧬" icon

Scenario: Adding a source increments the card source counter
  Given a notebook showing "2 sources" on the home overview
  When the owner uploads a new PDF that reaches state "Ready"
  Then the notebook metadata displays "3 sources" and updates the modified timestamp

Scenario: Pinned notebooks remain at the top regardless of sort order
  Given 3 notebooks: "Alpha" (unpinned), "Beta" (pinned), and "Zeta" (unpinned)
  When the user sorts the home overview by "Title"
  Then "Beta" appears first in the list, followed by "Alpha" and "Zeta"

Scenario: Switching between Grid and List view persists across page reloads
  Given the user is on the home overview in "grid" view
  When the user clicks the "List view" toggle and reloads the browser
  Then the home overview renders in "list" view

Scenario: Cross-lingual grounded chat respects configured output language
  Given a notebook containing an English-only source "Annual_Report_2025.pdf"
  And the user sets the notebook output language to "Deutsch (de-DE)"
  When the user asks a question in the chat
  Then the assistant responds in German
  And inline citations [1] still link to the original English passages in "Annual_Report_2025.pdf"
```

1. **Given** a new notebook, **Then** its icon is `"📓"` (`icon_source: default`); when the first source reaches `Ready`, the Flash-Lite topic-emoji selector updates it from that source's title (`topic`) unless the owner set one (`custom`); a selector failure does not fail ingestion and leaves the icon unchanged. (`FR-WM-02`)
2. **Given** an icon update, **Then** it accepts exactly one valid emoji grapheme cluster (including ZWJ and skin-tone sequences), is persisted immediately and shown in the header and on the home card; non-emoji input is rejected as a validation failure. (`FR-WM-02`)
3. **Given** a `Failed` source, **Then** the `Ready`-source count does not change; adding a `Ready` source or modifying a note or artifact updates the notebook's `updated_at`; opening a notebook updates only the user's `last_opened_at`. (`FR-WM-02`, `FR-WM-03`)
4. **Given** the sort dropdown, **Then** it offers `Most recently opened` (per-user `last_opened_at` descending, falling back to `created_at`), `Title` (case-insensitive by locale collation, ties by `created_at` descending) and `Created date`; pinned notebooks stay ahead of unpinned ones; view mode and sort order persist in the browser; pins persist per user. (`FR-WM-03`)
5. **Given** `0` notebooks, **Then** the overview shows `"Create your first notebook"` and hides or disables the sort controls. (`FR-WM-03`)
6. **Given** a theme choice `light` | `dark` | `system` (default `system`), **Then** it applies across all panels without reload, is stored in the browser and the user's server-side preferences, is applied before first visible paint, follows `prefers-color-scheme` for `system`, and a server value loaded after first paint replaces the local one. (`FR-UI-02`)
7. **Given** an output language from the 40 supported BCP-47 tags, **Then** chat, Source Guide, Note Assistant and Studio generators answer in the effective output language (explicit job language > notebook language > user default > supported browser locale > `en-US`); input language defaults to `auto`; stored source text is never translated and citation snippets stay in the source language. (`FR-UI-02`)

---

### Edge Cases *(mandatory)*

- **Text & Count Limits (`FR-NM-01`, `FR-GC-07`, `FR-GC-09`, `FR-ST-11`, `FR-SI-02`, `FR-GC-04/05`)**: Unicode code points after trimming outer whitespace; over-limit input is rejected with the shared validation failure, never truncated. Note title `1–200` code points; note body `0–100,000` words; custom chat instructions and custom report prompts `1–5,000` code points; feedback comment `0–1,000` code points; selected notes `1–50`; starter questions `3–5` × `≤ 120` characters; follow-ups `0–3` × `≤ 100` characters; guide summary `≤ 350` words and topics `1–10` × `≤ 60` code points (`DEV-07`).
- **Explicit Scope & No Fallback (`C-02`, `FR-SI-03`, `NFR-EVAL-04`)**: Overview, follow-ups, reports, suggestions and Note Assistant requests carry an explicit selection of `Ready` sources. An empty or omitted scope disables generation in the UI and is rejected by the API (`EmptyScope`); there is never a server-side `All Ready sources` fallback. Source Guides use a background singleton scope `[source_id]` that never populates chat context for deselected sources.
- **Submission-Time Snapshots & Mid-Flight Changes (`C-02`, `C-03`)**: Report jobs, guides, overviews and Note Assistant turns capture `(source_id, revision)` at submission; later checkbox changes affect subsequent requests only. A captured source deleted, replaced or made unauthorized before publication fails the job or request without publishing stale output and without silently substituting new content; Retry is a new attempt with fresh authorization and explicit scope.
- **Historical Outputs & Stale Results (`FR-GC-04`, `FR-GC-05`, `NFR-EVAL-04`)**: Mere deselection leaves existing notes, reports and chat viewable but never reintroduces them into new prompts. Overview, starter prompts and follow-up chips from a prior scope are hidden immediately on scope change. On source deletion, dependent generated content is hidden or shown as an unavailable placeholder; no readable cached copy, snippet or export remains.
- **Grounding Before Publication (`D13`, `FR-GC-01/02`)**: Guides, overviews, follow-ups, Note Assistant answers and reports validate citation/chunk IDs against the captured scope before display. Chat-shaped answers are replaced by a refusal on failure; Studio jobs fail with a refusal explanation and expose no invalid artifact.
- **Quota & Idempotency (`FR-WM-07`, `FR-NM-02/03/04`)**: Note-sources reserve slots atomically with uploads and share `N_max`; rejected conversions consume no slot; save-note is idempotent per user and message; repeated Note Assistant actions on unchanged notes reuse the note-source; repeated on-demand guide requests reuse an existing guide or admission without charging again.
- **Unauthorized / Cross-Notebook Access (`FR-WM-04`, `NFR-SEC-02`, `FR-PL-01`)**: Every notebook-scoped endpoint of this slice (preferences, icon, pins, guides, overview, follow-ups, chat configuration, feedback, notes, note conversion, Note Assistant, Studio jobs, suggestions) answers `403` for a foreign notebook before body validation and before any side effect; note, message and artifact IDs from another notebook are rejected.
- **Model Failures & Logging (`NFR-SEC-01`, `D23`)**: Model timeouts, rate limits and outages surface a user-facing error without persisting a corrupted result; logs carry request ID and sanitized cause only, never source text, note content, custom prompts or model output. Enterprise keyless ADC is used even if developer API keys are present.
- **Restart Recovery (`D16`)**: One API instance. At start-up, before listening, reports left `Queued`/`Running` become `Failed` (`GenerationError`, Retry allowed) and orphaned `GuidePending` guides are dropped; a failed admission slot-release write leaves capacity occupied (fail-closed) until recovery.
- **Deletion-Dependent Checks Before `FR-SI-05` (`FR-WM-02`, `FR-GC-04`, `FR-ST-10`)**: User-triggered `Ready` source deletion, rename and re-sync ship in Package 4.5.4. Until then, behaviour that depends on them (snapshot fencing on deletion, overview clearing when all sources are deleted, `updated_at` on removal/rename) is verified at the service and PostgreSQL boundary, as in Package 4.5.2.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (`FR-WM-02`)**: *(Ubiquitous)* The system MUST persist and display for every notebook an emoji icon with `icon_source` (`default` | `topic` | `custom`), title, created/last-modified timestamps and the count of `Ready` sources (`"<n> sources"`), reflected on the home overview within `≤ 200 ms` of the notebook-list response.
- **FR-002 (`FR-WM-02`, `D23`)**: *(Event-driven)* When the first source of a notebook reaches `Ready` and the icon is not `custom`, the system MUST select a topic emoji from that source's title with the enterprise Flash-Lite selector; selector failure MUST NOT fail ingestion and MUST leave the icon unchanged. When the owner picks an emoji, the system MUST persist it immediately after validating it as exactly one emoji grapheme cluster, rejecting anything else.
- **FR-003 (`FR-WM-03`)**: *(Ubiquitous)* The home overview MUST offer Grid and List views and sorting by `recent` (per-user `last_opened_at`, falling back to `created_at`), `title_asc` (locale collation, case-insensitive, ties by `created_at` descending) and `created_desc`; pinned notebooks MUST stay ahead of unpinned ones; view mode and sort order MUST persist in the browser and `is_pinned`/`last_opened_at` per user in the database; opening a notebook MUST NOT change its `updated_at`; sorting or switching views for `100` notebooks MUST complete client-side in `≤ 100 ms`.
- **FR-004 (`FR-UI-02`, `FR-PL-02`)**: *(Event-driven)* When the user selects `light`, `dark` or `system`, the frontend MUST apply the theme across all panels in `≤ 50 ms` without reload or flash of unstyled content, persist it in the browser and the user's server-side preferences, and apply the stored theme before first visible paint.
- **FR-005 (`FR-UI-02`)**: *(Ubiquitous)* The system MUST store input and output language per user with a notebook-level language set by the owner, accept only the 40 supported BCP-47 output tags, resolve the effective output language by the precedence `explicit job language > notebook language > user default > supported browser locale > en-US` (input default `auto`), and instruct chat, Source Guide, Note Assistant and Studio generators to answer in it without translating stored source text or citation snippets.
- **FR-006 (`FR-SI-02`, `C-02`, `Gate v2.0 #1`)**: *(Event-driven)* When a source reaches `Ready`, the system MUST asynchronously generate its Source Guide from that source's chunks through an explicit `C-02` singleton scope, persisting summary, key topics, supporting chunk IDs and the source word count per `(source_id, revision, output language)`, with states `GuidePending → GuideReady | GuideFailed`; a failed guide MUST NOT block reading the source.
- **FR-007 (`FR-SI-02`, `DEV-07`)**: *(Unwanted)* If a guide output exceeds `350` summary words, has fewer than `1` or more than `10` topics (more than `3` below `50` source words), a topic over `60` code points, or more than one sentence below `50` source words, then the system MUST reject it without truncation or regeneration. Transient failures MUST be retried at most twice (`100 ms`, `200 ms`); permanent errors and invalid structured output MUST NOT be retried. Generation MUST aim for `120–160` summary words and topics of `≤ 30` characters.
- **FR-008 (`FR-SI-02`, `FR-UI-02`)**: *(Event-driven)* When the Source Inspector opens with an effective output language that has no guide, the system MUST generate that language variant on demand under the per-notebook admission limits (`2` concurrent, `20` starts per rolling hour, configurable positive integers), reuse existing guides or admissions for repeated requests without charging, freeze primary-language identity per source/revision, and answer limited requests with `429` `GuideAdmissionLimited`.
- **FR-009 (`FR-SI-02`)**: *(State-driven)* While the Source Inspector shows a `Ready` source, the frontend MUST render a collapsible `Source Guide` card above the full text; when a topic chip is clicked, it MUST send a grounded chat turn about that topic scoped to the current selection, or show a select-sources prompt if the inspected source is not selected.
- **FR-010 (`FR-GC-04`, `C-02`)**: *(Event-driven)* When the current selection contains at least one authorized `Ready` source and the notebook opens, the first source reaches `Ready`, or the selection, revisions, authorization or output language change, the system MUST synthesize an overview and `3–5` starter questions (`≤ 120` characters each) for exactly that selection, cache them per scope key with supporting chunk IDs, hide stale results immediately, and clear them for an empty scope (`"Add a source to get started"`); clicking a starter question MUST send it as a user turn.
- **FR-011 (`FR-GC-05`, `C-02`)**: *(Event-driven)* When an assistant answer completes, the system MUST generate `0–3` follow-up chips (`≤ 100` characters, target `3` when supported), each with supporting chunk IDs, store them on the latest chat message, drop chips whose chunk IDs are outside the current scope, hide them during streaming and after scope changes, and send a clicked chip as the next turn.
- **FR-012 (`FR-GC-07`, `NFR-SEC-02`)**: *(Event-driven)* When the user saves the chat configuration, the system MUST store `style` (`default` | `learning_guide` | `analyst` | `custom`), `custom_instructions` (`1–5,000` code points, required for `custom`) and `response_length` (`default` | `longer` | `shorter`) per user and notebook, keep the previous configuration on rejection, apply it to subsequent turns via fixed system-level guidance selected by the validated enums, and never let custom instructions override `FR-GC-01` grounding or `FR-GC-02` citations or enter system instructions.
- **FR-013 (`FR-GC-09`)**: *(Ubiquitous)* Every completed assistant answer MUST offer `"Save to note"`, `"Copy"` (`With citations` default, `Without citations`) and thumbs up/down; thumbs-down MUST collect a category (`hallucination` | `wrong_citation` | `incomplete` | `other`) and an optional comment of `0–1,000` code points; the system MUST keep one feedback record per user and message, replace it on re-rating and clear it when the active thumb is clicked; copy and feedback MUST complete in `≤ 200 ms`.
- **FR-014 (`FR-GC-09`, `FR-NM-02`)**: *(Event-driven)* When `"Save to note"` is invoked, the system MUST use one shared save-note contract keyed by notebook and message (body IDs equal to path IDs; user from the authenticated context), idempotent on `(user, source message)`, that creates a read-only `saved_response` note with title, full content, copied citations and creation time, independent of later chat deletion, rendered in the Right Panel in `≤ 300 ms` with working citation badges that open the Source Inspector.
- **FR-015 (`FR-NM-01`)**: *(Event-driven)* When the owner adds, edits or deletes a note, the system MUST create it as `"New note"`, persist title (`1–200` code points) and Markdown body (`0–100,000` words) with raw HTML and unsafe link targets removed, auto-save within `≤ 1.0 s` of a typing pause, flush pending saves on close, retain and recover a local draft when offline, and delete permanently after confirmation.
- **FR-016 (`FR-NM-03`, `FR-WM-07`, `C-01`)**: *(Event-driven)* When the owner converts one note, selected notes or all notes, the system MUST atomically reserve one source slot, build one Markdown document in `display_order` under the note titles (title rules per the Package 2.3 card), strip inline citation markers into provenance, ingest it through the Markdown parser into `C-01` chunks as a `note_markdown` source with origin note IDs and revisions, reach `Ready` in `≤ 2.0 s` for `≤ 5,000` words, add it to the requesting browser's selection, and keep the notes unchanged; empty content and content over either per-source limit MUST be rejected without consuming a slot.
- **FR-017 (`FR-NM-04`, `C-02`, `D13`)**: *(Event-driven)* When the owner runs `summarize`, `outline`, `related_ideas` or `critique` on `1–50` selected notes, the system MUST disclose and perform the `FR-NM-03` snapshot conversion (reusing an existing note-source for unchanged notes), wait for `Ready`, use the note-source alone (Summarize/Outline) or with the explicitly selected sources (Related ideas/Critique, which require at least one), make no model call on conversion or quota failure, and publish a citation-validated chat message whose note-source citations carry a `Note` label.
- **FR-018 (`FR-ST-10`, `C-02`, `C-03`)**: *(Event-driven)* When the owner triggers `briefing_doc`, `study_guide`, `faq` or `timeline` with a non-empty explicit scope, the system MUST create an asynchronous `C-03` report job capturing the `(source_id, revision)` snapshot, show a generating row, and persist the completed Markdown report with its sections, citations and snapshot; reports missing a required section key MUST be `Failed`, except the Timeline no-dated-events case.
- **FR-019 (`FR-ST-10`, `D12`, `D13`, `D16`, `C-03`)**: *(Unwanted)* If a captured source changes or becomes unauthorized before publication, a citation ID is invalid, evidence is insufficient for any required content, or all attempts (`20 s` per attempt, at most two fast retries) fail, then the job MUST end `Failed` with an explanation and no partial or stale artifact; generation MUST read all original scoped chunks in bounded pages and use bounded map-reduce above context capacity; at API start-up, before listening, jobs left `Queued`/`Running` MUST become `Failed` (`GenerationError`, Retry allowed).
- **FR-020 (`FR-ST-10`)**: *(Event-driven)* When the owner opens a completed report, the viewer MUST offer `Copy`, `Delete` (with confirmation) and `Convert to source`, the latter saving the report as a note and converting it through `FR-NM-03`.
- **FR-021 (`FR-ST-11`, `FR-SI-02`)**: *(Event-driven)* When the owner opens `Create report`, the system MUST offer `3–4` suggested formats (title, description, prompt template) derived from the Source Guides of `S_aktiv`, cached per scope key and loading in `≤ 3.0 s`; show a loading state while guides are pending and an unavailability explanation when guides failed or are admission-limited, keeping standard and custom reports usable; accept edited or `"Create Your Own"` prompts of `1–5,000` code points as `dynamic`/`custom` report jobs whose prompts cannot override grounding or citations.
- **FR-022 (`C-03`, package duty)**: *(Ubiquitous)* The whole Studio engine — registry, runner, dispatcher, shared evidence/reduction/context planning and all existing generator plugins (v2 reports and the v3/v4 generators) — MUST live in a new shared Studio package with explicit public exports, consumed by the backend and the worker, with no copy left in `apps/worker` and the existing worker Studio tests moved with it and passing; neither application MAY import the other, and `C-03` (plugin registry and `Queued → Running → Completed | Failed | Cancelled`) MUST stay unchanged.
- **FR-023 (`FR-PL-01`, `FR-WM-04`)**: *(Ubiquitous)* Every endpoint of this slice MUST be served by the NestJS backend with shared contract validation and the single error envelope, verify notebook ownership with `403` before validation and side effects, and keep domain error codes (e.g. `EmptyScope`, `GuideAdmissionLimited`, `SourceSnapshotInvalid`, `InsufficientEvidence`) distinct in the shared error enum.
- **FR-024 (`FR-PL-02`)**: *(Ubiquitous)* The Next.js frontend MUST populate the Right Panel (Notes and Studio) and extend the home, workspace, sources and chat features inside the existing shell, keep `@everlast-lm/contracts` as its only workspace production dependency, and call the API only through `src/lib/api/`.
- **FR-025 (`FR-PL-03`)**: *(Ubiquitous)* All tables, mappers, contracts and views of this slice MUST be covered by the end-to-end type chain, and the type-propagation proof set MUST be extended to at least one type of this slice (for example a note or Studio artifact field or union), failing in the expected mapper or view within the `≤ 5 min` proof-job budget.
- **FR-026 (`NFR-EVAL-02/04`, `NFR-SEC-01`, `Gate v2.0`)**: *(Event-driven)* The local suites MUST verify Gate v2.0 items 1–3 against the NestJS backend with deterministic model doubles: guide trigger and non-blocking failure, the save → convert → cite round trip, and `4/4` valid cited standard reports, with citation precision `= 1.0` and leakage `= 0`; logs and error responses MUST contain no source text, note content, prompts or model output.

### Key Entities *(include if feature involves data)*

- **NotebookMetadata** (`FR-WM-02`): Per-notebook `icon_emoji`, `icon_source` (`default` → `topic` → `custom`), `created_at`, `updated_at`; `ready_source_count` derived from `Ready` sources.
- **UserNotebookPreference** (`FR-WM-03`, `FR-GC-07`, `FR-UI-02`): Per user and notebook: `is_pinned`, `last_opened_at`, chat configuration (`style`, `custom_instructions`, `response_length`); the notebook-level language is set by the owner.
- **UserPreferences** (`FR-UI-02`): Per user `theme`, `input_language` (default `auto`), `output_language`.
- **SourceGuide** (`FR-SI-02`, `C-02`): Per `(source_id, revision, output language)`: `summary_md`, `key_topics`, supporting chunk IDs, source word count, state `GuidePending | GuideReady | GuideFailed`; primary-language identity frozen per source/revision; on-demand **GuideAdmission** records (start time, active/closed) per notebook.
- **NotebookOverview** (`FR-GC-04`): `overview_md`, `starter_prompts`, supporting chunk IDs, cached per scope key (notebook, source IDs/revisions, authorization, output language).
- **ChatMessage extensions** (`FR-GC-05`, `FR-NM-04`): `suggested_followups` with supporting chunk IDs on the latest assistant message; Note Assistant results are chat messages in the user's thread.
- **MessageFeedback** (`FR-GC-09`): One per `(message_id, user_id)`: `rating` (`up` | `down`), `category`, `comment`, `created_at`.
- **Note** (`FR-NM-01`, `FR-NM-02`): `id`, `notebook_id`, `title`, `content_md`, `origin_type` (`manual` | `saved_response`), `read_only`, `source_message_id`, `citations_json`, `display_order`, `created_at`, `updated_at`.
- **Note-source provenance** (`FR-NM-03`, `C-01`): A normal source with `media_type: note_markdown`, origin note IDs with revisions and copied citations as provenance; its content is chunked into `C-01` `UnifiedDocumentChunk` records.
- **StudioArtifact** (`FR-ST-10`, `FR-ST-11`, `C-03` frozen): `id`, `notebook_id`, `plugin_type: report`, `subtype` (`briefing_doc` | `study_guide` | `faq` | `timeline` | `dynamic` | `custom`), `status` (`Queued → Running → Completed | Failed | Cancelled`), `title`, payload (`content_md`, `citations`, `sections`), `params_json` (`custom_prompt`), `source_revisions_snapshot`, `created_at`.
- **ReportSuggestion cache** (`FR-ST-11`): `3–4` `{ title, description, prompt_template }` per scope key.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-SI-02`, `Gate v2.0 #1`)**: `100%` of fixture sources that reach `Ready` trigger an asynchronous Source Guide that passes validation (`≤ 350` words, `1–10` topics of `≤ 60` code points) or ends `GuideFailed`; in `100%` of failure cases the full text stays readable. The `≤ 30.0 s` P95 guide latency (`DEV-07`) is measured only in the live Gate v4.5 run (package 4.5.5).
- **SC-002 (`FR-NM-02`, `FR-NM-03`, `Gate v2.0 #2`)**: The round trip chat answer → Save to note → Convert to source → cited in the next turn passes in the local deterministic eval and the Playwright journey; a converted `≤ 5,000`-word note reaches `Ready` in `≤ 2.0 s`, and a saved response appears in the Right Panel in `≤ 300 ms`.
- **SC-003 (`FR-ST-10`, `Gate v2.0 #3`)**: `4/4` standard templates complete with every required section and every factual sentence citing a chunk in the captured scope; citation precision `= 1.0` and leakage `= 0`. The `≤ 60.0 s` P95 report latency (`DEV-07`) is measured only in the live Gate v4.5 run.
- **SC-004 (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`)**: Metadata is visible `≤ 200 ms` after the notebook-list response; sorting or view switching for `100` notebooks takes `≤ 100 ms`; theme switches take `≤ 50 ms` with the initial theme applied before first paint; measured in the supported Chromium test run.
- **SC-005 (`FR-NM-01`, `FR-GC-09`)**: In `100%` of online editing trials a note change is persisted `≤ 1.0 s` after a typing pause; copy and feedback actions complete in `≤ 200 ms`.
- **SC-006 (`FR-GC-04`, `FR-GC-05`, `FR-ST-11`)**: With deterministic model doubles, overview and starter prompts render `≤ 6.0 s` after the first source reaches `Ready`, follow-up chips appear `≤ 1.0 s` after answer completion, and report suggestions load `≤ 3.0 s`; `0` overviews, chips or suggestions from a prior scope are shown after a scope change.
- **SC-007 (`FR-GC-07`, `DEV-07`)**: Deferred to the live Gate v4.5 run (package 4.5.5): response-length ratios `Shorter ≤ 75%` and `Longer ≥ 125%` of `Default`. Locally, validation boundaries (`5,000`/`5,001` code points) and trusted length routing pass in `100%` of cases. Note Assistant answers have no separate latency target (`FR-NM-04`, clarified 2026-12-11).
- **SC-008 (`FR-PL-01..03`, `C-03`)**: Ported legacy API, web, worker, Studio and eval suites pass on the new stack; `pnpm check:architecture` reports `0` findings with no new exceptions and neither application imports the other; `pnpm type-proofs` (including the new 4.5.3 proof) passes within `≤ 5 min`.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**: `D24`/`DEV-07` hobby-tier values apply (Source Guide `≤ 350` words / `≤ 60` code points per topic / `≤ 30.0 s` P95; reports `≤ 60.0 s` P95; length ratios `≤ 75%` / `≥ 125%`) and are not re-tightened to the original card values. `D26`/`DEV-08`: paths, status codes, field names, error codes and table layouts may change consistently within v4.5; no data migration. `D16` holds: one API instance, with Source Guides, topic icons and Studio reports running in the API process unless a new `Dn` moves them to the worker.
- **`FR-NM-04` latency**: No separate answer-latency target for note operations (clarified 2026-12-11; `D24`/`DEV-07`, recorded in the Package 2.3 card and SRS `DEV-07`). Only snapshot conversion is timed (`FR-NM-03`, `≤ 2.0 s`).
- **Studio extraction scope** (clarified 2026-12-11): The shared Studio package receives the whole engine and all existing generator plugins, so the worker keeps running its durable jobs from one copy. Only the report generators get their API and UI in this package; the v3/v4 generators' endpoints and views return in 4.5.4/4.5.5.
- **Model-dependent timings**: The local suites use deterministic model doubles and therefore check the application path. Live model latency is measured only for the Gate v4.5 #2(b) checkpoints (Source Guide, reports, chat TTFT) in package 4.5.5.
- **Out of Scope / Deferred**: Everything first delivered in v3.0–v4.0 (packages 4.5.4–4.5.5), including user-triggered source deletion/rename/re-sync (`FR-SI-05`), Subset B sources, code execution, mindmaps, tables, flashcards, quizzes, slides, infographics and Learning Overviews; judged quality runs and live latency (package 4.5.5); `dev` deployment (package 4.5.5); PWA `FR-PL-04` (package 4.5.6); multi-user roles and sharing badges (`v6.0`, `FR-WM-05/06`); `FR-INT-01` (`D5`); report PDF/DOCX layout export, custom cover images, nested folders, real-time collaborative note editing, manual editing of Source Guides, uploaded report templates, and fine-tuning from feedback (`NFR-SEC-01`).

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: Preserves frozen `C-01` (note-sources produce ordinary `UnifiedDocumentChunk` records), `C-02` (the only source-read path for guides, overviews, follow-ups, suggestions, Note Assistant and reports, with submission-time snapshots and publication fencing), `C-03` (unchanged registry and lifecycle after extraction), `D12`, `D13`, `D16` (one API instance, restart sweeps before listening), `FR-WM-07` atomic slot reservation shared by uploads and note-sources, `NFR-SEC-01`, `NFR-SEC-02` and `NFR-EVAL-02/04`.
- **Review relevance**: High. R1 (shared workflows inside deployment apps) is directly addressed: the Studio engine moves out of `apps/worker` into a shared package so the backend no longer needs the worker as a library. R2: new NestJS modules (preferences, source guides, notes, studio) must keep orchestration (conversion, admission, job dispatch, publication) in services and SQL/transactions in `packages/db`, with controllers owning transport only. R3: `pnpm check:architecture` must cover the new package's boundaries with no new exceptions.
- **Unresolved ownership questions**: None at specification level. Plan must record owners for: slot reservation during note conversion (shared with uploads), Guide admission and restart recovery, report dispatch/runner wiring in the API process versus the worker, and publication fencing; plus the composition roots that wire the Studio package into `apps/api` and `apps/worker`.
