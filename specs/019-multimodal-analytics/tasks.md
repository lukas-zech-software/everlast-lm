# Tasks: Multimodal Ingestion & Analytics (Package 4.5.4)

**Input**: Design documents from `specs/019-multimodal-analytics/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`)
**Package Source**: `spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `FR-PL-01..03`, `FR-SI-01` (Subset B), `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`, `FR-WM-04`, `FR-WM-07`, `FR-SI-02`, `FR-SI-04`, `FR-GC-01..03`, `FR-GC-06`, `NFR-SEC-01/02`, `NFR-EVAL-02/04`, `C-01`, `C-02`, `C-03` | **Release Gate**: `Gate v4.5` (Gate v3.0 local suites + 100k scale eval)

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (clarified 2026-12-12, 0 open markers), `research.md`, `data-model.md`, `contracts/`

**Tests**: MANDATORY (`CC-02`). Every user story phase places `### Tests` before `### Implementation`; ported `v4.0-legacy` suites and boundary tests are written and verified failing (`Red`) before implementation (`Green → Refactor`). Qualify task IDs as `specs/019-multimodal-analytics T001`.

---

## Phase 1: Setup (Shared Prerequisites & Package Scaffolding)

- [x] T001 Verify prerequisites (`4.5.1`–`4.5.3` on `release/v4.5`, frozen `C-01..C-03`, `@everlast-lm/studio` exports) and install workspace dependencies (`FR-PL-01`, `C-03`) in `package.json`
- [x] T002 Add `"exceljs": "4.4.0"` to backend dependencies and refresh lockfile (`FR-ST-18`, `CC-08`) in `apps/api/package.json`

---

## Phase 2: Foundational (Migration, Contracts, DB Repositories & DI Tokens)

**⚠️ CRITICAL**: Must complete before User Stories 1–7 start.

- [x] T003 Write failing contract tests for new 4.5.4 error codes (`OperationNotFound`, `ConnectionNotFound`, `DestinationBlocked`, `InvalidOAuthTicket`, `ChartArtifactGone`, `ChartArtifactNotFound`, `StudioDrilldownUnsupported`), Drive connection DTOs, source sync/rename/import contracts, and extended Studio manifest endpoints (`FR-PL-01/03`, `FR-SI-01/05`, `FR-ST-08/09/18`) in `packages/contracts/test/package-v4-5-4.test.ts`
- [x] T004 [P] Add `0017_v45_oauth_start_tickets.sql` (`oauth_start_tickets`) and regenerate Kysely types (`pnpm db:types`) (`FR-SI-01`, `D11`, `FR-PL-03`) in `packages/db/migrations/0017_v45_oauth_start_tickets.sql`
- [x] T005 [P] Add `connections.ts`, extend `errors.ts`, `sources.ts`, `studio.ts`, `chat.ts`, `endpoints.ts`, and `index.ts` in shared contracts without altering `C-01..C-03` (`FR-PL-01/03`, `FR-SI-01/05`, `FR-ST-08/09/18`) in `packages/contracts/src/endpoints.ts`
- [x] T006 Write failing integration tests for Kysely `oauth_start_tickets` single-use consumption, `delegated_connections`, and source rename/delete locking (`FR-SI-01/05`, `D11`, `FR-WM-07`, `FR-PL-03`) in `packages/db/test/oauth-tickets.integration.test.ts`
- [x] T007 Implement typed Kysely repositories and mappers (`oauth-ticket-repository.ts`, `connections-repository.ts`, extended `source-repository.ts` / `source-mappers.ts`) preserving `owner → notebook → source` locks (`FR-SI-01/05`, `D11`, `FR-PL-03`, `CC-09`) in `packages/db/src/connections/oauth-ticket-repository.ts`
- [x] T008 Add NestJS cloud/model DI tokens (`CODE_EXECUTION_SANDBOX`, `CODE_EXECUTION_MODEL`, `DRIVE_OAUTH_CLIENT`, `MINDMAP_MODEL`, `DATA_TABLE_MODEL`) and `PendingMultimodalRoute` tracking in `endpoint-types.test.ts` (`FR-PL-01`, `FR-PL-03`, `CC-09`) in `apps/api/src/cloud/tokens.ts`

**Checkpoint**: `pnpm db:types:check`, `pnpm test:contract`, and `packages/db` integration tests pass; `apps/api` compiles cleanly.

