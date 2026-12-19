# Feature Specification: Core Grounded Workspace (Package 4.5.2)

**Feature Branch**: `017-core-grounded-workspace`
**Created**: 2026-12-10
**Status**: Implemented
**Package Source**: `spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md`
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`; re-delivered: `FR-SI-01` (subset A), `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01` (full panels), `FR-WM-07` (upload path), `FR-WM-04` (chat isolation scenarios), `NFR-SEC-01`, `NFR-EVAL-01..04`; cross-cutting: `NFR-SEC-02`, `C-01`, `C-02`, `C-03` (frozen, unchanged)
**Release & Gate**: `v4.5` (`Gate v4.5`): package gate = Gate v1.0 items 1–3 on the local suites (deterministic evals `NFR-EVAL-02/04`, PostgreSQL integration, unit tests, and Playwright journeys with deterministic model doubles); judged quality (`NFR-EVAL-01/03`) and live latency run only in Gate v4.5 live evaluation (package 4.5.5)
**Input**: User description: "spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md — Package 4.5.2 Core Grounded Workspace (FR-SI-01 subset A, FR-SI-03, FR-SI-04, FR-GC-01, FR-GC-02, FR-GC-03, FR-GC-06, FR-UI-01 full panels, FR-WM-07 upload path, FR-WM-04 chat scenarios, NFR-SEC-01, NFR-EVAL-01..04, FR-PL-01..03)."

## Source Traceability & Package Scope *(mandatory)*

Authority, highest first: [constitution](../../.specify/memory/constitution.md) (3.0.0), [SRS](../../spec/System_Requirements_Specification_Gemeni_Notebook.md) (§3.2 `FR-SI-*`, §3.3 `FR-GC-*`, §3.6 `FR-UI-01`/`FR-PL-*`, §4.1–§4.2 `NFR-*`, §5.3 Version 4.5, §5.4 `Gate v1.0`/`Gate v4.5`, §5.5 `DEV-05..DEV-09`), the [package 4.5.2 card](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md) with the [binding cross-package rules](../../spec/requirements/README.md#binding-cross-package-rules), [rebuild parity](../../spec/requirements/README.md#rebuild-parity-v45) and the [integration branch](../../spec/requirements/README.md#integration-branch-v45) rule, then [architecture decisions](../../docs/solution-architecture.md#decisions) (`D1`, `D2`, `D3`, `D13`, `D14`, `D16`, `D22`, `D23`, `D24`, `D25`, `D26`).

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-SI-01` (subset A) | Text, Markdown, PDF & Copied Text Ingestion | [`package_1_2_text_pdf_ingestion_inspector.md#fr-si-01-subset-a--text-markdown-pdf--copied-text-ingestion`](../../spec/requirements/v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-01-subset-a--text-markdown-pdf--copied-text-ingestion) | `D1`, `D2`, `D3`, `C-01` frozen |
| `FR-SI-03` | Granular Source Selection / Scoping | [`package_1_2_text_pdf_ingestion_inspector.md#fr-si-03--granular-source-selection--scoping`](../../spec/requirements/v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-03--granular-source-selection--scoping) | `C-02` frozen, `NFR-EVAL-04` |
| `FR-SI-04` | Integrated Source Inspector (Source Viewer) | [`package_1_2_text_pdf_ingestion_inspector.md#fr-si-04--integrated-source-inspector-source-viewer`](../../spec/requirements/v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-04--integrated-source-inspector-source-viewer) | `C-01`, `C-02` singleton read |
| `FR-GC-01` | Strict Grounding Policy | [`package_1_3_grounded_chat_citation_engine.md#fr-gc-01--strict-grounding-policy`](../../spec/requirements/v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-01--strict-grounding-policy) | `D2`, `D13`, `D23`, `D24`/`DEV-07`, `C-02` |
| `FR-GC-02` | Precise Inline Citations | [`package_1_3_grounded_chat_citation_engine.md#fr-gc-02--precise-inline-citations`](../../spec/requirements/v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-02--precise-inline-citations) | `D13` pre-publication validation, `C-01` |
| `FR-GC-03` | Interactive Citation Verification (Hover & Click) | [`package_1_3_grounded_chat_citation_engine.md#fr-gc-03--interactive-citation-verification-hover--click`](../../spec/requirements/v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-03--interactive-citation-verification-hover--click) | `C-01`, `Gate v1.0 #3` |
| `FR-GC-06` | Persistent Conversation History | [`package_1_3_grounded_chat_citation_engine.md#fr-gc-06--persistent-conversation-history`](../../spec/requirements/v1/package_1_3_grounded_chat_citation_engine.md#fr-gc-06--persistent-conversation-history) | `DEV-08` paths/fields |
| `FR-UI-01` | Adaptive 3-Column Workspace Layout (full panels) | [`package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout`](../../spec/requirements/v1/package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout) | `D26`, `FR-PL-02`; Studio empty state kept until 4.5.3 |
| `FR-WM-07` (upload path) | Resource Quotas (slot reservation, 200 MB/500k rejection, Failed dismissal, UI counter) | [`package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10`](../../spec/requirements/v1/package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10) | Moved from 4.5.1 (clarified 2026-12-10) |
| `FR-WM-04` (chat scenarios) | Isolated Knowledge Context (cross-notebook chat & tampered source ID) | [`package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context`](../../spec/requirements/v1/package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context) | Moved from 4.5.1 (clarified 2026-12-10) |
| `NFR-SEC-01`, `NFR-EVAL-01..04` | Automated Evaluation & Security Gate Suite | [`package_1_4_ui_skeleton_quality_gates.md#nfr-eval-0104--nfr-sec-01--automated-evaluation--security-gate-suite`](../../spec/requirements/v1/package_1_4_ui_skeleton_quality_gates.md#nfr-eval-0104--nfr-sec-01--automated-evaluation--security-gate-suite) | `D14`, `D23`, `D24`/`DEV-07`, `Gate v1.0 #2` |
| `FR-PL-01`, `FR-PL-02`, `FR-PL-03` | NestJS Backend, Next.js Frontend, End-to-End Type Safety | [`package_4_5_1_platform_foundation.md`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) | `D26`, `DEV-08` |

- **Within-Release Prerequisites (`spec/requirements/README.md`, [package prerequisites](../../spec/requirements/README.md#package-prerequisites))**: Second package of the strictly sequential v4.5 chain `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5`. Depends on Package 4.5.1 (`specs/016-platform-foundation`), merged into `release/v4.5` at `96909fa`. `C-01`, `C-02` and `C-03` remain frozen in `packages/contracts`.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only (`v1.0`–`v5.0`). `Editor`, `Viewer Full`, and `Viewer Chat-Only` roles take effect only in `v6.0`.
- **Data Residency (`D3`, `D23`)**: `europe-west4` default; enterprise Gemini Flash chat model uses `D23` pinned EU multi-region endpoint with keyless ADC and LOW thinking. No consumer API keys (`GEMINI_API_KEY` / `GOOGLE_API_KEY`). Region-map exception: None (`D23` recorded).
- **Upstream Flow-Back Status (`CC-01`)**: Clarifications from Session 2026-12-10 flowed back into the [package 4.5.2 card](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md) (media-header re-test boundary with 4.5.4, Failed-row dismissal vs full `FR-SI-05` deletion scope, and local signed upload capability transport).

## Clarifications

### Session 2026-12-10

- Q: Which `FR-PL-01` route rules does 4.5.2 re-test on real endpoints, given that Subset A has no binary media or chart endpoints? (`FR-PL-01`) → A: Package 4.5.2 re-tests `403` before validation and before any upload bytes are stored on real source upload/text endpoints, and re-tests SSE mid-stream `error` events on `POST /api/notebooks/:notebookId/chat/turns`. Subset A renders text/PDF via JSON chunk inspection (`GET .../sources/:sourceId/content`) and has no binary media or chart routes; those arrive in Package 4.5.4, which re-tests `Cache-Control: private, no-store` and `Cross-Origin-Resource-Policy` on real media/chart routes.
- Q: How does deleted-source citation hygiene (`FR-GC-03`, `FR-GC-06`) interact with full source deletion belonging to `FR-SI-05` (Package 4.5.4)? (`FR-GC-03`, `FR-GC-06`, `FR-WM-07`) → A: Package 4.5.2 implements `DELETE /api/notebooks/:notebookId/sources/:sourceId/error` for dismissing `Failed` error rows (`API-14`) without changing quota occupancy, and implements full read-side deleted-source projection (`"Source deleted"`, no snippet, disabled click-through, dependent answers hidden, excluded from search), verified at the API/DB boundary just as in legacy `CHAT-14`. Full user-triggered `Ready` source deletion (`DELETE .../sources/:sourceId` + storage purge) ships in 4.5.4 (`FR-SI-05`).
- Q: How do browser signed `PUT` uploads work cleanly across separate frontend/backend origins in local dev and Playwright E2E without bypassing `NotebookOwnershipGuard`? (`FR-PL-01`, `FR-PL-02`, `FR-SI-01`) → A: Upload initiation (`POST .../sources/uploads`) passes `AuthGuard` and `NotebookOwnershipGuard` first, returning `403` for foreign notebooks before validation or issuing a signed upload capability. In local dev/test mode, `LocalObjectStorage.createUploadUrl` issues a signed capability targeting `PUT /dev-storage/upload/:token` on the backend origin (covered by the backend's strict `CORS_ORIGIN` allowlist and omitted when GCS storage is configured), matching `v4.0-legacy` semantics cleanly.

## User Scenarios & Testing *(mandatory)*

Normative behaviour comes from Packages 1.1–1.4 under the [rebuild parity rule](../../spec/requirements/README.md#rebuild-parity-v45). Legacy tests from `v4.0-legacy` are ported before writing code (`CC-02`), changing only paths, field names, status codes, error codes, and the test harness (`DEV-08`).

### User Story 1 - Upload Text, Markdown, PDF, and Copied Text with Atomic Quota Enforcement (Priority: P1)

**SRS IDs**: `FR-SI-01` (subset A), `FR-WM-07` (upload path), `FR-PL-01`, `FR-PL-02`, `C-01`
**Actors**: Owner

The owner clicks `+ Add source` (or opens a newly created notebook with the Add sources dialog open), uploads `.pdf` (including scanned pages needing OCR), `.txt`, or `.md` files or pastes text into `"Copied text"` (`"Pasted text"`), sees atomic capacity accounting (`n / N_max`) with upload controls disabled at the notebook source limit, sees live progress from `Uploading` → `Processing` → `Ready` (or `Failed` with an inline dismissible error row), and produces valid `C-01` `UnifiedDocumentChunk` records.

**Why this priority**: Ingestion populates the knowledge base with valid `C-01` chunks; without it, scoping, inspection, and grounded chat cannot operate.

**Independent Test**: Upload valid PDF/TXT/MD files, scanned PDFs, encrypted/empty/oversized files, and pasted text through the API and Playwright UI against PostgreSQL + worker ingestion; assert quota counts, slot release on failure, Failed-row dismissal, and valid `C-01` chunks.

**Ported legacy tests**: `apps/api/test/sources.test.ts` (`SRC-01`..`SRC-07`), `apps/api/test/workspace.test.ts` (`API-14`), `apps/web/test/sources.spec.ts` (`SI-E01`..`SI-E04`), `apps/web/test/workspace.spec.ts` (`WM-E01` upload text, `WM-E05`), `apps/web/test/gate-v1.spec.ts` (`GATE-1`).

**Acceptance Scenarios**:

```gherkin
Scenario: Upload multi-page PDF with scanned page produces valid chunks
  Given an open notebook
  When the owner uploads a 10-page PDF where page 4 is a scanned image of text
  Then the source transitions from "Processing" to "Ready"
  And every generated UnifiedDocumentChunk conforms to Contract C-01
  And chunks from page 4 contain the OCR-extracted text with locator page = 4

Scenario: Paste raw clipboard text
  Given the "Add sources" modal is open
  When the owner clicks "Copied text", pastes 1,500 words of meeting notes, and clicks "Insert"
  Then a new source titled "Pasted text" is added to the sidebar in state "Ready"
  And its chunks are immediately selectable for chat queries

Scenario: Password-protected PDF fails gracefully
  Given an encrypted, password-protected PDF file
  When the owner uploads the file
  Then the source status transitions to "Failed"
  And an error message "Could not read file (password-protected or corrupted)" is shown

Scenario: Reject source exceeding 200 MB before upload
  Given an open notebook
  When the owner attempts to upload a 250 MB PDF file
  Then the system rejects the upload before transfer begins
  And displays an error message stating the 200 MB per-source limit
  And no source quota slot is consumed

Scenario: Failed upload releases slot
  Given a notebook with 49 of 50 source slots occupied
  When the owner uploads a corrupted PDF that fails during parsing
  Then the corrupted source enters state "Failed"
  And its reserved slot is released so occupancy returns to 49 of 50

Scenario: Enforce 50-source default limit
  Given a notebook with 50 Ready sources (default N_max = 50)
  When the owner attempts to upload a 51st file
  Then the "+ Add source" button is disabled in the UI (or API returns a quota error)
  And the UI indicates "50 / 50 sources used"

Scenario: Concurrent uploads at remaining slot boundary
  Given a notebook with 49 of 50 source slots occupied
  When two upload requests for 1 source each arrive concurrently
  Then one succeeds (50/50) and the other is rejected with a quota error
```

1. **Given** an owner submits an unsupported file extension (e.g. `.exe`, `.docx`), **When** upload initiation runs, **Then** the item is rejected with `UnsupportedMediaType` without consuming a quota slot or issuing a signed upload capability. (`FR-SI-01`, `FR-WM-07`)
2. **Given** a `0`-byte `.txt` or `.md` file, **When** completed, **Then** the source transitions to `Failed` with `"File is empty"` and releases its slot; **Given** a PDF with no extractable text after OCR, **Then** it transitions to `Failed` with `"No extractable text found"`. (`FR-SI-01`)
3. **Given** a client declares `<= 200,000,000` bytes at initiation but actually uploads `> 200,000,000` bytes or uploads a file whose extracted text exceeds `500,000` words, **When** completion or worker extraction runs, **Then** the source transitions to `Failed`, releases its slot, and purges raw bytes. (`FR-WM-07`, `FR-SI-01`)
4. **Given** a `Failed` source row, **When** the owner dismisses it (`DELETE .../sources/:sourceId/error`), **Then** it returns `204` without changing `sources_used`; attempting to dismiss an `Uploading`, `Processing`, or `Ready` row returns `409`. (`FR-WM-07`)
5. **Given** notebook `N` owned by user A, **When** user B sends an invalid upload/text request to `N`, **Then** the backend responds `403` before body validation and before storing any upload bytes. (`FR-PL-01`)
6. **Given** simultaneous upload of `20` PDF files (within quota), **When** submitted, **Then** all are queued and processed concurrently without blocking the UI thread. (`FR-SI-01`)

---

### User Story 2 - Granular Source Selection and Integrated Source Inspector (Priority: P1)

**SRS IDs**: `FR-SI-03`, `FR-SI-04`, `FR-UI-01` (Sources panel & Inspector), `C-02`
**Actors**: Owner

The owner controls which `Ready` sources participate in `S_aktiv` using per-source checkboxes and `"Select all sources"`, sees `"<n> sources"` update immediately in the chat input bar (with Send disabled at `0` selected), and clicks any source title to inspect its full text in the expanded Left Panel without losing chat state—even for 400,000-word sources.

**Why this priority**: Explicit client-side source selection and `C-02` singleton source inspection are core grounding and verification primitives.

**Independent Test**: Exercise checkboxes, master checkbox (checked / indeterminate / unchecked), disabled non-Ready rows, `<= 50 ms` counter update, source title click, close `✕`, and 400,000-word virtualized scrolling in Playwright and API tests.

**Ported legacy tests**: `apps/api/test/sources.test.ts` (`SRC-08`), `apps/web/test/sources.spec.ts` (`SI-E05`..`SI-E07`).

**Acceptance Scenarios**:

```gherkin
Scenario: Zero sources selected disables chat input
  Given a notebook with 2 ready sources
  When the user unchecks "Select all sources"
  Then the chat input counter shows "0 sources"
  And the chat send button is disabled

Scenario: Clicking source title opens full text at top
  Given a notebook with a Ready source "Architecture_Spec.md"
  When the user clicks the title "Architecture_Spec.md" in the sidebar
  Then the Source Inspector opens in the left panel
  And renders the full text of "Architecture_Spec.md" scrolled to the top
  And on desktop the middle Chat panel remains visible and intact (on narrow screens the Chat tab retains its state)
```

1. **Given** a source finishes ingestion (`Ready`), **When** the UI receives the updated status in the importing user's session, **Then** its checkbox becomes enabled and selected automatically ($s_i \in S_{\text{aktiv}}$); sources in `Uploading`, `Processing`, or `Failed` have disabled checkboxes excluded from $S_{\text{aktiv}}$. (`FR-SI-03`)
2. **Given** `5` `Ready` sources, **When** the owner unchecks `2`, **Then** the master checkbox enters indeterminate state and the chat counter displays `"3 sources"` within `<= 50 ms`. (`FR-SI-03`)
3. **Given** the Source Inspector is open on a `400,000`-word source, **When** jumping to a late chunk (e.g. `chk_1500`), **Then** windowed/virtualized rendering displays and highlights the chunk without freezing the browser tab (`<= 300 ms`). (`FR-SI-04`)
4. **Given** a foreign owner requests `GET .../sources/:sourceId/content`, **Then** the backend returns `403`; a non-`Ready` or missing source is rejected via `C-02` singleton scope without mutating chat selection. (`FR-SI-04`, `C-02`)

---

### User Story 3 - Strictly Grounded Chat, Inline Citations, and Isolation (Priority: P1)

**SRS IDs**: `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-WM-04` (chat scenarios), `FR-PL-01`, `C-02`, `D13`
**Actors**: Owner; another authenticated user as attacker

The owner asks questions against explicit `Ready` `active_source_ids`, receives status events followed by a pre-publication validated answer (or immediate refusal if unanswerable or if any draft citation ID fails `D13` validation), verifies inline `[1]`, `[2]`, … badges via hover/focus preview (`<= 300 ms`) and click-to-inspector scrolling (`<= 300 ms`, `20/20` deterministic), and is guaranteed zero cross-notebook or deselected-source leakage (`NFR-EVAL-04`).

**Why this priority**: Grounded reasoning with verifiable citations and zero leakage is the primary product capability and Gate v1.0 core guarantee.

**Independent Test**: Run `apps/api/test/chat*.test.ts`, `packages/evals/test/release-v1*.test.ts`, and Playwright `chat.spec.ts` / `gate-v1.spec.ts` with deterministic doubles against real PostgreSQL.

**Ported legacy tests**: `apps/api/test/chat.test.ts` (`CHAT-01`..`CHAT-09`, `CHAT-16`, `CHAT-LOG-01`), `apps/api/test/chat-verifier.test.ts`, `apps/api/test/chat-context-scope.test.ts`, `apps/api/test/chat-sanitize.test.ts`, `apps/api/test/chat-routing.test.ts`, `apps/api/test/chat-session-cleanup.test.ts` (`CHAT-SESS-01`..`02`), `apps/web/test/chat.spec.ts` (`GC-E01`..`GC-E04`, `GC-E08`), `apps/web/test/gate-v1.spec.ts` (`GATE-3`), `packages/evals/test/release-v1.test.ts`, `packages/evals/test/release-v1.integration.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Cross-notebook query isolation
  Given Notebook A contains a source with the secret code "OMEGA-991"
  And Notebook B contains a source about general company holidays
  When the user asks "What is the secret code OMEGA?" in Notebook B
  Then the system retrieves 0 chunks from Notebook A
  And the response states that the provided sources do not contain information about "OMEGA"

Scenario: Tampered source ID from another notebook is rejected
  Given Source S1 belongs to Notebook A and the user is querying Notebook B
  When a client sends a chat request for Notebook B with active_source_ids including S1
  Then the system rejects the request with HTTP 403 / InvalidScope

Scenario: Deselected source never leaks into context
  Given Source A ("Policy_2024.pdf") and Source B ("Policy_2025.pdf") are in state "Ready"
  And only Source B contains the phrase "Project Aurora budget is $4.2M"
  When the user unchecks Source B so only Source A is selected
  And the user asks "What is the Project Aurora budget?"
  Then ScopedContextProvider returns chunks exclusively from Source A
  And the chat answer states that the selected sources do not mention Project Aurora

Scenario: Negative rejection of pre-trained world knowledge
  Given a notebook with 1 active source containing only an internal Python style guide
  When the user asks "Who won the FIFA World Cup in 2022?"
  Then the assistant refuses to answer the factual question
  And explicitly states that the provided sources do not contain information about the FIFA World Cup

Scenario: Grounded synthesis across multiple active sources
  Given Source 1 states "Server Alpha runs on port 8080"
  And Source 2 states "Port 8080 requires mTLS client certificates"
  And both Source 1 and Source 2 are selected
  When the user asks "What security requirement applies to Server Alpha?"
  Then the assistant answers that Server Alpha runs on port 8080 and requires mTLS client certificates
  And cites both Source 1 and Source 2

Scenario: Uncited historical context cannot bypass deselection
  Given a previous turn used Sources A and B but cited only A
  When B is deselected before the next question
  Then that turn and its derived tool or summary context are excluded from the new prompt
  And Source B content is absent from the retrieval result and model context

Scenario: Every factual sentence includes a valid citation badge
  Given active sources describing 3 quarterly revenue figures
  When the user asks "Summarize the quarterly revenue figures"
  Then each revenue figure in the answer is followed by an inline citation badge [1], [2], [3]
  And every badge maps to an existing chunk_id in the active sources

Scenario: Invalid chunk ID immediately produces a refusal
  Given an internal LLM draft output containing a reference to non-existent chunk "chk_99999"
  When the citation verification pipeline processes the response
  Then the draft is not rendered
  And the refusal response is rendered instead of the answer without regeneration
  And no citation badge is rendered

Scenario: Hovering over citation badge shows source title and verbatim snippet
  Given a chat answer with citation [1] referencing chunk "chk_10" in "Security_Policy.pdf"
  When the user hovers over badge [1]
  Then a popover appears within 300 ms
  And the popover displays "Security_Policy.pdf" and the verbatim text of "chk_10"

Scenario: Clicking citation badge opens Source Inspector and highlights passage
  Given a chat answer with citation [1] referencing chunk "chk_10" on page 3 of "Security_Policy.pdf"
  When the user clicks badge [1]
  Then the Source Inspector opens "Security_Policy.pdf"
  And scrolls to page 3 where "chk_10" is located
  And "chk_10" is visually highlighted

Scenario: Citation click scrolls deterministically to target chunk
  Given a chat answer with citation [2] pointing to chunk "chk_042" on page 7 of "Report.pdf"
  When the user clicks citation badge [2]
  Then the Source Inspector opens "Report.pdf"
  And the DOM element with data-chunk-id="chk_042" is scrolled into the viewport
  And the element has the active highlight CSS class applied

Scenario: Clicking citation for a subsequently deleted source
  Given a persisted chat answer citing "Old_Draft.pdf"
  And the owner subsequently deleted "Old_Draft.pdf" from the notebook
  When the user hovers or clicks the citation badge
  Then the tooltip shows "Source deleted"
  And the click-through action is disabled and the inspector does not open
```

1. **Given** a chat turn fails after the SSE stream has already emitted `status` events, **When** the error occurs, **Then** the stream ends with `event: error` carrying `{ error, request_id }` (no raw JSON envelope mid-stream); pre-stream errors (`EmptyScope` `400`, `InvalidScope` `403`, `SourceNotReady` `409`, `ValidationFailed` `422`) return JSON error envelopes. (`FR-PL-01`, `FR-GC-01`)
2. **Given** a single sentence supported by `8` distinct chunks, **When** rendered, **Then** the first `3` badges appear inline followed by a `+5` pill; clicking `+5` expands all remaining badges inline without breaking layout. (`FR-GC-02`)
3. **Given** a citation badge near the right or bottom viewport edge, **When** hovered or focused, **Then** the popover flips placement to remain inside the viewport. (`FR-GC-03`)
4. **Given** the user clicks a second citation `[3]` from another source while Source Inspector is open on `[1]`, **Then** the inspector immediately switches to the second source and scrolls to `[3]`. (`FR-SI-04`, `FR-GC-03`)
5. **Given** a chat page is still loading initial sources and chat history, **Then** the Send button stays disabled until both loads finish so an early turn is never lost (`GC-E08`). (`FR-SI-03`, `FR-GC-01`)
6. **Given** a failed or aborted ADK model turn, **Then** its in-memory ADK session is always cleaned up (`CHAT-SESS-01..02`) and no model output or source text reaches logs (`NFR-SEC-01`). (`FR-GC-01`, `NFR-SEC-01`)

---

### User Story 4 - Persistent Conversation History, Search, Clear, and Full Three-Pane Layout (Priority: P2)

**SRS IDs**: `FR-GC-06`, `FR-UI-01` (full panels), `FR-PL-02`, `FR-PL-03`
**Actors**: Owner

The owner reloads a notebook and sees the persisted chat history in chronological order with working citation badges, searches the thread for terms (jumping to matching turns or seeing `"No messages found"`), clears the chat after confirmation (aborting any in-flight stream while preserving `Ready` sources), and enjoys full three-pane `FR-UI-01` responsiveness where citation clicks un-collapse a collapsed Left Panel or switch to the Sources tab on narrow viewports while preserving chat draft and scroll state.

**Why this priority**: Persistence, history navigation, and full three-pane responsiveness complete the v1.0 user experience and Gate v1.0 UI requirements.

**Independent Test**: Run `apps/api/test/chat.test.ts` (`CHAT-10`..`15`), Playwright `chat.spec.ts` (`GC-E05`..`GC-E07`), and `layout.spec.ts` (`UI-E01`..`UI-E05`).

**Ported legacy tests**: `apps/api/test/chat.test.ts` (`CHAT-10`..`CHAT-15`), `apps/web/test/chat.spec.ts` (`GC-E05`..`GC-E07`), `apps/web/test/layout.spec.ts` (`UI-E01`..`UI-E05` full).

**Acceptance Scenarios**:

```gherkin
Scenario: Conversation and citations persist across page reload
  Given a user has asked 2 questions and received cited answers in a notebook
  When the user reloads the browser page or logs out and logs back in
  Then both user messages and both assistant responses are displayed in order
  And hovering or clicking citation [1] in the first answer still shows the snippet and opens the source

Scenario: Clearing chat removes messages without affecting sources
  Given a notebook with 3 sources and 4 chat messages
  When the user clicks "Clear chat" and confirms
  Then the chat panel contains 0 messages
  And all 3 sources remain in the left sidebar in state "Ready"

Scenario: Searching the chat history jumps to a past message
  Given a persisted thread with 20 messages, of which only message 4 contains "mTLS"
  When the user searches the chat history for "mTLS"
  Then exactly 1 result is listed
  And clicking it scrolls the chat panel to message 4 and highlights it

Scenario: Workspace renders all three panels and active source counter
  Given a notebook with 3 Ready sources all selected
  When the user opens the notebook on a 1440x900 desktop viewport
  Then the Left Panel ("Sources"), Center Panel ("Chat"), and Right Panel ("Studio") are visible simultaneously
  And the Chat input bar displays "3 sources"

Scenario: Collapsing side panels preserves chat draft and scroll position
  Given the user has typed "Summarize section 2" into the chat input without sending
  When the user collapses the Left Panel and the Right Panel
  Then the Center Chat Panel expands to fill the available horizontal width
  And the chat input still contains "Summarize section 2"
```

1. **Given** a search term with no matching visible messages, **When** executed, **Then** the UI displays `"No messages found"` and leaves the chat panel unchanged; deleted-source hidden answers never appear in search results. (`FR-GC-06`, `NFR-EVAL-04`)
2. **Given** `"Clear chat"` is confirmed while an assistant turn is streaming, **Then** the stream aborts immediately, `generation_epoch` advances so any in-flight write fails to publish, and the thread resets to empty. (`FR-GC-06`)
3. **Given** the Left Panel is collapsed (`>= 1024 px`) or the active tab is Chat (`< 1024 px`), **When** the owner clicks citation `[1]`, **Then** the Left Panel un-collapses (or the view switches to the Sources tab), opens the Source Inspector on the cited passage, and preserves the chat draft and scroll position. (`FR-UI-01`, `FR-GC-03`)
4. **Given** a 4.5.2 contract/DB type (`SourceDto`, `SourceStatus`, `sources` table), **When** an incompatible mutation patch is applied in `scripts/type-proofs.mjs`, **Then** type-checking fails in the expected mapper or React view within the `<= 300 s` CI proof budget. (`FR-PL-03`)

---

### Edge Cases *(mandatory)*

- **Text & Quota Bounds (`FR-GC-01`, `FR-GC-06`, `FR-WM-07`, `FR-SI-01`)**: User chat messages accept `1..10,000` Unicode code points after trimming outer whitespace (over-limit rejected with `422 ValidationFailed`, never truncated). Chat search queries are rejected above `1,000` Unicode code points (`422`). Per-source size limit is `200,000,000` bytes inclusive (`413 SourceOversized`) and `500,000` extracted words inclusive (`422 SourceOversizedWords`). Copied text must have `>= 1` non-whitespace character (`422 ValidationFailed`).
- **Explicit Scope & No Fallback (`FR-SI-03`, `C-02`, `NFR-EVAL-04`)**: Empty or omitted `active_source_ids` is rejected with `400 EmptyScope`. Foreign notebook sources return `403 InvalidScope`. Non-`Ready` sources return `409 SourceNotReady`. There is never a server-side `"All Ready sources"` fallback.
- **Submission-Time Snapshots & Mid-Flight Changes (`C-02`, `FR-SI-03`, `FR-GC-01`)**: Active `(source_id, revision)` pairs are captured on turn submission. Toggling checkboxes mid-stream affects subsequent turns only. If a captured source or revision is deleted, replaced, or becomes unauthorized mid-flight, publication fails (`SourceSnapshotInvalid`) without emitting stale output.
- **History, Deselection, and Deletion Hygiene (`FR-GC-01`, `FR-GC-03`, `FR-GC-06`, `NFR-EVAL-04`)**: Mere deselection leaves existing chat turns and working citations viewable while excluding turns whose full provenance is outside current `S_aktiv` from new prompts. Source deletion hides dependent assistant answers (`content: null`, `unavailable_reason: "source_deleted"`), shows `"Source deleted"` with no snippet and disabled click-through, and excludes hidden answers from search.
- **Citation Validation & Idempotency (`D13`, `FR-GC-02`, `FR-GC-01`)**: Any draft containing an unknown or out-of-scope `chunk_id` is discarded before publication and replaced immediately by a refusal without stripping citations or retrying. Replaying `request_id` returns the persisted turn without duplicating messages; cross-instance `"Clear chat"` bumps `generation_epoch` so stale turns throw `409 GenerationCancelled`.
- **Abandoned Uploads & Storage Failures (`FR-WM-07`, `FR-SI-01`)** *(PR #230 review, 2026-12-11)*: An `Uploading` reservation whose upload capability expired more than `1 h` ago no longer counts toward `sources_used` and lazily becomes a dismissible `Failed` row (`UploadExpired`) on the next source list or reservation. A copied-text storage or ingestion hand-off failure releases its reserved slot (`Failed`, `StorageUnavailable`) and answers `503 RetryableFailure`. Replaying a copied-text `attempt_id` returns its existing source, including a `Failed` one; an `attempt_id` of another notebook answers `403 InvalidScope`.
- **Concurrent Replays (`FR-GC-01`, `C-02`)** *(PR #230 review)*: When two submissions with the same `request_id` race, the turn that commits first wins and the other returns that turn instead of failing.
- **Rate Limits, Timeouts & Security (`FR-GC-01`, `NFR-SEC-01`)**: Model or query-embedding timeout/rate-limit/outage surfaces `"An error occurred while generating the response. Please try again."` without saving a corrupted turn; logs contain request ID and sanitized cause only (never source text or model output). Enterprise Vertex AI ADC (`D23`) is used even if `GEMINI_API_KEY` or `GOOGLE_API_KEY` is present in the environment.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (`FR-SI-01`, `FR-WM-07`, `C-01`)**: *(Event-driven)* When the owner initiates file uploads (`.pdf`, `.txt`, `.md`) or submits `"Copied text"` (`"Pasted text"`), the backend MUST verify notebook ownership (`403` before validation/bytes), enforce the `200,000,000`-byte and `500,000`-word limits and `N_max` source quota atomically under a notebook lock (`Uploading` → `Processing` → `Ready` | `Failed`), release slots once on failure, and expose `DELETE .../sources/:sourceId/error` (`204` on `Failed`, `409` on non-`Failed`) without changing occupancy.
- **FR-002 (`FR-SI-01`)**: *(Ubiquitous)* Uploaded sources MUST produce `C-01` `UnifiedDocumentChunk` records with deterministic `page_span` locators (`page_number` and offsets for PDF including OCR pages; paragraph/text offsets for TXT/MD/Copied Text) and fail gracefully with exact user-visible messages for empty (`"File is empty"`), password-protected/corrupted (`"Could not read file (password-protected or corrupted)"`), and zero-text (`"No extractable text found"`) documents.
- **FR-003 (`FR-SI-03`, `C-02`)**: *(Event-driven)* The Left Panel MUST display per-source checkboxes (auto-selected on transition to `Ready` in the importing session; disabled for non-`Ready`) and `"Select all sources"` (checked/indeterminate/unchecked), updating `"<n> sources"` in `<= 50 ms` and disabling Send when `0` are selected, while sending explicit `active_source_ids` on every chat request with zero server fallback.
- **FR-004 (`FR-SI-04`, `C-02`)**: *(Event-driven)* Clicking a source title or citation `[n]` MUST open the Source Inspector via `C-02` singleton read scope without mutating chat selection or losing chat state, virtualize/window large sources (`400,000` words), and scroll deterministically to `[data-chunk-id]` with an active highlight in `<= 300 ms`.
- **FR-005 (`FR-GC-01`, `FR-WM-04`, `C-02`, `NFR-SEC-01`)**: *(Ubiquitous)* The Grounded Chat service MUST retrieve exclusively via `C-02` for captured `(source_id, revision)` snapshots, exclude prior turns whose full provenance is outside `S_aktiv`, enforce `1..10,000` trimmed code points, reject empty (`400 EmptyScope`), foreign (`403 InvalidScope`), or non-`Ready` (`409 SourceNotReady`) scopes, use `D23` EU multi-region Vertex AI Flash with LOW thinking and ADC (ignoring developer API keys), clean up ADK sessions on every path, and emit zero content in logs/errors.
- **FR-006 (`FR-GC-02`, `D13`)**: *(Ubiquitous)* Assistant responses MUST cite valid scoped `chunk_id`s, re-index badges sequentially `1..K` per response, collapse `> 3` badges per sentence behind `+N` expansion, and discard any draft with invalid chunk IDs before publication, returning an immediate refusal with no badges.
- **FR-007 (`FR-GC-03`)**: *(Event-driven)* Hovering or focusing `[n]` MUST display a viewport-flipped popover (`<= 300 ms`) with `source_title` and verbatim `snippet`; clicking opens the Source Inspector and highlights the passage; deleted sources show `"Source deleted"` with click-through disabled.
- **FR-008 (`FR-GC-06`, `FR-PL-01`)**: *(Event-driven)* Chat history MUST persist per `(notebook_id, user_id)` across reloads, support `"Clear chat"` (with confirmation, stream abort, `generation_epoch` bump, preserving sources) and thread search (`<= 1,000` code points, `"No messages found"` on empty match, excluding deleted-source hidden messages), and stream turns over SSE (`status` events before `final`, or `event: error` if a failure occurs mid-stream).
- **FR-009 (`FR-UI-01`, `FR-PL-02`, `FR-PL-03`)**: *(Ubiquitous)* The Next.js frontend MUST populate the Sources and Chat panels inside the 4.5.1 shell (preserving layout collapse/breakpoints, chat draft/scroll, citation un-collapse/tab-switch, and Studio empty state), keep `@everlast-lm/contracts` as its sole workspace production dependency and `src/lib/api/` as the sole `fetch` caller, and extend the `FR-PL-03` type-propagation proof suite to 4.5.2 types.
- **FR-010 (`NFR-EVAL-01..04`, `FR-PL-01`)**: *(Event-driven)* The deterministic evaluation suite (`packages/evals`) MUST run against the NestJS backend via `@everlast-lm/api/testing`, verifying `NFR-EVAL-02` ($\text{Precision}_{\text{ID}} = 1.0$) and `NFR-EVAL-04` ($\text{Leakage} = 0$).

### Key Entities

- **Source** (`FR-SI-01`, `FR-WM-07`): Owned notebook document (`Uploading` → `Processing` → `Ready` | `Failed`) with `attempt_id`, `declared_bytes`, `actual_bytes`, `word_count`, `active_revision`, `failure_code`, `failure_message`.
- **UnifiedDocumentChunk** (`C-01` frozen): Immutable `(source_id, revision)` text unit with UUID `chunk_id`, `token_count`, and `page_span` locator.
- **ChatThread & ChatMessage** (`FR-GC-01`, `FR-GC-02`, `FR-GC-06`): Single persisted thread per `(notebook_id, user_id)` with `generation_epoch`; ordered messages carrying `turn_id`, `request_id`, `kind`, `provenance` snapshot, and `citations` hydrated dynamically against current sources.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-SI-01`, `Gate v1.0 #1`)**: `100%` of chunks produced by uploaded PDF/TXT/MD/Copied Text sources conform to frozen `Contract C-01`; `20`-page digital PDF ingestion completes in `<= 5.0 s` P95 locally, and declared `> 200,000,000`-byte uploads are rejected within `<= 200 ms` without issuing a capability.
- **SC-002 (`NFR-EVAL-02/04`, `Gate v1.0 #2`)**: Deterministic evaluation suite passes with `citation_precision` ($\text{Precision}_{\text{ID}}$) $= 1.0$ and `scoping_leakage_count` ($\text{Leakage}$) $= 0$; `NFR-EVAL-01` ($< 0.10$ hallucination per `D24`/`DEV-07`) and `NFR-EVAL-03` ($\ge 0.90$ negative rejection per `D24`/`DEV-07`) plus `<= 10.0 s` P95 warm TTFT (`D24`/`DEV-07`) are deferred to the live `Gate v4.5` run in Package 4.5.5.
- **SC-003 (`FR-SI-03`, `FR-SI-04`, `FR-GC-03`, `Gate v1.0 #3`)**: Source counter updates in `<= 50 ms`; citation hover tooltip renders in `<= 300 ms`; clicking citation `[n]` scrolls deterministically to `[data-chunk-id]` and applies highlight in `<= 300 ms` across `20/20` Playwright repetitions (`GATE-3`).
- **SC-004 (`FR-GC-06`)**: A `50`-turn chat history loads and renders in `<= 500 ms` upon opening a notebook.
- **SC-005 (`FR-PL-01..03`)**: Ported legacy API, web component, deterministic eval, and two-server Playwright suites pass; `pnpm check:architecture` reports `0` findings (`0` legacy exceptions); `pnpm type-proofs` (including the 4.5.2 proof) passes within `<= 300 s`.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**: Applies `D24`/`DEV-07` hobby-tier thresholds and `D26`/`DEV-08` clean-break parity on `release/v4.5`. `C-01..C-03` remain frozen.
- **Out of Scope / Deferred**: Subset B sources (DOCX, PPTX, Web/YouTube URLs, Audio, Drive OAuth, full `FR-SI-05` delete/rename/re-sync, code execution `FR-GC-08`, Mindmaps/Tables) belong to 4.5.4; preferences, response actions, notes, Source Guides, and text Studio reports belong to 4.5.3; flashcards/quizzes/slides/infographics, live `Gate v4.5` judged/latency runs, and `dev` deployment belong to 4.5.5; `FR-PL-04` PWA belongs to 4.5.6; `FR-INT-01` (`D5`), rich `.docx`/`.xlsx` visual exports (`D8`), and multi-user RBAC (`v6.0`) remain excluded.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: Preserves frozen `C-01` (`UnifiedDocumentChunk`), `C-02` (`ScopedContextProvider` as sole source-read path with submission-time snapshots and publication fencing), `D13` (pre-publication citation validation), `D16` (single API instance / `apps/api` never importing `apps/worker`), `NFR-SEC-01`, and `NFR-EVAL-02/04`.
- **Review relevance**: High — introduces NestJS `CloudModule`, `SourcesModule`, and `ChatModule` in `apps/api`, Kysely source/chat repositories in `packages/db`, typed endpoint contracts in `packages/contracts`, browser UI modules in `apps/web`, and harness wiring in `packages/evals` and `scripts/serve-api.mjs` consuming `@everlast-lm/api/testing`. Must preserve clean R1/R2/R3 boundaries with zero `D21` cross-app exceptions.
- **Unresolved ownership questions**: None — controllers own HTTP/SSE transport and guards; NestJS services own orchestration, ADK grounding, and validation; `packages/db` owns SQL/transactions/row locks; `apps/web/src/lib/api/` owns `fetch`; harnesses (`packages/evals`, `scripts/serve-api.mjs`) wire `@everlast-lm/api/testing` and `@everlast-lm/worker`.

## Workspace presentation follow-up (FR-UI-01, FR-UI-02, FR-PL-02, CC-09)

The Next.js workspace uses a common light and dark palette, typography, and control styling across
Sources, Chat, Studio, and the notebook entry screens. At a 320 CSS-pixel viewport, the settings
menu and chat composer fit on screen without horizontal document scrolling. The existing
three-panel and tabbed layouts, source selection, drafts, and citation navigation retain their behavior.
