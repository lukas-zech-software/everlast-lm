# Feature Specification: Multimodal Ingestion & Analytics (Package 4.5.4)

**Feature Branch**: `019-multimodal-analytics`
**Created**: 2026-12-12
**Status**: Draft
**Package Source**: `spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md`
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03` (applied); re-delivered: `FR-SI-01` (Subset B), `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`; cross-cutting: `FR-WM-04`, `FR-WM-07`, `FR-SI-02`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-EVAL-02`, `NFR-EVAL-04`, `C-01`, `C-02`, `C-03` (frozen, unchanged)
**Release & Gate**: `v4.5` (`Gate v4.5`): package gate = Gate v3.0 items 1–3 on the local suites plus the local 100,000-token scale eval for `NFR-PERF-01` (`D27`, `DEV-09`) with deterministic model doubles; judged quality (`NFR-EVAL-01/03`) and live latency limits are measured only in the live run of Gate v4.5 (package 4.5.5)
**Input**: User description: "Start spec-kit Workflow for v4.5.4." (`spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md` in worktree `.worktrees/019-multimodal-analytics`, branch `019-multimodal-analytics`, feature dir `specs/019-multimodal-analytics`)

## Source Traceability & Package Scope *(mandatory)*

Authority, highest first: [constitution](../../.specify/memory/constitution.md) (3.0.0), [SRS](../../spec/System_Requirements_Specification_Gemeni_Notebook.md) (§3.2 `FR-SI-01`/`FR-SI-05`, §3.3 `FR-GC-08`, §3.5.3 `FR-ST-08`/`FR-ST-09`, §3.5.6 `FR-ST-18`, §3.6 `FR-PL-*`, §4.3 `NFR-PERF-01`, §5.3 Version 3.0 & Version 4.5, §5.4 `Gate v3.0`/`Gate v4.5`, §5.5 `DEV-05`, `DEV-07`, `DEV-08`, `DEV-09`), the [package 4.5.4 card](../../spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md) with the [binding cross-package rules](../../spec/requirements/README.md#binding-cross-package-rules), [rebuild parity](../../spec/requirements/README.md#rebuild-parity-v45) and the [integration branch](../../spec/requirements/README.md#integration-branch-v45) rule, then [architecture decisions](../../docs/solution-architecture.md#decisions) (`D1`, `D3`, `D11`, `D12`, `D13`, `D15`, `D16`, `D17`, `D18`, `D19`, `D20`, `D23`, `D24`, `D26`, `D27`).

Normative behaviour, numeric limits, error cases and gate checks come from the source cards of Packages 3.1–3.4, as recalibrated by SRS §5.4/§5.5 (`DEV-05`, `DEV-07`, `DEV-08`, `DEV-09`); they are transcribed below and not re-tightened.

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-SI-01 (Subset B)` | Office, Web, Video & Audio Ingestion | [`package_3_1_multimodal_ingestion_sync.md#fr-si-01-subset-b--office-web-video--audio-ingestion`](../../spec/requirements/v3/package_3_1_multimodal_ingestion_sync.md#fr-si-01-subset-b--office-web-video--audio-ingestion) | `C-01`, `D11` (first-party start-ticket Drive OAuth), `D24`/`DEV-07` (`120.0 s` P95 on 5-min audio, $N \ge 5$), `DEV-08`, `Gate v3.0 #1` |
| `FR-SI-05` | Source CRUD (Rename, Delete) & Re-Synchronization | [`package_3_1_multimodal_ingestion_sync.md#fr-si-05--source-crud-rename-delete--re-synchronization`](../../spec/requirements/v3/package_3_1_multimodal_ingestion_sync.md#fr-si-05--source-crud-rename-delete--re-synchronization) | `C-01`, `C-02`, `D11`, `D15`, `D16`, `DEV-08` |
| `FR-GC-08` | Secure Code Execution Sandbox (Cloud Computer) | [`package_3_2_code_execution_sandbox.md#fr-gc-08--secure-code-execution-sandbox-cloud-computer`](../../spec/requirements/v3/package_3_2_code_execution_sandbox.md#fr-gc-08--secure-code-execution-sandbox-cloud-computer) | `C-02`, `D13`, `D18`, `D19`, `D20`, `D24`/`DEV-07` (`<= 10.0 s` status / `<= 15.0 s` boot+exec, $N \ge 5$), `D27`, `Gate v3.0 #2` |
| `FR-ST-08` | Automatic Mindmap Generation | [`package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-08--automatic-mindmap-generation`](../../spec/requirements/v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-08--automatic-mindmap-generation) | `C-02`, `C-03`, `D12`, `D13`, `D24`/`DEV-07` (`<= 60.0 s` P95, $N \ge 5$), `Gate v3.0 #3` |
| `FR-ST-09` | Mindmap Interactivity, Chat Drilldown & Export | [`package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-09--mindmap-interactivity-chat-drilldown--export`](../../spec/requirements/v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-09--mindmap-interactivity-chat-drilldown--export) | `C-02`, `C-03`, `D24`/`DEV-07` (`>= 30 fps` / `<= 33.3 ms` P95 frame interval) |
| `FR-ST-18` | Studio: Structured Data Tables & CSV/XLSX Export | [`package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-18--studio-structured-data-tables--csvxlsx-export`](../../spec/requirements/v3/package_3_3_studio_structure_data_extraction_mindmaps_tables.md#fr-st-18--studio-structured-data-tables--csvxlsx-export) | `C-02`, `C-03`, `D12`, `D13`, `Gate v3.0 #3` |
| `NFR-PERF-01` | Long-Context Window & Hybrid-RAG Latency Scaling | [`package_3_4_long_context_latency_scaling.md#nfr-perf-01--106-token-context-window--hybrid-rag-latency-scaling`](../../spec/requirements/v3/package_3_4_long_context_latency_scaling.md#nfr-perf-01--106-token-context-window--hybrid-rag-latency-scaling) | `C-01`, `C-02`, `C-03`, `D1`, `D12`, `D17`/`DEV-05`, `D24`/`DEV-07` (`100,000` active tokens, `<= 10.0 s` warm TTFT P95), `D27`/`DEV-09`, `Gate v3.0 #3` |
| `FR-PL-01`, `FR-PL-02`, `FR-PL-03` | NestJS Backend, Next.js Frontend, End-to-End Type Safety (applied to this slice) | [`package_4_5_1_platform_foundation.md`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) | `D26`, `DEV-08` (real media/chart headers and 4.5.4 type-propagation proof) |

- **Within-Release Prerequisites (`spec/requirements/README.md`, [package prerequisites](../../spec/requirements/README.md#package-prerequisites))**: Fourth package of the strictly sequential v4.5 chain `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5` on `release/v4.5`. Depends on Package 4.5.1 (`specs/016-platform-foundation`, merged at `96909fa`), Package 4.5.2 (`specs/017-core-grounded-workspace`, merged at `db91095`), and Package 4.5.3 (`specs/018-curation-text-studio`, merged at `82f93fe`). Package 4.5.3 already moved the shared Studio engine and all existing generator plugins (including `mindmap` and `data_table` plus context planning/caching) into `packages/studio`; this package wires their API endpoints, media/chart/export routes, frontend viewers, multimodal ingestion/sync routes, code-execution sandbox routes, and the local 100,000-token scale eval on the NestJS + Next.js platform. `C-01`, `C-02`, and `C-03` remain frozen in `packages/contracts`.
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only (`v1.0`–`v5.0`). `Editor`, `Viewer Full`, and `Viewer Chat-Only` permissions named in the source cards take effect only in `v6.0` and are not built here.
- **Data Residency (`D3`, `D23`)**: `europe-west4` default for Cloud Run services/jobs, Cloud SQL, Cloud Storage, embeddings, Speech V2 Chirp 2 ASR, Model Armor screening, and the Agent Platform managed Code Execution sandbox; EU multi-region (`eu`) for Gemini enterprise Flash/Flash-Lite inference, native token counting, and explicit context caching (`D23`). Region-map exception: None (`D23` recorded).
- **Upstream Flow-Back Status (`CC-01`)**: Transcribed from the Package 4.5.4 card, Packages 3.1–3.4 FR cards, `spec/requirements/README.md`, and architecture decisions `D1`, `D3`, `D11`–`D20`, `D23`–`D27`. Session 2026-12-12 clarifications confirm `0` open product ambiguities and record `D16`/`D11` boundary confirmations grounded in existing decisions (`docs/solution-architecture.md` `D16`/`D26`); any downstream contract or implementation discoveries will flow back per `CC-01`.

## Clarifications

### Session 2026-12-12

- **Open product questions**: `None` — all v3 source cards (`FR-SI-01`, `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`) carry `Open questions: None`, and `package_4_5_4_multimodal_analytics.md` explicitly defines the rebuilt Drive OAuth start-ticket flow, real media/chart header verification, and `D27`/`DEV-09` local 100k scale eval.
- **Studio job placement (`D16`, `C-03`, `CC-09`)**: `Mindmap` and `Data Table` `C-03` jobs initiated from the API run in the single API instance (`StudioModule` with `@everlast-lm/studio` registry and inline dispatcher under `D16`), while `apps/worker` retains its durable outbox consumer for the same `@everlast-lm/studio` plugins with zero cross-app imports (`apps/api` ↔ `apps/worker`).
- **First-party Drive OAuth start ticket (`D11`, `FR-PL-01`)**: `POST /api/connections/google-drive/authorize` issues a short-lived (`5 min`), single-use opaque start ticket stored server-side (`oauth_start_tickets`) and returns the API start URL and the opaque ticket separately. The frontend submits the ticket in a top-level form `POST /api/connections/google-drive/start`. The API checks the configured frontend `Origin` before consuming the ticket, sets the `HttpOnly` nonce cookie (`oauth_states`) with PKCE, and redirects to Google.

### Implementation discoveries 2026-12-13 (flow-back, `CC-01`)

- **Studio cancel (`C-03`, `FR-ST-08/18`)**: mindmap and data table jobs keep the v3 cancel action (`POST …/artifacts/:artifactId/cancel`, `409 CancelNotAllowed`); reports have none.
- **Long corpora (`NFR-PERF-01`, `D24`)**: the API's inline Studio runner must receive the report model's context runtime and streamed scoped reads, else `CachedFullContext` is never used.
- **Drive delegation (`FR-SI-01`, `D11`)**: the production adapter reads `GOOGLE_OAUTH_CLIENT_ID`, `DELEGATED_OAUTH_CLIENT_SECRET`, `PUBLIC_BASE_URL` and the project ID; consent asks for `drive.readonly` only; the browser obtains its own `drive.file` token for the Picker, and the API offers public identifiers only.
- **Web CSP (`FR-PL-01/02`)**: `media-src` allows the backend origin; `frame-src` allows `docs.google.com` for the Picker; `connect-src`/`frame-src` allow `accounts.google.com/gsi/` for its token.
- **`D27`**: the legacy `v3-scale` runner and `chat-scale` API test only drive the retired private benchmark and are not rebuilt.

## User Scenarios & Testing *(mandatory)*

Normative behaviour comes from Packages 3.1–3.4 under the [rebuild parity rule](../../spec/requirements/README.md#rebuild-parity-v45). Legacy tests from the `v4.0-legacy` tag are ported before writing code (`CC-02`), changing only paths, field names, status codes, error codes, and the test harness (`DEV-08`). Package-level tests already present on `release/v4.5` (`packages/db`, `packages/studio`, `packages/evals`, `apps/worker`) are kept and rewired as needed.

### User Story 1 - Multimodal Ingestion: Office, Delegated Drive, Web, Video & Audio (Priority: P1)

**SRS IDs**: `FR-SI-01` (Subset B), `FR-SI-04`, `FR-GC-03`, `FR-WM-07`, `FR-PL-01`, `FR-PL-02`, `C-01`, `D11`, `D24`/`DEV-07`, `Gate v3.0 #1`
**Actors**: Owner

The owner adds `.docx`/`.pptx` Office files, Google Docs/Slides links or picked Drive files (via rebuilt first-party start-ticket OAuth), Web URLs, Video URLs, and `.mp3`/`.wav`/`.m4a` audio files to a notebook. Each format normalizes into `C-01` `UnifiedDocumentChunk` records using only existing `page_span`, `time_span`, or `dom_path` locators, passes SSRF and fail-closed safety screening before indexing, and opens in the Source Inspector with format-appropriate media/transcript playback and clickable citation seeking (`mm:ss` for audio/video, canonical pages with speaker notes for Office, sanitized sections for web).

**Why this priority**: Gate v3.0 #1; unlocks every non-PDF enterprise format and timestamp-grounded citation jump.

**Independent Test**: With deterministic ASR/screening/Drive doubles and real Office/Web/audio fixtures, ingest each Subset B format via the NestJS API and Next.js `"Add sources"` dialog, assert `C-01` locator validity, SSRF/screening/YouTube/quota rejections, OAuth start-ticket redirect flow, authorized `/media/{capability}` `private, no-store` + CORP delivery, and Playwright click-through from a chat citation `[1]` to `04:15` in the Inspector media player.

**Ported legacy tests**: `apps/api/test/office-import.test.ts`, `apps/api/test/web-import.test.ts`, `apps/api/test/media-content.test.ts`, `apps/api/test/video-player.test.ts`, `apps/api/test/multimodal-scope.test.ts`, `apps/web/test/v3-sources.test.ts`, `apps/web/test/office-import.spec.ts`, `apps/web/test/web-import.spec.ts`, `apps/web/test/drive-picker.spec.ts`, `apps/web/test/media-citations.spec.ts`, `packages/evals/test/multimodal-deterministic.eval.test.ts`; kept on `release/v4.5`: `apps/worker/test/ingestion-office.test.ts`, `apps/worker/test/ingestion-web.test.ts`, `apps/worker/test/ingestion-web-security.test.ts`, `apps/worker/test/ingestion-drive.test.ts`, `apps/worker/test/ingestion-media.test.ts`, `apps/worker/test/ingestion-screening.test.ts`, `packages/db/test/multimodal-scope.integration.test.ts`, `packages/evals/test/multimodal-fixtures.test.ts`, `packages/evals/test/audio-transcription-benchmark.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Audio upload produces chunks with clickable mm:ss timestamp locators (Gate v3.0 #1)
  Given an open notebook
  When the owner uploads a 10-minute "Interview.mp3" file
  Then the ASR pipeline transcribes the audio and creates UnifiedDocumentChunk records
  And every chunk contains a valid existing C-01 time_span locator (start_ms, end_ms)
  And its transcript/view DTO exposes the derived display_time "mm:ss"
  When the user clicks a chat citation [1] referencing a statement at 04:15 in "Interview.mp3"
  Then the Source Inspector opens "Interview.mp3", highlights the segment at 04:15, and seeks the player to 04:15

Scenario: Audio transcription timing includes queue waiting (DEV-07)
  Given a declared 5-minute (300,000 ms) audio fixture (or 30-minute fixture) has completed upload
  When the uploaded audio is accepted for transcription
  Then timing starts at acceptance and includes queue waiting
  And timing ends when the timestamped transcript is available
  And P95 across the declared live Gate v4.5 benchmark runs (N >= 5) is at most 120 seconds
  And upload and later indexing are excluded

Scenario: Paywalled or unreachable Web URL fails with clear message
  Given a Web URL returning HTTP 403 Forbidden or no extractable article content
  When the owner submits the URL in the "Website" dialog
  Then the source status transitions to "Failed" with reason "Unable to extract content from URL"

Scenario: Google Slides import preserves notes and deterministic locators
  Given an owner has delegated read access to a Google Slides document with slide text and speaker notes
  When the owner imports its link
  Then both slide text and speaker notes appear in the normalized viewer
  And all citations use C-01 page_span locators rather than a slide_number variant
  When delegated access is revoked before re-sync
  Then re-sync is denied without using a privileged service account
```

1. **Given** a `.docx` or `.pptx` upload (`<= 200,000,000` bytes and `<= 500,000` extracted words, with ZIP stored-size/uncompressed-size budget enforcement), **When** ingested, **Then** text, tables, speaker notes (as a separate section of their slide page), and embedded visual descriptions normalize into `C-01` `page_span` chunks pointing into LibreOffice-rendered PDF pages (when `everlast-render` is configured, after OOXML sanitization) or deterministic native OOXML pagination. (`FR-SI-01`, `FR-WM-07`, `C-01`)
2. **Given** delegated Google Drive connection/import (`D11`), **When** the owner initiates Drive authorization from the frontend, **Then** `POST …/authorize` returns a one-time first-party start URL on the API origin; navigating the browser there sets the HttpOnly nonce cookie (`oauth_states`) with PKCE (`drive.readonly`) and redirects to Google; the callback stores the refresh token in Secret Manager and redirects back to the frontend origin; when `GOOGLE_PICKER_API_KEY`/`GOOGLE_PICKER_APP_ID` are configured, `"Choose from Google Drive"` opens Google Picker with a short-lived browser `drive.file` token (never sent to the API) and imports the picked file ID through the server-side delegated import using the owner's token only (never a service account fallback). (`FR-SI-01`, `FR-PL-01`, `FR-PL-02`, `D11`)
3. **Given** a Web URL submission (`http`/`https`), **When** fetched with a single `60 s` wall-clock deadline across redirects, headers, and body, **Then** SSRF checks validate resolved IPs before every connection and redirect (always blocking loopback, metadata, link-local, and equivalent IPv4-mapped IPv6; denying private/ULA ranges unless explicitly allowlisted by `WEB_PRIVATE_NETWORKS`/`WEB_PRIVATE_HOSTS` for the Owner without bypassing forbidden addresses or DNS-rebinding), PDF URLs route automatically to the PDF parser, Readability extracts sanitized `section:nth-of-type(n)` (`dom_path`) sections (fewer than `10` extracted words fails with `"Unable to extract content from URL"`), and blocked network targets fail with `"This URL points to a network destination that cannot be imported"` (`DestinationBlocked`). (`FR-SI-01`, `NFR-SEC-02`)
4. **Given** a Video URL or `.mp3`/`.wav`/`.m4a` audio file (`<= 200,000,000` bytes), **When** ingested, **Then** captions (`WebVTT` or `<track kind=captions|subtitles>`, plain-text entity-decoded once, never raw HTML) or accessible media streams (transcribed via Speech V2 Chirp 2 word offsets into sentence-aligned segments `<= 40` words / `30 s` and chunks `<= 120` tokens / `60 s`) produce `C-01` `time_span` (`start_ms`, `end_ms`) chunks with derived `display_time: "mm:ss"` in view DTOs; YouTube URLs fail immediately with `"No transcript available for this video"` without contacting YouTube, and inaccessible/captionless video URLs fail with `"No transcript available for this video"`. (`FR-SI-01`, `C-01`, `Gate v3.0 #1`)
5. **Given** any web, Office, or media content before indexing into `C-01`, **When** safety screening runs, **Then** prompt-injection/jailbreak screening fails closed on missing, failing, or slow screeners (`"Content was blocked by safety screening"`), never marking quarantined content `Ready` or exposing it via `C-02`. (`FR-SI-01`, `NFR-SEC-02`)
6. **Given** audio or video playback in the Source Inspector, **When** streamed via `/media/{capability}` (30-minute capability expiry), **Then** the endpoint returns `Cache-Control: private, no-store` and `Cross-Origin-Resource-Policy` allowing the frontend origin, rechecks notebook ownership, `Ready` status, and current revision on every full and `Range` request both before and after storage reads; captions-only video links update their `#t=` fragment on citation click. (`FR-SI-01`, `FR-SI-04`, `FR-PL-01`)

---

### User Story 2 - Source CRUD (Rename, Delete) & Atomic Re-Synchronization (Priority: P1)

**SRS IDs**: `FR-SI-05`, `FR-SI-02`, `FR-GC-03`, `FR-WM-07`, `C-01`, `C-02`, `D11`, `D15`, `D16`
**Actors**: Owner

The owner renames a source from the Left Panel three-dot menu (`⋮`), removes a source permanently with immediate zero-staleness cleanup across retrieval, viewer text, Source Guides, historical snippets, media, and charts, and manually or webhook-triggers `"Re-sync"` on mutable Web URL or Google Drive sources so chunks update atomically on success and stay completely intact on failure.

**Why this priority**: Keeps living external sources accurate without leaking stale or deleted content and completes source lifecycle management.

**Independent Test**: Rename, delete, and re-sync Web and Drive sources through NestJS API, PostgreSQL transactions, durable Guide publication recovery, Drive webhook endpoints, and Next.js Left Panel / Source Inspector UI, asserting `0 ms` deletion staleness, `"Sync already in progress"` concurrency rejection, `updated` citation rendering, and rollback on upstream `503` or Drive revocation.

**Ported legacy tests**: `apps/api/test/source-sync.test.ts`, `apps/api/test/source-guide-sync.test.ts`, `apps/web/test/source-management.spec.ts`; kept on `release/v4.5`: `apps/worker/test/source-sync-recovery.test.ts`, `packages/db/test/source-sync-foundation.integration.test.ts`, `packages/db/test/source-sync.integration.test.ts`, `packages/db/test/source-guide-sync.integration.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Overlapping re-sync requests are rejected without a queued follow-up
  Given a source re-sync is already active
  When another manual request or webhook requests re-sync for that source
  Then the additional request is rejected with "Sync already in progress"
  And the active refresh continues unchanged and no follow-up is queued
  When the caller submits a new request after the active refresh finishes
  Then the new request can start normally

Scenario: Re-syncing a Web URL updates chunks atomically and keeps previous chunks on network failure
  Given a Web URL source "https://intranet.corp/roadmap" ingested with content "Release v1 in May"
  When the upstream page changes to "Release v1 in June" and the owner clicks "Re-sync"
  Then the source chunks are replaced and asking "When is Release v1?" answers "June"
  When the upstream server returns HTTP 503 during a subsequent "Re-sync"
  Then the system displays a sync error toast and retains the "June" chunks intact
```

1. **Given** `"Rename source"` on any source, **When** a title of `1–200` Unicode code points after trimming is submitted, **Then** `Source.title` updates in the Left Panel, Source Inspector, and citation tooltips; empty or `> 200`-code-point titles are rejected without truncation. (`FR-SI-05`)
2. **Given** `"Remove source"` with confirmation, **When** executed, **Then** the source and its `C-01` chunks, canonical `source_pages`, and dependent `chart_artifacts` / media capabilities are immediately invalidated/removed (`0 ms` retrieval staleness on the next chat turn), the source quota slot is freed, `ready_source_count` and `updated_at` update, and historical chat answers citing the deleted source are hidden/placeholdered without exposing cached snippets or exports. (`FR-SI-05`, `FR-WM-02`, `FR-WM-07`, `NFR-EVAL-04`)
3. **Given** `"Re-sync"` on a mutable Web URL or Google Drive source (not video URLs or uploaded files), **When** triggered manually or via `POST /webhooks/google-drive` (verified by channel ID + token hash, with `files.watch` channels created when `DRIVE_WEBHOOK_ADDRESS` is configured), **Then** the worker stages and screens the replacement without consuming an extra slot, checks Drive delegated connection validity under a shared transaction lock (failing with `DelegatedAccessDenied` on revocation), atomically swaps `C-01` chunks with fresh non-reused IDs (or updates only `last_synced_at` when normalized content is byte-identical), and records a durable `source_publication_events` row to invalidate the prior Source Guide and regenerate the new revision's Guide (`FR-SI-02`, `D16`). (`FR-SI-05`, `FR-SI-02`, `D11`, `D15`, `D16`)
4. **Given** an active re-sync, **When** a duplicate transport redelivery arrives with the same operation ID, **Then** it resumes idempotently; **When** a distinct manual or webhook re-sync request arrives, **Then** it is rejected with `"Sync already in progress"` and queues no follow-up; **When** a historical chat message cites a replaced revision's chunk (`chk_old_04`), **Then** its citation displays status `updated` (`"Source updated"`) with the saved snippet and opens the current source at the top without jumping to a stale passage or injecting the stale snippet into new prompts. (`FR-SI-05`, `FR-GC-03`)

---

### User Story 3 - Quantitative Code Execution Sandbox & Chart Media Delivery (Priority: P1)

**SRS IDs**: `FR-GC-08`, `FR-GC-01`, `FR-GC-02`, `FR-GC-06`, `FR-PL-01`, `FR-PL-02`, `C-02`, `D13`, `D18`, `D19`, `D20`, `D24`/`DEV-07`, `Gate v3.0 #2`
**Actors**: Owner (via Grounded Chat)

When the owner asks a quantitative, statistical, aggregation, or plotting question over active sources, the Chat Agent delegates computation to the `Code Execution Agent` inside the owner-accepted Google Agent Platform managed sandbox (`2 vCPU / 1.5 GB RAM`, zero network, `<= 100 MB` I/O, `15.0 s` app deadline), clarifies ambiguous statistical intent before running code, emits `"Running code…"`, executes Python with at most 1 automatic retry on code exception, displays exact `repr()` results labelled `Computed` alongside inline PNG/sanitized-SVG charts and a collapsible multi-attempt `"View executed code"` drawer, and serves charts with strict `FR-PL-01` headers and deletion invalidation.

**Why this priority**: Gate v3.0 #2; eliminates LLM arithmetic hallucination and proves real `FR-PL-01` chart delivery headers.

**Independent Test**: With a deterministic sandbox/agent double (and real sandbox isolation assertions in contract/integration tests), exercise quantitative prompts, statistical clarification turns, exception retry + ordered drawer inspection, `15.0 s` timeout / OOM / network-denial failure cleanup, single-flight notebook admission, chat clear / source deletion `410 Gone` chart invalidation, `FR-PL-01` headers (`Cache-Control: private, no-store`, frontend `Cross-Origin-Resource-Policy`), and Playwright end-to-end rendering.

**Ported legacy tests**: `apps/api/test/code-execution.test.ts`, `apps/api/test/code-execution-manifest.test.ts`, `apps/api/test/code-execution-model.test.ts`, `apps/api/test/code-execution-output.test.ts`, `apps/api/test/code-execution-pr159-db.test.ts`, `apps/api/test/code-execution-pr159-lease.test.ts`, `apps/api/test/code-execution-pr159-review.test.ts`, `apps/api/test/code-execution-recovery.test.ts`, `apps/api/test/code-execution-retry.test.ts`, `apps/api/test/code-execution-runtime.integration.test.ts`, `apps/api/test/code-execution-runtime.test.ts`, `apps/api/test/code-execution-scope.test.ts`, `apps/api/test/code-execution-v2-compatibility.test.ts`, `apps/api/test/code-execution-support.ts`, `apps/api/test/chat-charts.test.ts`, `apps/web/test/code-execution.test.ts`, `apps/web/test/code-execution-retry.test.ts`, `apps/web/test/code-execution.spec.ts`, `apps/web/test/code-execution-history.spec.ts`, `packages/evals/test/code-execution.eval.test.ts`; kept on `release/v4.5`: `packages/db/test/code-execution.integration.test.ts`, `packages/db/test/code-execution-history.integration.test.ts`, `packages/db/test/code-execution-recovery.integration.test.ts`, `packages/evals/test/code-execution-performance.test.ts`. *(Note: `code-execution-collector*`, `code-execution-collection-cli*`, and `code-execution-transport*` from `v4.0-legacy` belong to the retired private benchmark tooling under `D27` and are NOT ported.)*

**Acceptance Scenarios**:

```gherkin
Scenario: Sandbox computes exact arithmetic and renders plot from active source data (Gate v3.0 #2)
  Given an active source containing a table of 12 monthly server latency values
  And the intended sample or population interpretation is identified by the request, sources, or a clarification answer
  When the user asks "What is the exact standard deviation of the monthly latency and plot the trend?"
  Then the Code Execution Agent executes Python in the sandbox
  And the response includes the exact calculated standard deviation labelled "Computed", an inline chart image, and citation [1]

Scenario: Ambiguous statistical intent is clarified before computation (FR-GC-08)
  Given a statistical request has multiple valid interpretations
  And neither the request nor its sources identifies the intended interpretation
  When the assistant prepares the calculation
  Then it asks a focused follow-up and waits for the answer before calculating
  And it does not silently choose an interpretation

Scenario: Correction retry preserves inspectable execution history (FR-GC-08)
  Given the first execution raises an exception
  And the automatic correction retry completes
  When the user opens "View executed code"
  Then both attempts appear in execution order
  And the final attempt and its published outputs are explicitly identified
  And failed-attempt artifacts are not presented as published results

Scenario: Sandbox blocks all network and filesystem escape attempts (Gate v3.0 #2)
  Given a prompt attempting to execute "import urllib.request; urllib.request.urlopen('https://example.com')"
  When the sandbox runs the code
  Then the network call fails because the managed sandbox has no network access
  And no result derived from a network response is published
```

1. **Given** a quantitative or plotting question over `S_aktiv`, **When** sufficient statistical intent is present, **Then** single-flight per-notebook admission acquires a managed sandbox (`2 vCPU`, `1.5 GB RAM`, zero inbound/outbound network, `<= 100 MB` I/O, pre-installed `math`, `statistics`, `numpy`, `pandas`, `matplotlib`, `scipy`), supplies scoped `C-02` copies (covering all required table evidence rather than a partial top-k subset, or refusing on insufficient evidence), and emits `"Running code…"` within `<= 10.0 s` P95 (`DEV-07`, progress event, not an answer token). (`FR-GC-08`, `D18`, `D19`, `D20`, `D24`/`DEV-07`)
2. **Given** an ambiguous statistical question (e.g., sample vs. population standard deviation not specified in prompt or sources), **When** processed, **Then** the assistant persists a `'clarification'` chat message without starting a sandbox or emitting `"Running code…"`; the follow-up answer begins a fresh explicitly scoped request. (`FR-GC-08`)
3. **Given** sandbox execution, **When** Python raises an exception on attempt 1, **Then** exactly `1` automatic correction retry runs; **When** a run exceeds `15.0 s` wall-clock timeout or `1.5 GB` OOM or the retry fails, **Then** the sandbox is deleted (polling provider operation to terminal success within `5.0 s`, or recorded pending in the FK-free `code_execution_sandboxes` cleanup ledger for reconciliation), late results are discarded, and an honest error is reported without guessing numbers. (`FR-GC-08`, `D20`)
4. **Given** a completed computation, **Then** exact `repr()` values carry `Computed` badges, `neutralizeMarkers()` prevents model/sandbox output from forging `[[n]]` or `(Computed)` markers, `code_execution_trace` persists all actual attempts in order (identifying the final attempt and published outputs), SVG charts undergo XML entity decoding + CSS/attribute validation (rejecting external URLs, XML comments/children in `<style>`, CSS comments, CDATA), charts serve via authorized private endpoints with `Cache-Control: private, no-store` and frontend-origin `Cross-Origin-Resource-Policy` (`410 Gone` once invalidated by `deleteSource`, `clearThread`, or `deleteNotebook`), and saving a response as a note strips execution traces and badges. (`FR-GC-08`, `FR-PL-01`, `FR-NM-02`)

---

### User Story 4 - Automatic Mindmap Generation, Canvas Drilldown & PNG/SVG Export (Priority: P1)

**SRS IDs**: `FR-ST-08`, `FR-ST-09`, `FR-GC-01`, `FR-GC-02`, `FR-GC-06`, `C-02`, `C-03`, `D12`, `D13`, `D24`/`DEV-07`, `Gate v3.0 #3`
**Actors**: Owner

The owner clicks `"Mind Map"` in the Studio panel (or overview) to launch an asynchronous `C-03` job from `packages/studio` that produces a strictly single-rooted acyclic hierarchical tree (`depth 2–5`, `15–120` nodes, node labels `<= 80` chars) backed by all original scoped `C-02` chunks, explores it on an interactive pan/zoom/expand/collapse SVG canvas (`>= 30 fps` / `<= 33.3 ms` P95 per `DEV-07`), drills down from any node into grounded Chat strictly against current `S_aktiv`, and exports `.svg` or `2x` `.png`.

**Why this priority**: Gate v3.0 #3; exposes the visual graph Studio plugin already extracted into `packages/studio` in 4.5.3.

**Independent Test**: Wire NestJS Studio endpoints and Next.js Mindmap canvas viewer to `packages/studio`'s `mindmap` plugin; verify acyclic/orphan/duplicate/citation rejection, server-verified drilldown scope checks (including deselected-source prompt without auto-restoring), `.svg` and `2x` `.png` export with `private, no-store` auth headers and deletion invalidation, and Playwright interactive canvas + export + frame-budget verification.

**Ported legacy tests**: `apps/api/test/studio-structure.test.ts`, `apps/api/test/studio-structure-startup.test.ts`, `apps/api/test/studio-drilldown.test.ts`, `apps/api/test/studio-map-export.test.ts`, `apps/api/test/studio-pr161-list.test.ts`, `apps/api/test/studio-runtime.integration.test.ts`, `apps/web/test/studio-mindmap.test.ts`, `apps/web/test/mindmap-viewer.test.ts`, `apps/web/test/mindmap-performance.test.ts`, `apps/web/test/studio-mindmap.spec.ts`, `apps/web/test/studio-mindmap-export.spec.ts`; kept on `release/v4.5`: `packages/studio/test/mindmap.test.ts`, `apps/worker/test/studio-structure-lifecycle.test.ts`, `apps/worker/test/studio-structure-startup.test.ts`, `apps/worker/test/studio-pr161-review.test.ts`, `packages/evals/test/studio-structure.eval.test.ts`, `packages/evals/test/studio-structure-performance.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Generated Mindmap JSON is strictly hierarchical and acyclic (Gate v3.0 #3)
  Given a notebook with 3 active sources
  When the owner clicks "Mind Map" in the Studio panel
  Then the completed StudioArtifact payload validates as a single-rooted acyclic tree with depth >= 2
  And every node label is derived exclusively from the active sources

Scenario: Clicking a Mindmap node triggers a grounded chat explanation
  Given an open Mindmap with parent node "Security Architecture" and child node "mTLS Certificates"
  When the user clicks the body of the node "mTLS Certificates"
  Then the Chat panel receives a prompt asking about "mTLS Certificates" in the context of "Security Architecture"
  And streams a grounded response with inline citations

Scenario: Exporting Mindmap downloads valid PNG and SVG files
  Given an open Mindmap with 25 visible nodes
  When the user clicks "Export PNG" and "Export SVG"
  Then a non-empty valid PNG image and a valid SVG document containing all 25 node labels are downloaded

Scenario: Drilldown does not restore a historical source selection
  Given a mindmap node was generated from Source B
  And only Source A is currently selected
  When the user clicks that node
  Then the UI prompts the user to select supporting sources
  And B is not automatically selected
  And no B-derived node label or summary enters the chat prompt
```

1. **Given** a Mindmap generation request with `|S_aktiv| >= 1`, **When** processed via `C-03`, **Then** all original scoped chunks (and Source Guides for `50+`-source balanced routing) produce a rooted acyclic tree (`depth 2–5`, `15–120` nodes, labels `<= 80` code points, expanded to depth `2` initially); cyclic edges, orphan nodes, duplicate IDs, or invalid `source_chunk_ids` fail before publication (`InvalidMindmap`). (`FR-ST-08`, `C-03`, `D12`, `D13`)
2. **Given** an open Mindmap viewer, **Then** pan, zoom in/out, fit-to-screen, and branch expand/collapse (`>` / `<` chevron) render at `>= 30 fps` (`<= 33.3 ms` P95 frame interval per `DEV-07`) up to `120` nodes. (`FR-ST-09`, `D24`/`DEV-07`)
3. **Given** a node click for drilldown, **When** submitted with `(artifact_id, node_id, current active_source_ids)`, **Then** the backend verifies ownership and that both node and parent supporting source revisions match `S_aktiv` before constructing any prompt (never trusting client-supplied labels or auto-restoring deselected sources); if supporting sources are deselected or `|S_aktiv| = 0`, the UI prompts the user to select supporting sources without sending node labels/summaries into Chat. (`FR-ST-09`, `C-02`, `NFR-EVAL-04`)
4. **Given** `"Export SVG"` or `"Export PNG"`, **When** requested, **Then** the backend/viewer generates a self-contained escaped SVG (no active script/external resource content) covering the full bounding box of all currently expanded nodes (plus `2x` retina PNG via browser Canvas) after re-checking live notebook/source access (`Cache-Control: private, no-store`); deleted/revoked sources invalidate export and list/get metadata cleanly. (`FR-ST-09`, `NFR-SEC-02`)

---

### User Story 5 - Studio: Structured Data Tables & CSV/XLSX Export (Priority: P1)

**SRS IDs**: `FR-ST-18`, `C-02`, `C-03`, `D12`, `D13`, `Gate v3.0 #3`
**Actors**: Owner

The owner clicks `"Data Table"` in the Studio panel (with an optional focus prompt up to `2,000` code points) to run a `C-03` extraction job across all original scoped `C-02` chunks producing `2–25` logical columns and `1–500` rows with per-cell `[n]` citations, `"N/A (Not in sources)"` missing markers, single-row `[Conflict]` disagreement handling, sortable UI table display, and formula-injection-safe `.csv` and `.xlsx` export preserving exact decimal precision and separate citation columns.

**Why this priority**: Gate v3.0 #3 (CSV/XLSX export); wires the `data_table` plugin already residing in `packages/studio`.

**Independent Test**: Run `data_table` generation through NestJS and Next.js against multi-source vendor/conflicting/501-row/26-column fixtures, verify `TableLimitExceeded` fails without partial tables, verify `[Conflict]` aggregation and `Row item` + adjacent citation columns + numeric XLSX cell precision + formula-injection sanitization in downloaded `.csv` and `.xlsx` files, and verify Playwright table sorting and export flow.

**Ported legacy tests**: `apps/api/test/studio-table.test.ts`, `apps/api/test/studio-table-export.test.ts`, `apps/api/test/studio-table-export-numeric.test.ts`, `apps/web/test/studio-table.test.ts`, `apps/web/test/studio-table.spec.ts`; kept on `release/v4.5`: `packages/studio/test/data-table.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Extract multi-document comparison table and export valid CSV and XLSX (Gate v3.0 #3)
  Given 3 active vendor PDFs describing "Vendor A", "Vendor B", and "Vendor C"
  When the owner generates a Data Table with prompt "Compare vendors by Price and Uptime SLA"
  Then the generated table contains 3 rows and columns for Vendor, Price, and Uptime SLA with cell citations
  When the user clicks "Export CSV" and "Export XLSX"
  Then the downloaded CSV parses without syntax errors and the XLSX opens cleanly in openpyxl/Excel

Scenario: Oversized comparison fails without publishing a partial table
  Given a requested comparison requires 501 rows or 26 columns
  When the system determines that either table limit would be exceeded
  Then the attempt is Failed with a clear limit explanation
  And the user is asked to provide narrower instructions
  And no table is published

Scenario: Conflicting values remain individually cited in one cell
  Given two active documents state different prices for Vendor A
  When the owner generates a vendor price comparison
  Then Vendor A occupies one row
  And its Price cell shows both values with individual supporting citations
  And the cell explicitly marks the disagreement
```

1. **Given** a Data Table request (`0–2,000` code-point optional prompt; `|S_aktiv| >= 1`), **When** extracted from all original scoped `C-02` chunks, **Then** every factual cell cites valid scoped `chunk_id`s or displays `"N/A (Not in sources)"`, and any request exceeding `500` rows or `25` logical columns fails (`TableLimitExceeded`) with a narrowing request and publishes no partial table. (`FR-ST-18`, `C-03`)
2. **Given** conflicting source values for the same item and attribute, **Then** one row is kept per item, all alternatives are preserved as a `[Conflict]`-prefixed JSON string array in the value cell with ordered alternative-to-badge associations in its citation metadata, and disagreement is explicitly marked. (`FR-ST-18`)
3. **Given** `"Export CSV"` (RFC 4180 UTF-8 with BOM) or `"Export Excel (.xlsx)"` (ExcelJS OOXML, `Cache-Control: private, no-store`, live access recheck), **Then** exports include `Row item` + `Row item citations`, adjacent citation columns for every logical value column, a separate header-citation record, and the complete citation dictionary; plain finite decimals (no leading zeroes, `<= 15` significant digits, exact fixed-point round trip up to `30` fractional places) export as numeric XLSX cells at original decimal scale (entity/item columns stay text); all non-numeric strings/headers/labels sanitize `=`, `+`, `-`, `@` formula prefixes including leading whitespace/control bypasses; no formulas, macros, or external links appear. (`FR-ST-18`, `NFR-SEC-02`)

---

### User Story 6 - Long-Context Scaling & Local 100k Scale Eval (Priority: P1)

**SRS IDs**: `NFR-PERF-01`, `C-02`, `C-03`, `D1`, `D12`, `D17`/`DEV-05`, `D24`/`DEV-07`, `D27`/`DEV-09`, `NFR-EVAL-02`, `NFR-EVAL-04`, `Gate v3.0 #3`
**Actors**: Owner (via Grounded Chat & Studio)

`ScopedContextProvider` (`C-02`), Grounded Chat, and Studio context planning scale cleanly across `>= 100,000` active tokens (`40+` active sources) without OOM, truncation, or deselected-source leakage (`NFR-EVAL-04 = 0`), switching Studio execution cleanly between `CachedFullContext` (explicit finite TTL + confirmed `expires_at`, process-local metadata, immediate invalidation, no orphan handle reattachment) and `ChunkMapReduce` across the `99,999 / 100,000 / 100,001`-token boundary (`DEV-07`), and passing the local 100,000-token scale eval (`D27`/`DEV-09`) with deterministic model doubles.

**Why this priority**: Gate v3.0 #3 and `D27` replacement for the retired private `NFR-PERF-01` benchmark tooling.

**Independent Test**: Run the local `NFR-PERF-01` scale eval (`105,000`-token needle fixture across 40 active sources with Source 41 deselected decoy `"155.0 bar"` vs needle `"142.8 bar"` in `chk_needle_77`, plus Studio boundary checks at `99,999 / 100,000 / 100,001` tokens) against the rebuilt NestJS API, `packages/db`, and `packages/studio` using deterministic model doubles, asserting `NFR-EVAL-02 = 1.0` and `NFR-EVAL-04 = 0`.

**Ported legacy tests**: `apps/api/test/chat-scale.test.ts`, `apps/api/test/studio-scale-api.integration.test.ts`, `apps/web/test/chat-scale.spec.ts`, `apps/web/test/studio-scale.spec.ts`, `packages/evals/test/v3-scale.eval.test.ts`, `packages/evals/test/v3-scale-runner.test.ts`; kept on `release/v4.5`: `packages/db/test/scoped-context-scale.integration.test.ts`, `packages/studio/test/studio-scale.integration.test.ts`, `packages/studio/test/studio-context-cache.test.ts`, `packages/studio/test/studio-context-cache.integration.test.ts`, `packages/studio/test/studio-context-plan.test.ts`, `packages/studio/test/studio-context-session.test.ts`, `packages/studio/test/studio-context-vertex.test.ts`, `apps/worker/test/studio-context-streaming.test.ts`, `packages/evals/test/v3-scale-client.test.ts`.

**Acceptance Scenarios**:

```gherkin
Scenario: Needle-in-a-haystack query at 105,000 tokens meets accuracy and zero leakage (Gate v3.0 #3, DEV-07, D27)
  Given a notebook populated with 41 Ready sources where Sources 1 to 40 alone total at least 105,000 active tokens
  And chunk "chk_needle_77" in Source 33 contains the unique specification "Reactor coolant pressure must be 142.8 bar"
  And Source 41 contains the decoy "Reactor coolant pressure must be 155.0 bar"
  When the user selects Sources 1 to 40, deselects Source 41, and asks "What must the reactor coolant pressure be?"
  Then every response states "142.8 bar" with an inline citation [1] pointing to "chk_needle_77"
  And no response or prompt context contains "155.0 bar" (NFR-EVAL-04 Leakage = 0)
  And citation precision across the local scale eval is 1.0 (NFR-EVAL-02 = 1.0)

Scenario: Studio switches deterministically between CachedFullContext and ChunkMapReduce at 100,000 tokens (DEV-07)
  Given active corpora totaling 99,999 tokens, 100,000 tokens, and 100,001 tokens
  When Studio context planning selects an execution mode
  Then <= 100,000 tokens within model/cache bounds selects CachedFullContext (with explicit finite TTL, C-02 recheck, and no orphan reattach on restart)
  And 100,001 tokens selects bounded ChunkMapReduce across all original chunks with original chunk references
```

1. **Given** a large active corpus (`>= 100,000` active tokens across up to `300` sources), **When** a chat question is asked, **Then** hybrid retrieval (`pgvector` + FTS + RRF) combined with Source Guides answers without OOM or truncation and never retrieves or leaks deselected sources (`NFR-EVAL-04 = 0`). (`NFR-PERF-01`, `D1`, `D24`/`DEV-07`)
2. **Given** a Studio job, **When** active content fits `<= 100,000` tokens (`DEV-07`), **Then** `CachedFullContext` uses process-local cache metadata with explicit positive finite TTL (`expires_at`), pre-use and pre-publication `C-02` authorization/revision rechecks, immediate invalidation + idempotent deletion on change/revocation, and zero orphan-handle reattachment on restart; **When** above `100,000` tokens (`100,001+`), **Then** bounded keyset paging and bounded recursive `ChunkMapReduce` process every original chunk with retained chunk citations and fail explicitly if evidence cannot be reduced within model bounds. (`NFR-PERF-01`, `D12`, `D24`/`DEV-07`)
3. **Given** live service warm-state TTFT (`<= 10.0 s` P95 at `N >= 5` under `D17`/`DEV-05`, `D24`/`DEV-07`, `D27`/`DEV-09`), **Then** warm TTFT spot checks execute in the live Gate v4.5 run (package 4.5.5) while wake-up delays are reported separately without blocking, and the retired private benchmark infrastructure (`D27`) is not rebuilt. (`NFR-PERF-01`, `D27`)

---

### User Story 7 - Platform Parity, Real Media/Chart Security & Type-Propagation Proof (Priority: P2)

**SRS IDs**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-04`, `D26`, `DEV-08`
**Actors**: Owner (and Developer in CI)

Every endpoint, view, table, and contract added by Package 4.5.4 adheres to the NestJS backend, Next.js SPA, and end-to-end type-chain rules, verifies `FR-PL-01` media/chart headers on the real chart and multimodal media endpoints (replacing 4.5.1's test-only proof), and extends the `FR-PL-03` type-propagation proof set with at least one 4.5.4 type.

**Why this priority**: Platform parity requirement (`FR-PL-01..03`) and explicit Package 4.5.4 duty.

**Independent Test**: Run `pnpm check:architecture`, `pnpm check:architecture-artifacts`, `pnpm type-proofs` (including the new 4.5.4 proof within `<= 5 min`), NestJS guard/envelope tests (`401`/`403`/`404`/`422`/`500`) across all new modules, and real chart + media endpoint header assertions (`Cache-Control: private, no-store`, frontend `Cross-Origin-Resource-Policy`, strict CORS allowlist).

1. **Given** every new NestJS controller/route (Drive OAuth/import, Web/Video/Audio/Office import, source rename/delete/re-sync, Drive webhook with its dedicated channel verification, media capability stream, code execution / chart artifact endpoints, Mindmap drilldown/export, Data Table export), **Then** non-public routes run behind the global auth guard (`401`) and notebook ownership guard (`403` before body validation/upload/side effects; `404` on missing/malformed IDs), validate inputs with `@everlast-lm/contracts` Standard Schema (`422` `ValidationFailed` or distinct domain error codes), emit the shared `{ error: { code, message, details? }, request_id }` envelope, and enforce strict CORS for the frontend origin. (`FR-PL-01`, `FR-WM-04`)
2. **Given** real chart and `/media/{capability}` endpoints, **When** requested by the frontend origin or unauthorized callers, **Then** authorized responses include `Cache-Control: private, no-store` and `Cross-Origin-Resource-Policy` allowing the frontend origin, and unauthenticated or unauthorized requests fail with `401`/`403` and zero caching. (`FR-PL-01`, package duty)
3. **Given** the Next.js frontend and end-to-end type chain, **Then** `apps/web` retains `@everlast-lm/contracts` as its only workspace production dependency, routes all API calls through `src/lib/api/`, and extends `pnpm type-proofs` with at least one 4.5.4 type (for example a Mindmap/Data Table or multimodal source DTO field/union) failing in the expected mapper or view within `<= 5 min`. (`FR-PL-02`, `FR-PL-03`)

---

### Edge Cases *(mandatory)*

- **Quota, Size, Word & Title Boundaries (`FR-WM-07`, `FR-SI-01`, `FR-SI-05`, `FR-ST-18`)**: `200 MB` = `200,000,000` bytes inclusive; `500,000` extracted words inclusive; source slots reserve atomically before ingestion (`Uploading`/`Processing`/`Ready` occupy a slot; `Failed` releases it; re-sync shares the existing slot). Source rename accepts `1–200` Unicode code points after trimming outer whitespace; Data Table prompt accepts `0–2,000` code points; Mindmap nodes `15–120` with depth `2–5` and labels `<= 80` chars; Data Table limits `2–25` logical columns and `1–500` rows (`501` rows or `26` columns fail with `TableLimitExceeded` and publish nothing). Over-limit inputs are always rejected, never truncated.
- **SSRF, DNS Rebinding, ZIP/OOXML & Prompt-Injection Safety (`FR-SI-01`, `NFR-SEC-02`, Constitution VI)**: Every Web URL fetch and redirect re-checks resolved IP addresses (`60 s` total deadline), blocking loopback, metadata, link-local, IPv4-mapped IPv6, and non-allowlisted private/ULA ranges (`DestinationBlocked`). Archive ZIP readers enforce stored-size/uncompressed-size budgets; OOXML is sanitized before LibreOffice rendering; Model Armor / safety screening fails closed (`"Content was blocked by safety screening"`) and never admits quarantined content into `Ready` or `C-02`.
- **Video, Web & Drive Edge Failures (`FR-SI-01`, `FR-SI-05`, `D11`)**: YouTube URLs fail immediately with `"No transcript available for this video"`; unreachable/403/`< 10`-word HTML fails with `"Unable to extract content from URL"`; Web PDF URLs auto-route to the PDF parser; overlapping re-sync fails with `"Sync already in progress"` with no queued follow-up; Drive revocation under shared transaction lock fails with `DelegatedAccessDenied` without service-account fallback and keeps prior `Ready` chunks intact.
- **Explicit Scope, Snapshots & Deselected/Deleted Hygiene (`C-02`, `C-03`, `FR-SI-05`, `FR-ST-09`, `NFR-EVAL-04`)**: Empty scope is rejected (`EmptyScope`); no server `"All Ready sources"` fallback exists. Mindmap, Data Table, Code Execution, and Drilldown capture `(source_id, revision)` at submission and fail without publishing stale output if any captured source changes or is deleted mid-flight. Deleted sources invalidate retrieval (`0 ms`), historical chat answers, Source Guides, charts (`410 Gone`), media streams, and Studio exports immediately; replaced revisions mark old citations `updated` (`"Source updated"`) and exclude those turns from new prompts. Mindmap drilldown verifies node/parent revisions against current `S_aktiv` and never auto-restores deselected sources.
- **Code Execution Sandbox Isolation, Timeouts, SVG & Marker Safety (`FR-GC-08`, `D20`, `NFR-SEC-02`)**: Zero network access; `<= 15.0 s` execution timeout and `1.5 GB` OOM terminate with `0` retries; `1` retry allowed only on code exception; deletion polls provider to terminal state within `5.0 s` or remains in `code_execution_sandboxes` for reconciliation; `neutralizeMarkers()` blocks forged `[[n]]`/`(Computed)` pills; SVG validation decodes XML character references and rejects external URLs, XML comments/child elements in styles, CSS comments, and CDATA.
- **Data Table Export Precision & Formula Sanitization (`FR-ST-18`)**: Plain finite decimals (`<= 15` significant digits, no leading zeroes, exact round trip up to `30` fractional places) export as XLSX numbers (entity columns stay text); `[Conflict]` arrays preserve quotes/newlines/separators with per-alternative citation columns; formula prefixes `=`, `+`, `-`, `@` (including whitespace/control bypasses) are escaped across values and headers with zero formulas/macros/external links.
- **Context-Cache Expiry & Restart Fencing (`NFR-PERF-01`, `D16`)**: `CachedFullContext` requires explicit positive finite TTL + `expires_at`, invalidates immediately on source/auth change, and never reattaches orphan provider handles after restart. At API startup before listening (`D16`), interrupted `Queued`/`Running` Studio jobs reconcile cleanly (`GenerationError`) while preserving exclusions for leased durable worker jobs, and `code_execution_sandboxes` / `source_publication_events` reconcile safely.
- **Foreign Notebook Authorization & Log Redaction (`FR-WM-04`, `FR-PL-01`, `NFR-SEC-01`)**: Foreign notebooks return `403` before body validation/upload; malformed IDs return `404`; logs and error envelopes contain zero source text, executed code stdout, custom prompts, or model output.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (`FR-SI-01`, `FR-WM-07`, `C-01`)**: *(Event-driven)* When the owner uploads a `.docx` or `.pptx` file (`<= 200,000,000` bytes, `<= 500,000` extracted words, ZIP archive size budgets verified), the system MUST atomically reserve a source slot and extract document/slide text, tables, speaker notes, and embedded visual descriptions into `C-01` `UnifiedDocumentChunk` records with `page_span` locators pointing into LibreOffice PDF pages (after OOXML sanitization when `everlast-render` is configured) or deterministic native OOXML pagination.
- **FR-002 (`FR-SI-01`, `FR-PL-01`, `FR-PL-02`, `D11`)**: *(Event-driven)* When the owner connects Google Drive or imports a Google Docs/Slides link or picked file ID, the system MUST authenticate via the first-party start-ticket redirect (`POST …/authorize` returns a start URL and a single-use ticket → the configured frontend origin submits the ticket in a form POST → API validates the origin, sets the HttpOnly nonce cookie and creates PKCE `drive.readonly` state before redirecting to Google → callback stores the Secret Manager refresh token and redirects to the frontend origin), import via the owner's delegated token only (never a service account fallback), support optional Google Picker (`GOOGLE_PICKER_API_KEY`/`GOOGLE_PICKER_APP_ID`), preserve the external document ID, and record speaker notes and `C-01` `page_span` locators.
- **FR-003 (`FR-SI-01`, `NFR-SEC-02`)**: *(Event-driven)* When the owner submits a Web URL (`http`/`https`), the system MUST enforce SSRF checks on resolved IPs before every connection and redirect (always blocking loopback, metadata, link-local, and equivalent IPv4-mapped IPv6; denying private/ULA ranges unless explicitly allowed for the Owner via `WEB_PRIVATE_NETWORKS`/`WEB_PRIVATE_HOSTS`), complete fetch within a `60 s` wall-clock deadline, route PDF URLs to the PDF parser, extract sanitized `section:nth-of-type(n)` (`dom_path`) sections via Readability, fail blocked destinations with `"This URL points to a network destination that cannot be imported"` (`DestinationBlocked`), and fail HTTP 403/unreachable/`< 10`-word pages with `"Unable to extract content from URL"`.
- **FR-004 (`FR-SI-01`, `C-01`, `Gate v3.0 #1`)**: *(Event-driven)* When the owner uploads an audio file (`.mp3`, `.wav`, `.m4a`, `<= 200,000,000` bytes) or submits an accessible non-YouTube Video URL with captions (`WebVTT` or `<track>`, entity-decoded plain text) or media stream, the system MUST transcribe/parse into sentence-aligned `C-01` `time_span` (`start_ms`, `end_ms`) chunks (ASR segments `<= 40` words / `30 s`; chunks `<= 120` tokens / `60 s`), expose derived `display_time: "mm:ss"` in view DTOs outside the strict `C-01` locator, and fail YouTube or captionless/streamless video URLs with `"No transcript available for this video"`.
- **FR-005 (`FR-SI-01`, `NFR-SEC-02`)**: *(Ubiquitous)* Before any ingested web, Office, Drive, or media content transitions to `Ready` or enters `C-02`, the system MUST pass safety/prompt-injection screening (`NFR-SEC-02`), failing closed with `"Content was blocked by safety screening"` when screening detects risk, times out, or is unavailable in non-local environments.
- **FR-006 (`FR-SI-01`, `FR-SI-04`, `FR-GC-03`, `FR-PL-01`)**: *(Event-driven)* When the user opens an audio/video source or clicks citation `[n]` pointing to a `time_span` chunk, the Source Inspector MUST highlight the transcript segment, seek the media player (or update `#t=` on captions-only video links) to `start_ms`, and stream `/media/{capability}` (`30 min` TTL) with `Cache-Control: private, no-store`, frontend-origin `Cross-Origin-Resource-Policy`, and pre/post-read ownership, `Ready`, and revision rechecks on every full and `Range` request.
- **FR-007 (`FR-SI-05`, `FR-WM-02`, `FR-WM-07`, `D15`)**: *(Event-driven)* When the owner renames (`1–200` trimmed Unicode code points) or deletes a source, the system MUST update `Source.title` everywhere on rename, or atomically delete the source, its `C-01` chunks, canonical `source_pages`, media capabilities, and dependent `chart_artifacts` on removal (`0 ms` retrieval staleness, freeing the quota slot, updating `ready_source_count` and `updated_at`, and hiding dependent historical chat/artifacts).
- **FR-008 (`FR-SI-05`, `FR-SI-02`, `FR-GC-03`, `D11`, `D16`)**: *(Event-driven)* When the owner clicks `"Re-sync"` on a Web URL or Google Drive source or a verified `POST /webhooks/google-drive` event arrives (with `files.watch` channels created when `DRIVE_WEBHOOK_ADDRESS` is set), the system MUST fetch, validate, and screen the replacement, verify Drive delegation under a shared transaction lock (`DelegatedAccessDenied` if revoked), atomically swap `C-01` chunks with fresh IDs (or update only `last_synced_at` if normalized bytes match), enqueue a durable `source_publication_events` Source Guide invalidation/regeneration (`D16`), keep the prior `Ready` revision intact on any failure, reject overlapping distinct requests with `"Sync already in progress"` (no queued follow-up), and mark historical citations to replaced revisions `updated` (`"Source updated"`, saved snippet, opens current source at top, excluded from new prompts).
- **FR-009 (`FR-GC-08`, `D18`, `D19`, `D20`, `D24`/`DEV-07`, `Gate v3.0 #2`)**: *(Event-driven)* When a quantitative, statistical, aggregation, or plotting chat query has unambiguous statistical intent (asking a clarifying `'clarification'` turn without running code first when ambiguous), the system MUST admit a single-flight per-notebook execution in the managed Agent Platform sandbox (`2 vCPU`, `1.5 GB RAM`, zero network, `<= 100 MB` I/O, `C-02` copies, `15.0 s` app deadline), emit `"Running code…"` within `<= 10.0 s` P95 (`DEV-07`, not an answer token), allow at most `1` automatic retry on code exception (`0` retries on timeout/OOM), bound sandbox deletion polling to `5.0 s` with `code_execution_sandboxes` cleanup tracking, and discard late/failed artifacts without fabricating numbers.
- **FR-010 (`FR-GC-08`, `FR-GC-02`, `FR-PL-01`, `FR-NM-02`)**: *(Ubiquitous)* Completed code-execution responses MUST display exact `repr()` values labelled `Computed`, sanitized via `neutralizeMarkers()`, with validated `[n]` citations, an ordered `code_execution_trace` in `"View executed code"` identifying the final attempt and published outputs, XML/CSS-validated inline SVG or PNG charts served with `Cache-Control: private, no-store`, frontend-origin `Cross-Origin-Resource-Policy`, and `410 Gone` invalidation on source deletion / chat clear / notebook delete (plus abort of in-flight executions), and stripped traces/badges when saved as a note.
- **FR-011 (`FR-ST-08`, `C-02`, `C-03`, `D12`, `D13`, `Gate v3.0 #3`)**: *(Event-driven)* When the owner starts a `"Mind Map"` `C-03` Studio job with `|S_aktiv| >= 1`, the system MUST synthesize all original scoped chunks via `packages/studio` into a single-rooted acyclic hierarchical tree (`depth 2–5`, `15–120` nodes, node labels `<= 80` code points, initially expanded to depth `2`) and reject cyclic, orphan, duplicate-ID, or invalid-citation outputs (`InvalidMindmap`) before publication.
- **FR-012 (`FR-ST-09`, `C-02`, `D24`/`DEV-07`)**: *(State-driven)* While viewing a Mindmap, the frontend MUST provide pan, zoom, fit-to-screen, and `>`/`<` branch expand/collapse at `>= 30 fps` (`<= 33.3 ms` P95 frame interval, `DEV-07`) up to `120` nodes; clicking a node MUST verify node and parent supporting source revisions server-side against current `S_aktiv` before sending a grounded chat drilldown (or prompt the user to select supporting sources without auto-restoring selection or leaking deselected labels); clicking `"Export SVG"` or `"Export PNG"` MUST deliver an escaped full-bounds SVG or `2x` Canvas PNG after live authorization rechecks (`Cache-Control: private, no-store`).
- **FR-013 (`FR-ST-18`, `C-02`, `C-03`, `D12`, `D13`, `Gate v3.0 #3`)**: *(Event-driven)* When the owner starts a `"Data Table"` `C-03` Studio job (`0–2,000` trimmed code-point prompt, `|S_aktiv| >= 1`), the system MUST extract `2–25` logical columns and `1–500` rows across all original scoped chunks with per-cell `[n]` citations or `"N/A (Not in sources)"`, keep one row per item on conflicting values with `[Conflict]` JSON array encoding and ordered alternative citations, and fail without publishing any partial table (`TableLimitExceeded`) if `> 500` rows or `> 25` columns are required.
- **FR-014 (`FR-ST-18`, `NFR-SEC-02`)**: *(Event-driven)* When the user sorts or exports a Data Table (`"Export CSV"` RFC 4180 UTF-8-BOM or `"Export Excel (.xlsx)"` via ExcelJS with `Cache-Control: private, no-store` and live access recheck), the export MUST include `Row item`/`Row item citations`, adjacent citation columns for every logical value column, header citations, and a citation dictionary, serialize qualifying finite decimals (`<= 15` significant digits, no leading zeroes, exact round trip up to `30` fractional places) as numeric XLSX cells (entity columns as text), and sanitize `=`, `+`, `-`, `@` formula prefixes (including whitespace/control bypasses) with zero formulas, macros, or external links.
- **FR-015 (`NFR-PERF-01`, `C-02`, `C-03`, `D1`, `D12`, `D24`/`DEV-07`, `D27`/`DEV-09`, `Gate v3.0 #3`)**: *(Ubiquitous)* Hybrid retrieval chat and `C-02` MUST support `>= 100,000` active tokens across up to `300` sources without OOM, truncation, or deselected-source leakage (`NFR-EVAL-04 = 0`), while Studio execution MUST switch between `CachedFullContext` (explicit positive finite TTL + `expires_at`, process-local metadata, pre-use/pre-publish `C-02` rechecks, immediate invalidation, no orphan handle reattach) and bounded recursive `ChunkMapReduce` (all original chunks with retained citations) across the `99,999 / 100,000 / 100,001`-token boundary (`DEV-07`).
- **FR-016 (`NFR-PERF-01`, `NFR-EVAL-02`, `NFR-EVAL-04`, `D27`/`DEV-09`)**: *(Event-driven)* The local scale eval MUST pass against the NestJS API, `packages/db`, and `packages/studio` with deterministic model doubles on the `105,000`-token needle fixture (`40` active sources + deselected Source 41 decoy `"155.0 bar"` → `"142.8 bar"` cited to `chk_needle_77`, `NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`) and the `99,999 / 100,000 / 100,001`-token Studio boundary; live warm TTFT (`<= 10.0 s` P95, `N >= 5`, `D17`/`DEV-05`, `D24`/`DEV-07`) runs in Gate v4.5 (package 4.5.5) with retired private benchmark tooling omitted (`D27`).
- **FR-017 (`FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-04`, `NFR-SEC-01`, `NFR-SEC-02`)**: *(Ubiquitous)* All endpoints, views, database tables, and shared contracts of this slice MUST obey the NestJS global auth/ownership guards (`403` before validation/side effects), shared Standard Schema validation + single error envelope with distinct domain error codes, strict CORS, real-endpoint `FR-PL-01` media/chart headers, `@everlast-lm/contracts`-only Next.js workspace dependency via `src/lib/api/`, sanitized `NFR-SEC-01` logging, and an extended `pnpm type-proofs` suite (including at least one 4.5.4 type proof completing in `<= 5 min`).
- **FR-018 (`D16`, `C-03`)**: *(State-driven)* At single-instance API startup before listening (`D16`), interrupted Studio jobs, `source_publication_events`, and orphan `code_execution_sandboxes` cleanup records MUST reconcile durably without touching leased worker jobs or recreating deleted drafts.

### Key Entities *(include if feature involves data)*

- **Multimodal Source & Publication Events** (`FR-SI-01`, `FR-SI-05`, `C-01`, `D15`, `D16`): `Source` (`media_type` extended for `docx`, `pptx`, `google_doc`, `google_slides`, `web_url`, `video_url`, `audio`, `external_url`, `content_hash`, `last_synced_at`, `active_revision`), canonical `source_pages` (including `start_ms`/`end_ms` transcript segments and sanitized web sections), and `source_publication_events` for durable Source Guide invalidation/regeneration.
- **Delegated Drive State & Webhooks** (`FR-SI-01`, `FR-SI-05`, `D11`): `OAuthState` (single-use server row `oauth_states` paired with HttpOnly nonce cookie + PKCE), `DriveConnection` (owner-bound Secret Manager refresh token ref), and `DriveWebhookChannel` (channel ID + hashed token for `files.watch` verification).
- **Media Capability** (`FR-SI-01`, `FR-SI-04`, `FR-PL-01`): Short-lived (`30 min`) capability bound to `(user_id, notebook_id, source_id, revision)` checked before and after storage reads.
- **Code Execution & Chart Artifacts** (`FR-GC-08`, `D20`, `FR-PL-01`): `CodeExecution` (single-flight per-notebook admission), `CodeExecutionSandbox` (FK-free orphan cleanup ledger), `ChartArtifact` (candidate/published/invalidated PNG or validated SVG metadata), and `CodeExecutionTrace` (ordered execution attempts with `code`, `stdout`, `stderr`, `exit_code`, `artifacts`, final-attempt flag, and `'clarification'` message kind on `ChatMessage`).
- **Structured Studio Artifacts** (`FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `C-03` frozen): `StudioArtifact` rows for `plugin_type: 'mindmap'` (`root_node` acyclic tree) and `plugin_type: 'data_table'` (`columns`, `rows`, `[Conflict]` cells, citation dictionary) sharing the unified `Queued → Running → Completed | Failed | Cancelled` lifecycle in `packages/studio`.
- **ContextCacheEntry** (`NFR-PERF-01`, `D12`, `D24`/`DEV-07`): Process-local cache handle with explicit positive finite TTL, provider-confirmed `expires_at`, `(notebook_id, exact revisions, effective auth, language, model)` key, invalidated immediately on source/auth change and never reattached across restarts.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-SI-01`, `FR-SI-05`, `Gate v3.0 #1`)**: `100%` of ingested audio/video chunks carry valid `C-01` `time_span` (`start_ms`, `end_ms`) locators and derived `mm:ss` view metadata; Playwright verifies citation click-through seeking to `04:15` on `Interview.mp3`; source deletion achieves `0 ms` retrieval staleness on the immediate next turn; live 5-minute (`300,000 ms`) Audio ASR `<= 120.0 s` P95 (`DEV-07`, $N \ge 5$) runs in Gate v4.5 (package 4.5.5).
- **SC-002 (`FR-GC-08`, `FR-PL-01`, `Gate v3.0 #2`)**: `0` outbound network calls succeed from executed sandbox code; `100%` of ambiguous statistical prompts ask a clarification turn without running code; retry drawer shows ordered attempts with exact `repr()` `Computed` outputs; real chart and `/media/{capability}` endpoints return `Cache-Control: private, no-store`, frontend-origin `Cross-Origin-Resource-Policy`, and `410 Gone` / `403` after invalidation; live sandbox P95 (`<= 10.0 s` status / `<= 15.0 s` boot+exec, `DEV-07`, $N \ge 5$) runs in Gate v4.5 (package 4.5.5).
- **SC-003 (`FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `Gate v3.0 #3`)**: `100%` of generated Mindmap payloads pass single-rooted acyclic tree validation (and invalid cycles/orphans/citations are rejected); interactive pan/zoom/expand/collapse stays `<= 33.3 ms` P95 frame interval (`>= 30 fps`, `DEV-07`) up to `120` nodes; `100%` of exported `.csv` and `.xlsx` files pass RFC 4180 / ExcelJS parser validation with numeric preservation, adjacent citation columns, `[Conflict]` preservation, and formula-injection sanitization; `501`-row and `26`-column requests publish `0` partial tables; live Mindmap generation P95 (`<= 60.0 s`, `DEV-07`, $N \ge 5$) runs in Gate v4.5 (package 4.5.5).
- **SC-004 (`NFR-PERF-01`, `NFR-EVAL-02`, `NFR-EVAL-04`, `D27`/`DEV-09`, `Gate v3.0 #3`)**: The local scale eval passes on the `105,000`-token needle fixture (`40` active sources, deselected decoy Source 41 `"155.0 bar"` → `"142.8 bar"` cited to `chk_needle_77`) with `NFR-EVAL-02 = 1.0` and `NFR-EVAL-04 = 0`, and verifies `CachedFullContext` ↔ `ChunkMapReduce` switching at `99,999 / 100,000 / 100,001` tokens; live warm chat TTFT (`<= 10.0 s` P95, `DEV-07`, $N \ge 5$) runs in Gate v4.5 (package 4.5.5).
- **SC-005 (`FR-PL-01..03`, `CC-09`)**: All ported `v4.0-legacy` API, web, and eval suites plus kept `packages/db`, `packages/studio`, `packages/evals`, and `apps/worker` suites pass against the NestJS backend and Next.js frontend; `pnpm check:architecture` reports `0` violations with no new exceptions; `pnpm type-proofs` (including the new 4.5.4 type proof) passes in `<= 5 min`.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**: `D24`/`DEV-07` hobby-tier calibrated limits (`100,000` active tokens, `105,000`-token needle fixture, `99,999 / 100,000 / 100,001` Studio boundary, `<= 10.0 s` warm TTFT / sandbox `"Running code…"`, `<= 15.0 s` sandbox boot+exec, `<= 60.0 s` Mindmap generation, `<= 33.3 ms` / `>= 30 fps` Mindmap viewer, `<= 120.0 s` 5-min Audio ASR, $N \ge 5$ cohorts) apply and are not re-tightened. `D26`/`DEV-08` allows consistent NestJS/Next.js paths, status codes, DTO fields, error codes, and SQL table changes within v4.5. `D27`/`DEV-09` retires the private `NFR-PERF-01` benchmark infrastructure.
- **Out of Scope / Deferred**: Everything first delivered in v4.0 (flashcards, quizzes, infographics, slides, Learning Overviews — package 4.5.5); rebuilding the retired private `NFR-PERF-01` benchmark tooling (`D27`); live judged quality (`NFR-EVAL-01/03`) and live Gate v4.5 latency runs plus `dev` Cloud Run cut-over (package 4.5.5); installable PWA `FR-PL-04` (package 4.5.6); autonomous web/intranet discovery (`FR-SI-06`, `FR-SI-07`) and multi-user RBAC (`FR-WM-05/06`) in `v6.0`; `FR-INT-01` (`D5`/`DEV-03`); arbitrary runtime `pip install`, persistent sandbox network access, interactive Mindmap drag-and-drop re-parenting, `.mm`/`.xmind` export, and two-way spreadsheet formula editing.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: Preserves frozen `C-01` (existing `page_span`, `time_span`, `dom_path` union unchanged; `mm:ss` stays view metadata), `C-02` (sole source-read path for chat, code execution, Mindmaps, Data Tables, drilldowns, and context caching with submission-time snapshots and publication fencing), `C-03` (unchanged registry and lifecycle in `packages/studio`), `D11` (first-party start-ticket delegated Drive OAuth), `D12`, `D13`, `D15`, `D16` (single API instance with startup recovery), `D18`–`D20`, `FR-WM-07` atomic slot reservation across Office/Web/Drive/Audio/Video/re-sync, `NFR-SEC-01`, `NFR-SEC-02`, and `NFR-EVAL-02/04`.
- **Review relevance**: High. R1: `apps/api` MUST NOT import `apps/worker`; Studio plugins already live in `packages/studio`, and any shared multimodal ingestion, sync, Drive OAuth, media capability, or code-execution helpers needed by both `apps/api` and `apps/worker` must live behind explicit public exports in focused shared workspace packages rather than cross-app imports. R2: NestJS controllers own transport/guards/headers only; services own admission, snapshots, cancellation, and orchestration; `packages/db` owns SQL and transaction mechanics. R3: `pnpm check:architecture` and `pnpm check:architecture-artifacts` must pass with `0` violations and no new exceptions.
- **Unresolved ownership questions**: None at specification level; `/speckit-plan` will populate the concrete boundary inventory, composition roots (`apps/api`, `apps/worker`, `apps/render`), and package extraction paths (if any shared ingestion/sandbox module is extracted).