---

## Phase 3: User Story 1 - Multimodal Ingestion: Office, Delegated Drive, Web, Video & Audio (Priority: P1)

**Goal**: Deliver Subset B upload/import (`.docx`, `.pptx`, Google Docs/Slides via first-party start-ticket OAuth + Picker, Web URLs with SSRF/Readability, Video URLs, Audio ASR), fail-closed screening, and authorized `/media/:capability` streaming with `FR-PL-01` headers (`Gate v3.0 #1`).

### Tests for User Story 1 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T010 [P] [US1] Port `v4.0-legacy` API tests (`office-import`, `web-import`, `media-content`, `video-player`, `multimodal-scope`) plus Drive start-ticket OAuth and `FR-PL-01` media header assertions (`FR-SI-01`, `FR-SI-04`, `FR-PL-01`, `D11`) in `apps/api/test/office-import.test.ts`
- [X] T011 [P] [US1] Port `v4.0-legacy` Web unit tests (`v3-sources`) and Playwright journeys (`office-import`, `web-import`, `drive-picker`, `media-citations`) (`FR-SI-01`, `FR-GC-03`, `FR-PL-02`, `Gate v3.0 #1`) in `apps/web/test/v3-sources.test.tsx`
- [X] T012 [P] [US1] Port `v4.0-legacy` deterministic multimodal eval suite (`C-01` `time_span` / `page_span` / `dom_path`, `NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`) in `packages/evals/test/multimodal-deterministic.eval.test.ts`

### Implementation for User Story 1

- [X] T013 [P] [US1] Implement `ConnectionsModule` (`connections.controller.ts`, `connections.service.ts`, `drive-oauth.port.ts`) for `authorize` → `start` (ticket consumption + `HttpOnly` nonce cookie) → `callback` → Picker identifiers → `revoke` (`FR-SI-01`, `FR-PL-01`, `D11`) in `apps/api/src/connections/connections.controller.ts` — *Done 2026-12-13*: the port is `DriveOAuthClient` in `cloud/tokens.ts`; the production Google adapter is `apps/api/src/cloud/google-drive-oauth.ts` (no `drive-oauth.port.ts`).
- [X] T014 [P] [US1] Implement `MediaModule` (`media.controller.ts`, `media.service.ts`, `capability.ts`) serving `/media/:capability` with `Range` (`206`), pre/post-read ownership/Ready/revision checks, and `applyEmbeddableMediaHeaders` (`FR-SI-01`, `FR-SI-04`, `FR-PL-01`) in `apps/api/src/media/media.controller.ts`
- [X] T015 [US1] Extend `SourcesController`, `SourcesService`, and `SourceRepository` for Subset B uploads (`.docx`, `.pptx`, `.mp3`, `.wav`, `.m4a`), `POST …/sources/import` (`web`/`video`/`drive`), `GET …/operations/:operationId`, and `/media/:capability` player URLs in `inspectContent` (`FR-SI-01`, `FR-WM-07`, `C-01`) in `apps/api/src/sources/sources.service.ts`
- [X] T016 [US1] Wire `ConnectionsModule` and `MediaModule` into `AppModule` and extend `@everlast-lm/api/testing` overrides (`FR-PL-01`, `CC-09`) in `apps/api/src/app.module.ts`
- [X] T017 [US1] Extend `apps/web/src/lib/api/client.ts` and `apps/web/src/features/sources/` (`add-sources-dialog.tsx`, `source-inspector.tsx`, `sources-panel.tsx`, `drive-picker.ts`) for Website, YouTube, Office/Audio uploads, Drive start-ticket redirect + Picker, format icons, and timestamped audio/video player citation seek (`FR-SI-01`, `FR-SI-04`, `FR-PL-02`) in `apps/web/src/features/sources/add-sources-dialog.tsx`

**Checkpoint**: All US1 API, Web, Playwright, and `multimodal-deterministic.eval.test.ts` tests pass (`Green`).

---

## Phase 4: User Story 2 - Source CRUD (Rename, Delete) & Atomic Re-Synchronization (Priority: P1)

**Goal**: Deliver source rename (`1–200` code points), immediate `0 ms` deletion cleanup across retrieval/charts/media/guides, manual & Google Drive webhook re-sync (`"Sync already in progress"` concurrency fence), durable `source_publication_events` Guide triggers (`D16`), and `updated` citation status (`FR-SI-05`).

### Tests for User Story 2 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T020 [P] [US2] Port `v4.0-legacy` API tests (`source-sync.test.ts`, `source-guide-sync.test.ts`) covering rename `200`/`201` code-point limits, `0 ms` deletion staleness, atomic re-sync & rollback, overlapping `"Sync already in progress"`, Drive webhook verification, revoked Drive lock, and `updated` citations (`FR-SI-05`, `FR-SI-02`, `FR-GC-03`) in `apps/api/test/source-sync.test.ts`
- [X] T021 [P] [US2] Port `v4.0-legacy` Playwright journey (`source-management.spec.ts`) for Left Panel rename, delete confirmation, Re-sync trigger, and `updated` citation toast/UI (`FR-SI-05`, `FR-PL-02`) in `apps/web/test/e2e/source-management.spec.ts`

### Implementation for User Story 2

- [X] T022 [US2] Implement `PATCH …/sources/:sourceId` (rename), `DELETE …/sources/:sourceId` (atomic deletion + chart/execution invalidation hook + `updated_at`), and `POST …/sources/:sourceId/sync` in `SourcesController`/`SourcesService` (`FR-SI-05`, `FR-WM-02`, `FR-WM-07`, `D15`) in `apps/api/src/sources/sources.controller.ts`
- [X] T023 [P] [US2] Implement `DriveWebhookController` (`POST /webhooks/google-drive` verifying `X-Goog-Channel-ID` + token hash) and `ReadyWatcherService` draining durable `source_publication_events` (`FR-SI-05`, `FR-SI-02`, `D11`, `D16`) in `apps/api/src/connections/drive-webhook.controller.ts`
- [X] T024 [P] [US2] Ensure chat history citation hydration marks replaced revisions `updated` (`"Source updated"`) and excludes them from new prompt history (`FR-SI-05`, `FR-GC-03`) in `apps/api/src/chat/chat.service.ts`
- [X] T025 [US2] Add Left Panel `⋮` menu (`rename`, `delete`, `re-sync` on `web`/`drive`), `"Syncing..."` badge, and `"Source updated"` citation tooltip in `apps/web` (`FR-SI-05`, `FR-PL-02`) in `apps/web/src/features/sources/sources-panel.tsx`

**Checkpoint**: All US2 API, DB, Guide-sync, and Playwright source-management suites pass (`Green`).

---

## Phase 5: User Story 3 - Quantitative Code Execution Sandbox & Chart Media Delivery (Priority: P1)

**Goal**: Deliver isolated Python code execution (`FR-GC-08`, `D18`–`D20`) in Grounded Chat with clarification turns, `"Running code…"` status, max `1` exception retry, ordered `"View executed code"` trace, `Computed` exact `repr()` values, and real PNG/SVG chart delivery with `applyEmbeddableMediaHeaders` and `410 Gone` invalidation (`Gate v3.0 #2`).

### Tests for User Story 3 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T030 [P] [US3] Port `v4.0-legacy` API code-execution & chart tests (`code-execution*.test.ts`, `code-execution-runtime.integration.test.ts`, `chat-charts.test.ts` — excluding `D27`-retired collector tests) asserting `FR-PL-01` chart headers and `410 Gone` invalidation (`FR-GC-08`, `FR-PL-01`, `D18`–`D20`, `Gate v3.0 #2`) in `apps/api/test/code-execution.test.ts`
- [X] T031 [P] [US3] Port `v4.0-legacy` Web tests (`code-execution.test.tsx`, `code-execution-retry.test.tsx`) and Playwright specs (`code-execution.spec.ts`, `code-execution-history.spec.ts`) (`FR-GC-08`, `FR-PL-02`) in `apps/web/test/code-execution.test.tsx`
- [x] T032 [P] [US3] Port `v4.0-legacy` deterministic code-execution eval (`code-execution.eval.test.ts`) verifying `NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`, and `Computed` provenance (`FR-GC-08`, `NFR-EVAL-02/04`) in `packages/evals/test/code-execution.eval.test.ts`

### Implementation for User Story 3

- [x] T033 [US3] Port `controller.ts`, `manifest.ts`, `output.ts`, `reconcile.ts`, and `runtime.ts` into `apps/api/src/chat/execution/` with NestJS DI tokens (`CODE_EXECUTION_SANDBOX`, `CODE_EXECUTION_MODEL`), `15.0 s` deadline, `5.0 s` bounded destroy polling, `neutralizeMarkers()`, and SVG sanitization (`FR-GC-08`, `D18`–`D20`, `NFR-SEC-02`) in `apps/api/src/chat/execution/controller.ts`
- [x] T034 [US3] Integrate code execution, clarification turns, abort on clear/delete (`abortNotebook`), and `code-execution.reconcile` startup sweep into `ChatService`, `ChatModule`, and `LifecycleModule`, plus strip traces/badges in `NotesService` (`FR-GC-08`, `FR-NM-02`, `D16`) in `apps/api/src/chat/chat.service.ts`
- [x] T035 [P] [US3] Implement `ChartsController` (`GET /api/notebooks/:notebookId/chat/messages/:messageId/charts/:artifactId`) enforcing `AuthGuard` + `NotebookOwnershipGuard`, `published` check (`410 ChartArtifactGone`), provenance recheck, and `applyEmbeddableMediaHeaders` (`FR-GC-08`, `FR-PL-01`) in `apps/api/src/chat/charts.controller.ts`
- [x] T036 [US3] Implement Next.js `"Running code…"` status, `Computed` badges, inline chart + download + `chart-unavailable` placeholder, and ordered `"View executed code"` drawer in `apps/web/src/features/chat/` (`FR-GC-08`, `FR-PL-02`) in `apps/web/src/features/chat/code-execution.tsx`

**Checkpoint**: All US3 API, integration, Web, Playwright, and `code-execution.eval.test.ts` suites pass (`Green`).

---

## Phase 6: User Story 4 - Automatic Mindmap Generation, Canvas Drilldown & PNG/SVG Export (Priority: P1)

**Goal**: Expose `@everlast-lm/studio`'s `mindmap` plugin via NestJS and Next.js with acyclic tree validation, interactive SVG pan/zoom/expand/collapse (`>= 30 fps` / `<= 33.3 ms` P95 per `DEV-07`), server-verified drilldown strictly within `S_aktiv`, and `.svg` / `2x` `.png` export (`Gate v3.0 #3`).

### Tests for User Story 4 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T040 [P] [US4] Port `v4.0-legacy` Mindmap API tests (`studio-structure.test.ts`, `studio-structure-startup.test.ts`, `studio-drilldown.test.ts`, `studio-map-export.test.ts`, `studio-pr161-list.test.ts`, `studio-runtime.integration.test.ts`) (`FR-ST-08`, `FR-ST-09`, `C-02`, `C-03`, `Gate v3.0 #3`) in `apps/api/test/studio-structure.test.ts`
- [X] T041 [P] [US4] Port `v4.0-legacy` Web Mindmap tests (`studio-mindmap.test.tsx`, `mindmap-viewer.test.tsx`, `mindmap-performance.test.tsx`) and Playwright specs (`studio-mindmap.spec.ts`, `studio-mindmap-export.spec.ts`) (`FR-ST-08`, `FR-ST-09`, `FR-PL-02`, `DEV-07`) in `apps/web/test/mindmap-viewer.test.tsx`

### Implementation for User Story 4

- [x] T042 [US4] Wire `mindmap` plugin (`MINDMAP_MODEL`) into `studio-runtime.ts` / `StudioModule` and accept `plugin_type: "mindmap"` in `StudioService.create` while preserving `D16` startup sweep exclusions (`FR-ST-08`, `C-03`, `D16`) in `apps/api/src/studio/studio-runtime.ts`
- [x] T043 [P] [US4] Port `drilldown.ts` (server-verified node + parent revisions against `S_aktiv`, routed via `ChatService.runPreparedTurn`) and `map-export.ts` (escaped full-bounds SVG scene, live access recheck, `private, no-store`) and add controller routes in `StudioController` (`FR-ST-09`, `C-02`, `NFR-SEC-02`) in `apps/api/src/studio/drilldown.ts`
- [X] T044 [US4] Implement Mindmap Studio tile, `mindmap-layout.ts`, interactive SVG `mindmap-viewer.tsx` (pan/zoom/fit/`>`-`<` expand, `>= 30 fps` `DEV-07`, `select-sources-prompt` on deselected drilldown, SVG & `2x` Canvas PNG download) in `apps/web/src/features/studio/` (`FR-ST-08`, `FR-ST-09`, `FR-PL-02`) in `apps/web/src/features/studio/mindmap-viewer.tsx`

**Checkpoint**: All US4 API, Studio, Web, and Playwright Mindmap/export/performance suites pass (`Green`).

---

## Phase 7: User Story 5 - Studio: Structured Data Tables & CSV/XLSX Export (Priority: P1)

**Goal**: Expose `@everlast-lm/studio`'s `data_table` plugin via NestJS and Next.js with `2–25` columns, `1–500` rows, `501`-row/`26`-col rejection (`TableLimitExceeded`), single-row `[Conflict]` preservation, sortable UI table, and ExcelJS `.xlsx` + RFC 4180 `.csv` export with numeric precision, citation columns, and formula-injection sanitization (`Gate v3.0 #3`).

### Tests for User Story 5 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T050 [P] [US5] Port `v4.0-legacy` Data Table API tests (`studio-table.test.ts`, `studio-table-export.test.ts`, `studio-table-export-numeric.test.ts`) (`FR-ST-18`, `C-03`, `NFR-SEC-02`, `Gate v3.0 #3`) in `apps/api/test/studio-table.test.ts`
- [X] T051 [P] [US5] Port `v4.0-legacy` Web Data Table unit test (`studio-table.test.tsx`) and Playwright spec (`studio-table.spec.ts`) (`FR-ST-18`, `FR-PL-02`) in `apps/web/test/studio-table.test.tsx`

### Implementation for User Story 5

- [x] T052 [US5] Wire `data_table` plugin (`DATA_TABLE_MODEL`) into `studio-runtime.ts` / `StudioModule` and accept `plugin_type: "data_table"` (`focus_prompt` `0–2,000` code points, `schema_id`) in `StudioService.create` (`FR-ST-18`, `C-03`) in `apps/api/src/studio/studio.service.ts`
- [x] T053 [P] [US5] Port `table-export.ts` (ExcelJS OOXML `.xlsx` + RFC 4180 UTF-8-BOM `.csv`, `Row item` + adjacent citation columns, header-citation record, citation dictionary, `[Conflict]` arrays, numeric decimal scale preservation `<= 15` sig digits / `<= 30` decimals, formula sanitization) and add `POST …/export-table` in `StudioController` (`FR-ST-18`, `FR-PL-01`, `NFR-SEC-02`) in `apps/api/src/studio/table-export.ts`
- [X] T054 [US5] Implement Data Table tile/modal (`0–2,000` prompt), sortable `table-viewer.tsx` (cell citations, `"N/A (Not in sources)"`, `[Conflict]` pills, CSV & XLSX downloads), and `exportDataTable` client helper (`FR-ST-18`, `FR-PL-02`) in `apps/web/src/features/studio/table-viewer.tsx`

**Checkpoint**: All US5 API, Web, and Playwright Data Table & CSV/XLSX export suites pass (`Green`).

---

## Phase 8: User Story 6 - Long-Context Scaling & Local 100k Scale Eval (Priority: P1)

**Goal**: Verify `>= 100,000` active tokens across `40` active sources (`105,000`-token needle fixture, deselected Source 41 `"155.0 bar"` decoy, `NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`) and Studio `CachedFullContext` ↔ `ChunkMapReduce` switching at `99,999 / 100,000 / 100,001` tokens against the NestJS API (`D24`/`DEV-07`, `D27`/`DEV-09`, `Gate v3.0 #3`).

### Tests for User Story 6 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T060 [P] [US6] Port `v4.0-legacy` API scale tests (`chat-scale.test.ts`, `studio-scale-api.integration.test.ts`) (`NFR-PERF-01`, `C-02`, `C-03`, `D24`/`DEV-07`, `D27`) in `apps/api/test/chat-scale.test.ts` — *Done 2026-12-13*: `studio-scale-api.integration.test.ts` covers the 99,999/100,000/100,001 boundary; legacy `chat-scale.test.ts` only tests the `D27`-retired private recorder and is not ported.
- [X] T061 [P] [US6] Port `v4.0-legacy` Playwright scale specs (`chat-scale.spec.ts`, `studio-scale.spec.ts`) (`NFR-PERF-01`, `FR-PL-02`, `D27`) in `apps/web/test/e2e/chat-scale.spec.ts`
- [X] T062 [P] [US6] Port `v4.0-legacy` local 100k scale eval (`v3-scale-runner.test.ts`, `v3-scale.eval.test.ts` targeting `@everlast-lm/api/testing`, without any `D27`-retired private benchmark plumbing) (`NFR-PERF-01`, `NFR-EVAL-02/04`, `D27`/`DEV-09`) in `packages/evals/test/v3-scale.eval.test.ts` — *Done 2026-12-13*: fixture checks ported, 105k needle run added; legacy `v3-scale-runner.test.ts` drives the `D27`-retired private benchmark client and is not ported.

### Implementation for User Story 6

- [X] T063 [US6] Port `packages/evals/src/v3-scale-runner.ts` onto `@everlast-lm/api/testing` (`createTestApp`), verify `ChatService` + `StudioService` (`CachedFullContext` finite TTL/invalidation/no orphan reattach vs `ChunkMapReduce` at `99,999`/`100,000`/`100,001`) satisfy the `105,000`-token needle & zero-leakage scale eval (`NFR-PERF-01`, `D12`, `D24`/`DEV-07`, `D27`/`DEV-09`) in `packages/evals/src/v3-scale-runner.ts` — *Done 2026-12-13*: no runner restored (`D27`); the missing work was wiring the `CachedFullContext` runtime into the inline Studio runner (`apps/api/src/studio/scoped-context.ts`).

**Checkpoint**: `v3-scale.eval.test.ts`, `chat-scale.test.ts`, `studio-scale-api.integration.test.ts`, and Playwright scale specs pass (`Green`).

---

## Phase 9: User Story 7 - Platform Parity, Real Media/Chart Security & Type-Propagation Proof (Priority: P2)

**Goal**: Close every manifest route in `apps/api/test/endpoint-types.test.ts` (`PendingMultimodalRoute = never`) and `module-coverage.test.ts`, add `P10` & `P11` type-propagation proofs (`<= 300 s`), and verify `FR-PL-01..03` across all 4.5.4 modules.

### Tests for User Story 7 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T070 [P] [US7] Extend `endpoint-types.test.ts` (assert `PendingMultimodalRoute = never` and every 4.5.4 `ENDPOINTS` controller return type), `module-coverage.test.ts` (`ConnectionsModule`, `MediaModule`), and real media/chart `FR-PL-01` header assertions (`FR-PL-01`, `FR-PL-03`) in `apps/api/test/endpoint-types.test.ts`
- [X] T071 [P] [US7] Update `scripts/test/type-proofs.test.mjs` to cover proofs `P0`–`P11` (`FR-PL-03`, `CC-02`) in `scripts/test/type-proofs.test.mjs`

### Implementation for User Story 7

- [X] T072 [US7] Author `P10-oauth-ticket-column-rename.patch` and `P11-mindmap-export-format-variant.patch`, register `P10`–`P11` in `scripts/type-proofs.mjs`, and verify `apps/web` keeps `@everlast-lm/contracts` as its only workspace dependency (`FR-PL-02`, `FR-PL-03`) in `scripts/type-proofs.mjs`

**Checkpoint**: `pnpm test:scripts`, `pnpm test:unit`, `pnpm test:web`, and `pnpm type-proofs` (`P0`–`P11` in `<= 300 s`) pass (`Green`).

---

## Phase 10: Polish, Eval Gates, Convergence & Upstream Flow-Back (`CC-01`, `CC-09`, `Gate v4.5`)

- [X] T080 Extend `scripts/serve-api.mjs` with deterministic v3 doubles (multimodal import/ASR/Drive/web, code execution sandbox + charts, Mindmaps, Data Tables, 100k scale) and build `@everlast-lm/api` for Playwright (`FR-PL-01`, `Gate v3.0`) in `scripts/serve-api.mjs`
- [X] T081 [P] Format, lint, and verify `CC-09` boundaries on the integrated diff (`pnpm format:check`, `pnpm lint`, `pnpm test:architecture`, `pnpm check:architecture`, `node scripts/check-architecture-artifacts.mjs --base-ref origin/release/v4.5`) (`CC-09`) in `specs/019-multimodal-analytics/plan.md`
- [X] T082 Run full local Package 4.5.4 verification suite (`check:specs`, `check:kpi-sanity --include-specs`, `db:types:check`, `typecheck`, `test:contract`, `test:scripts`, `test:unit`, `test:web`, `test:integration`, `eval:deterministic`, `test:e2e`, `type-proofs`) (`Gate v4.5`, `CC-01`..`CC-09`) in `specs/019-multimodal-analytics/quickstart.md` — *Done 2026-12-13*: all pass (1520 tests, 4 skipped; 66 Playwright; 12 type proofs on a temporary snapshot of the uncommitted tree).
- [X] T083 Synchronize any implementation discoveries/refinements back into `spec.md`, `plan.md`, and `spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md` (`CC-01`) in `spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md`

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2**: Setup & `0017` migration + contracts + DI tokens block all User Stories.
- **US1 (`FR-SI-01`) → US2 (`FR-SI-05`)**: US2 source sync/rename/delete builds on US1 `SourcesService` + `ConnectionsModule`.
- **US3 (`FR-GC-08`), US4 (`FR-ST-08/09`), US5 (`FR-ST-18`)**: Independent once Phase 2 and US1/US2 source hooks (`deleteSource` chart invalidation) exist.
- **US6 (`NFR-PERF-01`)**: Runs after US3–US5 chat/Studio endpoints are wired.
- **US7 (`FR-PL-01..03`) & Phase 10**: Finalize `endpoint-types`, `P10`–`P11` proofs, Playwright E2E server, and full gate clearance.

## Architecture Task Coverage (mandatory; CC-09)

- All tasks preserve `C-01..C-03` frozen schemas, `C-02` snapshots, atomic quotas (`FR-WM-07`), `D16` single-API-instance sweeps, `applyEmbeddableMediaHeaders` on real media/chart endpoints, and zero `apps/api` → `apps/worker` production imports.
- Boundary inventory ownership in `plan.md` maps every new module (`ConnectionsModule`, `MediaModule`, `chat/execution`, `ChartsController`, `StudioModule` extensions) and verifies `pnpm check:architecture` + `pnpm check:architecture-artifacts` with `0` exceptions on the final diff (T081).

## Phase 11: Convergence

- [X] T084 Port the missing non-report cases of `v4.0-legacy` `studio-runtime.integration.test.ts` into `apps/api/test/studio-runtime.integration.test.ts`: a Studio job receives all chunks of two sources (> 200 in total, > 200 in the first) in order through the API's inline runner and `scoped-context.ts`; the Vertex report adapter is wired only when Vertex is configured; an unsupported report-suggestion language is rejected and starts no guide, per SC-005, US4/AC1, D12 (partial)
- [X] T085 Port the dropped case "refuses unsupported and foreign-citation drafts without publishing stripped content" into `packages/evals/test/v3-scale.eval.test.ts` per SC-005, NFR-EVAL-02 (partial)
- [X] T086 Restore the lost viewer assertions (AI-generated badge shown, no convert-to-source action for a mindmap) in `apps/web/test/studio-mindmap.test.tsx` per FR-ST-08, DEV-08 (partial)
- [X] T087 Record in the Legacy Test Port Plan of `plan.md` why the two `code-execution-scope` profiling cases and the legacy `studio-scale-api` forty-Guide full-quota stress run (its `scripts/eval-v3-context.mjs` is not on this stack) are not rebuilt, or restore their coverage, per SC-005, D27 (partial)
- [X] T088 Align `contracts/web-ui.md` with the `v4.0-legacy` selectors the code uses, add `GET …/sources/:sourceId/media` (`getSourceMediaUrl`) to `contracts/http-api.md`, and correct `plan.md`'s claim that `deleteSource` aborts in-flight executions (FR card: only clear-chat and notebook deletion do) per CC-01 (contradicts)
- [X] T089 Amend the delegated Drive deployment duty in the package 4.5.5 card: the worker also needs `DELEGATED_OAUTH_CLIENT_SECRET`, and `infra` defines no secret for it, per D11, CC-01 (partial)
- [X] T090 Reject a tab in the Drive `return_to` path (the URL parser drops it, so `/<tab>/host` left the origin): failing case first in `packages/contracts/test/package-v4-5-4.test.ts`, then `packages/contracts/src/connections.ts`, per FR-SI-01, NFR-SEC-02, CC-02
