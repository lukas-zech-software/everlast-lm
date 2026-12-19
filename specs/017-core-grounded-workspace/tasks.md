---
description: "Task list for package 4.5.2 — Core Grounded Workspace"
---

# Tasks: Core Grounded Workspace (Package 4.5.2)

**Input**: Design documents from `specs/017-core-grounded-workspace/` ([spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/http-api.md))
**Package Source**: [`spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md`](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md) + [`spec/requirements/README.md`](../../spec/requirements/README.md)
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-SI-01` (subset A), `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01`, `FR-WM-07`, `FR-WM-04`, `NFR-SEC-01`, `NFR-EVAL-01..04`, `C-01..C-03` | **Release Gate**: `Gate v4.5` (Gate v1.0 local suites)

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (0 clarification markers), `research.md`, `data-model.md`, `contracts/`

**Tests**: MANDATORY (`CC-02`). Ported `v4.0-legacy` tests and new spec-derived tests precede the code they cover and must be observed failing (`Red`) first. A ported test may change only in paths, field names, status codes, error codes, and the harness swap (`DEV-08`); each ported file records its changes in its header comment.

**Task references**: qualify as `[017-core-grounded-workspace] T001` in commits and hand-offs.

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path.ts`

---

## Phase 1: Setup (Package Dependencies, Build Order & Harness Wiring)

**Purpose**: Wire dependencies (`@google/adk`, `@google/genai`, `zod` in `apps/api`; `@everlast-lm/api` devDependency in `packages/evals`), ensure `@everlast-lm/api` builds before typecheck/lint/evals, and extend CSP `connect-src` for signed uploads.

- [x] T001 Verify prerequisites: branch `017-core-grounded-workspace` starts from `release/v4.5` (`96909fa`), `.specify/feature.json` points to `specs/017-core-grounded-workspace`, `pnpm install` succeeds, and local PostgreSQL (`TEST_DATABASE_URL`) is reachable (`Gate v4.5`, `CC-06`) in `.specify/feature.json`
- [x] T002 Add `@google/adk` (`2.5.0`), `@google/genai` (`^3.6.1`), and `zod` (`^4.6.7`) to `apps/api/package.json` and add `"@everlast-lm/api": "workspace:*"` to `packages/evals/package.json` `devDependencies` (never `dependencies` per `FR-PL-01` / `platform-cleanup.test.mjs`), then update lockfile via `pnpm install` (`FR-PL-01`, `NFR-SEC-01`, `CC-09`) in `apps/api/package.json`, `packages/evals/package.json`, `pnpm-lock.yaml`
- [x] T003 Ensure `@everlast-lm/api` builds `./testing` declarations and JS before `tsc -b` / evals in `package.json` (`typecheck`), `scripts/lint.mjs`, and `.github/workflows/ci.yml` (`deterministic-evals`, `integration-tests`, `unit-tests`) (`FR-PL-01`, `FR-PL-03`) in `package.json`, `scripts/lint.mjs`, `.github/workflows/ci.yml`
- [x] T004 [P] Extend `apps/web/src/proxy.ts` CSP `connect-src` to include `https://storage.googleapis.com` for signed uploads and update `apps/web/test/proxy.test.ts` (`FR-PL-02`, `FR-SI-01`) in `apps/web/src/proxy.ts`, `apps/web/test/proxy.test.ts`

**Checkpoint**: Dependencies installed, `@everlast-lm/api/testing` build order fixed, `pnpm test:architecture` & `pnpm test:scripts` pass.

---

## Phase 2: Foundational (Contracts, DB Mappers, NestJS Cloud & Testing Harness, API Client)

**Purpose**: Shared source/chat/SSE contracts, Kysely-typed DB mappers/repositories, NestJS `CloudModule` + local dev-storage PUT controller, extended `./testing` overrides, and extended frontend `ApiClient`.

**⚠️ CRITICAL**: No user story work begins until Phase 2 is complete.

### Contracts (`packages/contracts`)

- [x] T005 [P] Write failing contract tests for 4.5.2 schemas (`InitSourceUploadsBodySchema`, `InitSourceUploadsResponseSchema`, `CompleteSourceUploadBodySchema`, `CreateCopiedTextBodySchema`, `SourceListResponseSchema`, `SourceResponseSchema`, `SourceContentQuerySchema`, `InspectorContentDtoSchema`, `ChatTurnRequestSchema`, `ChatStatusEventSchema`, `ChatFinalEventSchema`, `ChatErrorEventSchema`, `VisibleChatMessageSchema`, `ChatHistoryResponseSchema`, `ClearChatResponseSchema`, `ChatSearchQuerySchema`, `ChatSearchResponseSchema`) and `ENDPOINTS` entries (`FR-PL-01`, `FR-PL-03`, `FR-SI-01..04`, `FR-GC-01..06`) in `packages/contracts/test/api-contracts.test.ts`
- [x] T006 [P] Implement domain source HTTP schemas reusing `SourceDtoSchema`, `SourceMediaTypeSchema`, `SourceStatusSchema`, and `C-01` `UnifiedDocumentChunkSchema` (`FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-WM-07`) in `packages/contracts/src/sources.ts`
- [x] T007 [P] Implement domain chat HTTP & SSE schemas reusing `CitationSchema`, `CodeExecutionTraceSchema`, and `countCodePoints` (`1..10,000` trimmed message, `>= 1` `active_source_ids`, `<= 1,000` search query) (`FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`) in `packages/contracts/src/chat.ts`
- [x] T008 Extend `ENDPOINTS` manifest (supporting optional `query?: z.ZodType` and 4.5.2 endpoints `listSources`, `getSource`, `initSourceUploads`, `completeSourceUpload`, `createCopiedTextSource`, `dismissFailedSource`, `getSourceContent`, `getChatHistory`, `clearChatHistory`, `searchChatHistory`, plus `EndpointQuery<N>` helper) and export `sources.ts` / `chat.ts` (`FR-PL-03`, `FR-PL-01`) in `packages/contracts/src/endpoints.ts`, `packages/contracts/src/index.ts`

### Database Repositories & Typed Mappers (`packages/db`)

- [x] T009 [P] Write failing DB mapper and repository tests checking Kysely `Selectable<Sources>` → `SourceDto` mapping (`FR-PL-03`, `FR-SI-01`, `FR-WM-07`) and `VisibleMessage` → `VisibleChatMessageDto` mapping (`FR-GC-06`) in `packages/db/test/source-chat-mappers.integration.test.ts`
- [x] T010 [P] Implement Kysely-typed source mappers and repository queries wrapping atomic `reserveSources`, `acceptReceivedSource`, `dismissSourceError`, and `C-02` `readSourceForInspection` (`FR-PL-03`, `FR-SI-01`, `FR-SI-04`, `FR-WM-07`) in `packages/db/src/sources/source-mappers.ts`, `packages/db/src/sources/source-repository.ts`
- [x] T011 [P] Implement Kysely-typed chat mappers and repository queries wrapping `getOrCreateThread`, `publishTurn`, `clearThread`, `loadVisibleThread`, and `searchThread` (`FR-PL-03`, `FR-GC-01`, `FR-GC-06`) in `packages/db/src/chat/chat-mappers.ts`, `packages/db/src/chat/chat-repository.ts`, `packages/db/src/index.ts`

### NestJS Cloud Wiring, Local Storage Upload, JSON Body & Harness (`apps/api`)

- [x] T012 [P] Write failing tests for `CloudModule` tokens (`OBJECT_STORAGE`, `EMBEDDER`, `GROUNDED_MODEL`, `JOB_NOTIFIER`, `TURN_OBSERVER`), `DevStorageController` (`PUT /dev-storage/upload/:token` active only in local mode, enforcing token, `Content-Type`, and `maxBytes`), and 16 MiB body limit for `/sources/text` vs 100 KB elsewhere (`FR-PL-01`, `FR-SI-01`, `NFR-SEC-01`) in `apps/api/test/cloud-module.test.ts`
- [x] T013 Implement `CloudModule`, DI tokens, `DevStorageController` (preserving `404` when GCS active), and `AppModule` / `json-body.ts` / `bootstrap.ts` (`PUT` in CORS methods, 16 MiB limit on `/sources/text`, `100 KB` default) (`FR-PL-01`, `NFR-SEC-01`) in `apps/api/src/cloud/tokens.ts`, `apps/api/src/cloud/dev-storage.controller.ts`, `apps/api/src/cloud/cloud.module.ts`, `apps/api/src/common/json-body.ts`, `apps/api/src/bootstrap.ts`, `apps/api/src/app.module.ts`
- [x] T014 Extend `apps/api/src/testing/index.ts` `AppOverrides` (`storage`, `embedder`, `groundedModel`, `notifyJobs`, `onTurnObserved`) and export harness model/observation types from `./testing` only (`FR-PL-01`, `NFR-EVAL-02/04`) in `apps/api/src/testing/index.ts`

### Frontend Typed API Client Extensions (`apps/web`)

- [x] T015 [P] Write failing unit tests for `ApiClient` extensions: `query` string serialization, `204` empty response (`dismissFailedSource`), `uploadFile` (`PUT`), and `streamChatTurn` (SSE `status`/`final`/`error` parsing + pre-stream `ApiError` / `401` `onUnauthenticated`) (`FR-PL-02`, `FR-PL-03`, `FR-SI-01`, `FR-GC-01`) in `apps/web/test/api-client.test.ts`
- [x] T016 Implement `query` serialization, `204` handling, `uploadFile`, and `streamChatTurn` inside `apps/web/src/lib/api/client.ts` (and keep `fetch` exclusively inside `src/lib/api/**`) (`FR-PL-02`, `FR-PL-03`) in `apps/web/src/lib/api/client.ts`, `apps/web/test/endpoint-types.test.ts`

**Checkpoint**: Phase 2 contracts, DB mappers, NestJS `CloudModule`, `./testing` overrides, and `ApiClient` pass unit/integration/typecheck checks.

---

## Phase 3: User Story 1 - Upload Text, Markdown, PDF & Copied Text with Atomic Quota Enforcement (Priority: P1)

**Goal**: Re-deliver `FR-SI-01` (subset A) and `FR-WM-07` upload quotas across NestJS `SourcesModule` and Next.js `SourcesPanel` / `AddSourcesDialog`.

**Independent Test**: Run `apps/api/test/sources.test.ts` (`SRC-01`..`07`), `notebooks.test.ts` (`API-14`), `apps/web/test/sources-panel.test.tsx`, and Playwright `SI-E01`..`SI-E04`, `WM-E01` upload text, `WM-E05`, `GATE-1`.

### Tests for User Story 1 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T017 [P] [US1] Port `v4.0-legacy` `apps/api/test/sources.test.ts` (`SRC-01`..`SRC-07` upload, copied text `"Pasted text"`, quota batch, `> 200 MB` `< 200 ms`, completion verification, late completion after delete) plus `FR-PL-01` `403`-before-validation-and-bytes on real upload/text endpoints (`FR-SI-01`, `FR-WM-07`, `FR-PL-01`, `DEV-08`) in `apps/api/test/sources.test.ts`
- [x] T018 [P] [US1] Port `v4.0-legacy` `API-14` (`DELETE .../sources/:sourceId/error` `204` preserving occupancy, `409` on non-`Failed`) (`FR-WM-07`, `DEV-08`) in `apps/api/test/notebooks.test.ts`
- [x] T019 [P] [US1] Write failing frontend component tests for `AddSourcesDialog` (file dropzone `"Upload files: PDF, .txt, Markdown"`, `"Copied text"` chip → textarea → `"Insert"`, disabled at quota limit) and `SourceStatusBadge` (`assertNever` over `SourceStatus` and `SourceMediaType`, `"n / N_max"` quota counter, Failed-row dismiss button) (`FR-SI-01`, `FR-WM-07`, `FR-PL-03`) in `apps/web/test/sources-upload.test.tsx`

### Implementation for User Story 1

- [x] T020 [US1] Implement `SourcesService` (Subset A extension filtering, `<= 200,000,000` byte / `<= 500,000` word validation, atomic `reserveSources`, storage stat + version cleanup on `complete`, copied text `"Pasted text"` ingestion + worker notify, `dismissSourceError`) (`FR-SI-01`, `FR-WM-07`) in `apps/api/src/sources/sources.service.ts`
- [x] T021 [US1] Implement `SourcesController` (`GET /sources`, `GET /sources/:sourceId`, `POST /sources/uploads`, `POST /sources/:sourceId/complete`, `POST /sources/text`, `DELETE /sources/:sourceId/error`) guarded by `@UseGuards(NotebookOwnershipGuard)` before pipes/body and typed via `EndpointResponse<N>`, plus `SourcesModule` (`FR-PL-01`, `FR-PL-03`, `FR-SI-01`, `FR-WM-07`) in `apps/api/src/sources/sources.controller.ts`, `apps/api/src/sources/sources.module.ts`, `apps/api/src/app.module.ts`
- [x] T022 [US1] Implement `SourceStatusBadge` (exhaustive `assertNever` over `SourceStatus` & `SourceMediaType`), `AddSourcesDialog` (replacing the 4.5.1 frame), and upload/quota state in `SourcesPanel` (`FR-SI-01`, `FR-WM-07`, `FR-PL-02`, `FR-PL-03`) in `apps/web/src/features/sources/source-status-badge.tsx`, `apps/web/src/features/sources/add-sources-dialog.tsx`, `apps/web/src/features/sources/sources-panel.tsx`, `apps/web/src/features/sources/sources.module.css`

**Checkpoint**: `SRC-01`..`07`, `API-14`, `403`-before-bytes, and frontend upload/quota tests pass (`Green`).

---

## Phase 4: User Story 2 - Granular Source Selection and Integrated Source Inspector (Priority: P1)

**Goal**: Deliver `FR-SI-03` checkbox scoping (`Select all`, auto-select newly `Ready`, `<= 50 ms` counter, empty scope disabled) and `FR-SI-04` `C-02` singleton Source Inspector with windowed/virtualized rendering for 400,000-word sources.

**Independent Test**: Run `SRC-08`, frontend scoping & virtualized inspector tests, and Playwright `SI-E05`..`SI-E07`.

### Tests for User Story 2 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T023 [P] [US2] Port `SRC-08` (`GET .../sources/:sourceId/content` returns canonical pages/chunks + optional highlight via `C-02`; `403` foreign owner; `409` non-`Ready`) (`FR-SI-04`, `C-02`, `DEV-08`) in `apps/api/test/sources.test.ts`
- [x] T024 [P] [US2] Write failing frontend component tests for `SourcesPanel` selection (`Select all` checked/indeterminate/unchecked, auto-select newly `Ready`, disabled non-`Ready`, `<= 50 ms` count change) and `SourceInspector` (full text at top, close `✕`, deterministic `[data-chunk-id]` highlight, windowed rendering for 400,000-word / 1,500+ chunk sources) (`FR-SI-03`, `FR-SI-04`) in `apps/web/test/source-inspector.test.tsx`

### Implementation for User Story 2

- [x] T025 [US2] Add `inspectContent` (`C-02` `readSourceForInspection` singleton read) to `SourcesService` and `GET /api/notebooks/:notebookId/sources/:sourceId/content` to `SourcesController` (`FR-SI-04`, `C-02`) in `apps/api/src/sources/sources.service.ts`, `apps/api/src/sources/sources.controller.ts`
- [x] T026 [US2] Implement `Select all sources` + per-source checkboxes + auto-select-on-`Ready` + `SourceInspector` (windowed page rendering centering on `highlight.page_number`, deterministic `[data-chunk-id]` scroll & highlight `<= 300 ms`, widening Left Panel while open) (`FR-SI-03`, `FR-SI-04`, `FR-UI-01`) in `apps/web/src/features/sources/sources-panel.tsx`, `apps/web/src/features/sources/source-inspector.tsx`, `apps/web/src/features/sources/source-inspector.module.css`

**Checkpoint**: `SRC-08` and source scoping/virtualized inspector tests pass (`Green`).

---

## Phase 5: User Story 3 - Strictly Grounded Chat, Inline Citations, and Isolation (Priority: P1)

**Goal**: Deliver `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-WM-04` chat isolation (`OMEGA-991`, tampered foreign source `403 InvalidScope`), `D13` pre-publication verification, `D23` EU ADK `LlmAgent`, `NFR-SEC-01`, and `NFR-EVAL-02/04` evals.

**Independent Test**: Run `apps/api/test/chat*.test.ts`, `packages/evals/test/release-v1*.test.ts`, frontend citation badge tests, and Playwright `GC-E01`..`GC-E04`, `GC-E08`, `GATE-3`.

### Tests for User Story 3 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T027 [P] [US3] Port `v4.0-legacy` unit suites `chat-verifier.test.ts`, `chat-context-scope.test.ts`, `chat-sanitize.test.ts`, `chat-routing.test.ts` (`D23` EU Flash routing + ADC), and `chat-session-cleanup.test.ts` (`CHAT-SESS-01..02`) (`FR-GC-01`, `FR-GC-02`, `D13`, `D23`, `NFR-SEC-01`, `DEV-08`) in `apps/api/test/chat-verifier.test.ts`, `apps/api/test/chat-context-scope.test.ts`, `apps/api/test/chat-sanitize.test.ts`, `apps/api/test/chat-routing.test.ts`, `apps/api/test/chat-session-cleanup.test.ts`
- [x] T028 [P] [US3] Port `v4.0-legacy` `apps/api/test/chat.test.ts` (`CHAT-01`..`09`, `CHAT-16`, `CHAT-LOG-01`), add `FR-WM-04` (`OMEGA-991` cross-notebook isolation + tampered source `403 InvalidScope`) and `FR-PL-01` mid-stream SSE `event: error` assertion (`FR-GC-01`, `FR-GC-02`, `FR-WM-04`, `FR-PL-01`, `NFR-SEC-01`, `DEV-08`) in `apps/api/test/chat.test.ts`
- [x] T029 [P] [US3] Port `v4.0-legacy` `packages/evals/src/deterministic-models.ts`, `packages/evals/src/runner.ts`, `packages/evals/test/release-v1.test.ts`, and `packages/evals/test/release-v1.integration.test.ts` (`EVI-01..05`) driven through `@everlast-lm/api/testing` (`NFR-EVAL-01..04`, `Gate v1.0 #2`, `DEV-08`) in `packages/evals/src/deterministic-models.ts`, `packages/evals/src/runner.ts`, `packages/evals/src/index.ts`, `packages/evals/test/release-v1.test.ts`, `packages/evals/test/release-v1.integration.test.ts`
- [x] T030 [P] [US3] Write failing frontend component tests for `CitationBadges` (sequential `[1]..[K]`, `> 3` collapse to `+N` expand, hover/focus popover `<= 300 ms` with viewport flip, `"Source deleted"` disabled state, click triggers inspector) and `ChatPanel` (`Send` disabled until sources/history loaded `GC-E08`, `"<n> sources"` pill, `0` sources prompt, SSE status/final/error handling) (`FR-GC-01..03`, `FR-UI-01`) in `apps/web/test/chat-panel.test.tsx`

### Implementation for User Story 3

- [x] T031 [US3] Port `draft.ts`, `prompt.ts`, `context-plan.ts`, `sanitize.ts`, and `verifier.ts` (`D13` pre-publication verification, sequential `1..K` re-indexing, immediate refusal on invalid `chunk_id`) (`FR-GC-01`, `FR-GC-02`, `D13`) in `apps/api/src/chat/draft.ts`, `apps/api/src/chat/prompt.ts`, `apps/api/src/chat/context-plan.ts`, `apps/api/src/chat/sanitize.ts`, `apps/api/src/chat/verifier.ts`
- [x] T032 [US3] Implement `AdkGroundedModel` (`D23` EU multi-region Flash with LOW thinking & ADC, session deletion in `finally` per `CHAT-SESS-01..02`, `NFR-SEC-01` ignoring developer keys) and wire default `GROUNDED_MODEL` + `EMBEDDER` in `CloudModule` (`FR-GC-01`, `NFR-SEC-01`, `D23`) in `apps/api/src/chat/model.ts`, `apps/api/src/cloud/cloud.module.ts`
- [x] T033 [US3] Implement `ChatService` (`C-02` `captureScopeSnapshot`, `retrieveScopedChunks`, provenance-filtered history, `verifier`, `publishTurn` under snapshot share lock + `generation_epoch`, `request_id` idempotency, `TurnObservation` hook for evals) and `ChatController` (`POST /api/notebooks/:notebookId/chat/turns` via `SseResponder` behind `NotebookOwnershipGuard`), plus `ChatModule` and `AppModule` wiring (`FR-GC-01..03`, `FR-WM-04`, `FR-PL-01`, `C-02`, `D13`) in `apps/api/src/chat/chat.service.ts`, `apps/api/src/chat/chat.controller.ts`, `apps/api/src/chat/chat.module.ts`, `apps/api/src/app.module.ts`
- [x] T034 [US3] Implement `CitationBadges` (inline `[n]`, `+N` expansion, viewport-aware hover/focus popover, `"Source deleted"` disabled state, click callback) and `ChatPanel` (stream phase status, grounded answers, `Send` gated on load + non-empty scope, `"<n> sources"` pill) (`FR-GC-01..03`, `FR-UI-01`, `FR-PL-02`) in `apps/web/src/features/chat/citation-badges.tsx`, `apps/web/src/features/chat/chat-panel.tsx`, `apps/web/src/features/chat/chat-panel.module.css`

**Checkpoint**: All backend chat tests (`CHAT-01..09`, `CHAT-16`, `CHAT-LOG-01`, `CHAT-SESS-01..02`), `packages/evals` deterministic suites (`Precision_ID = 1.0`, `Leakage = 0`), and frontend chat/citation unit tests pass (`Green`).

---

## Phase 6: User Story 4 - Persistent History, Search, Clear, Three-Pane Integration & E2E / Type Proofs (Priority: P2)

**Goal**: Deliver `FR-GC-06` persistence/search/clear, wire full three-pane `FR-UI-01` workspace, upgrade `scripts/serve-api.mjs` + port all Playwright E2E journeys (`SI-E01..07`, `GC-E01..08`, `GATE-1`, `GATE-3` 20/20, `UI-E01..05`, `WM-E01/E05`), and add `FR-PL-03` type proofs P6–P7.

**Independent Test**: Run `CHAT-10..15`, `apps/web/test/workspace-page.test.tsx`, `pnpm test:e2e`, and `pnpm type-proofs`.

### Tests for User Story 4 (MANDATORY, test-first — `CC-02`) ⚠️

- [x] T035 [P] [US4] Port `CHAT-10`..`CHAT-15` (persistent history reload, clear chat aborting in-flight stream + stale epoch `GenerationCancelled`, search `"mTLS"` & empty `[]`, deleted-source `"Source deleted"` hiding answers/search hits, mere deselection keeping citations viewable) (`FR-GC-06`, `FR-GC-03`, `NFR-EVAL-04`, `DEV-08`) in `apps/api/test/chat.test.ts`
- [x] T036 [P] [US4] Write failing component tests for `ChatSearch` (`"No messages found"`, click hit scrolls & highlights), `ClearChatDialog`, and `WorkspacePage` / `WorkspaceShell` integration (citation click un-collapses Left Panel or switches to Sources tab on `< 1024 px` while preserving chat draft & scroll, Studio empty state kept) (`FR-GC-06`, `FR-UI-01`) in `apps/web/test/workspace-chat-integration.test.tsx`
- [x] T037 [P] [US4] Update `apps/api/test/module-coverage.test.ts` and `apps/api/test/endpoint-types.test.ts` to assert `@nestjs/testing` coverage and `EndpointResponse<N>` return types for `CloudModule`, `SourcesModule`, and `ChatModule` (`FR-PL-01`, `FR-PL-03`) in `apps/api/test/module-coverage.test.ts`, `apps/api/test/endpoint-types.test.ts`
- [x] T038 [P] [US4] Port `v4.0-legacy` Playwright suites `sources.spec.ts` (`SI-E01`..`SI-E07`), `chat.spec.ts` (`GC-E01`..`GC-E08`), `gate-v1.spec.ts` (`GATE-1`, `GATE-3` 20/20), and restore full `layout.spec.ts` (`UI-E01`..`UI-E05`) and `workspace.spec.ts` (`WM-E01` upload text, `WM-E05` capacity limit) (`FR-SI-01..04`, `FR-GC-01..06`, `FR-UI-01`, `FR-WM-07`, `Gate v1.0 #1/#3`, `DEV-08`) in `apps/web/test/e2e/sources.spec.ts`, `apps/web/test/e2e/chat.spec.ts`, `apps/web/test/e2e/gate-v1.spec.ts`, `apps/web/test/e2e/layout.spec.ts`, `apps/web/test/e2e/workspace.spec.ts`
- [x] T039 [P] [US4] Write failing type-proof tests for new P6 (`Sources.title` column rename → `source-mappers.ts`) and P7 (`SourceStatus` union variant → `source-status-badge.tsx`) proofs (`FR-PL-03`) in `scripts/test/type-proofs.test.mjs`

### Implementation for User Story 4

- [x] T040 [US4] Implement `getHistory`, `clearHistory` (aborting active thread streams + `clearThread` epoch bump), and `searchHistory` (`<= 1,000` code points) in `ChatService` and `ChatController` (`GET /chat`, `DELETE /chat`, `GET /chat/search`) (`FR-GC-06`, `FR-PL-01`) in `apps/api/src/chat/chat.service.ts`, `apps/api/src/chat/chat.controller.ts`
- [x] T041 [US4] Implement `ChatSearch`, `ClearChatDialog`, and wire `SourcesPanel`, `SourceInspector`, `AddSourcesDialog`, and `ChatPanel` into `WorkspaceShell` and `WorkspacePage` (preserving draft/scroll across collapse, widening Left Panel for Inspector, un-collapsing/switching to Sources tab on citation click, Studio empty state) (`FR-GC-06`, `FR-UI-01`, `FR-PL-02`) in `apps/web/src/features/chat/chat-search.tsx`, `apps/web/src/features/chat/clear-chat-dialog.tsx`, `apps/web/src/features/workspace/workspace-shell.tsx`, `apps/web/src/features/workspace/workspace-shell.module.css`, `apps/web/src/features/workspace/workspace-page.tsx`, `apps/web/src/features/workspace/workspace-page.module.css`
- [x] T042 [US4] Upgrade `scripts/serve-api.mjs` to boot built `@everlast-lm/api/testing` `createTestApp` with `LocalObjectStorage`, `HashingTestEmbedder`, `NoOcrEngine`/deterministic PDF OCR double, deterministic `FixtureModel`, and an in-process `@everlast-lm/worker` ingest/cleanup drainer (`FR-PL-01`, `FR-PL-02`, `Gate v1.0 #1/#3`) in `scripts/serve-api.mjs`, `apps/web/test/e2e/helpers.ts`
- [x] T043 [US4] Create `scripts/type-proofs/P6-source-column-rename.patch` and `scripts/type-proofs/P7-source-status-variant.patch`, and register P6–P7 in `scripts/type-proofs.mjs` (`FR-PL-03`) in `scripts/type-proofs/P6-source-column-rename.patch`, `scripts/type-proofs/P7-source-status-variant.patch`, `scripts/type-proofs.mjs`

**Checkpoint**: `CHAT-10..15`, Playwright two-server E2E (`WM-*`, `UI-*`, `SI-*`, `GC-*`, `GATE-1`, `GATE-3`), and `pnpm type-proofs` (P0–P7 <= 300 s) pass (`Green`).

---

## Phase 7: Polish, Vitest Partitioning, Flow-Back & Final Verification (`CC-01`, `CC-09`, `Gate v4.5`)

**Purpose**: Ensure pure unit tests are in `vitest.config.ts` `UNIT` list, verify flow-back synchronization, record `CC-09 Final-Diff Evidence`, and pass every check cleanly.

- [x] T044 Update `vitest.config.ts` `UNIT` array with new pure unit test files (`apps/api/test/chat-{verifier,context-scope,sanitize,routing,session-cleanup}.test.ts`, `apps/api/test/cloud-module.test.ts`, `packages/evals/test/release-v1.test.ts`) so `test:unit` and `test:integration` partition cleanly (`CC-02`) in `vitest.config.ts`
- [x] T045 Verify bidirectional Spec Kit flow-back (`CC-01`): sync any plan/implementation discoveries into `specs/017-core-grounded-workspace/{spec,plan}.md` and `spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md`, and record `CC-09 Final-Diff Evidence` in `plan.md` (`CC-01`, `CC-09`) in `specs/017-core-grounded-workspace/spec.md`, `specs/017-core-grounded-workspace/plan.md`, `spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md`
- [x] T046 Run the full local verification suite on a clean committed tree (`check-spec-integrity`, `check:kpi-sanity`, `lint`, `test:architecture`, `check:architecture --base-ref release/v4.5`, `check:architecture-artifacts --base-ref release/v4.5`, `typecheck`, `api/web build`, `db:types:check`, `test:unit`, `test:web`, `test:scripts`, `test:integration`, `eval:deterministic`, `test:e2e`, `type-proofs`) (`Gate v4.5`, `Gate v1.0`) in `specs/017-core-grounded-workspace/quickstart.md`

---

## Phase 8: PR #230 Review Remediation (2026-12-11; `CC-02`, `CC-09`)

**Purpose**: Fix the defects found in the PR #230 review test-first. Red → Green evidence is in the listed tests.

- [x] T047 Fix the CI `Lint & Typecheck` gate: emit `@everlast-lm/api/testing` declarations before typed ESLint, and surface emit failures in `scripts/typecheck.mjs` (`FR-PL-03`, `D25`) in `scripts/lint.mjs`, `scripts/typecheck.mjs`
- [x] T048 [P] Copied-text storage/hand-off failure releases the slot (`503 RetryableFailure`, dismissible `Failed`); `attempt_id` replays return the existing (also `Failed`) source; foreign `attempt_id` → `403 InvalidScope`; `SourceOversizedWords` coverage (`FR-SI-01`, `FR-WM-07`) — tests `SRC-09`..`SRC-12` in `apps/api/test/sources.test.ts`; code in `apps/api/src/sources/sources.service.ts`
- [x] T049 [P] Abandoned `Uploading` reservations (capability expired + 1 h) stop occupying a slot and lazily become `Failed UploadExpired` (`FR-WM-07`) — test `SRC-11`; code in `packages/db/src/quota.ts`, `packages/db/src/sources/source-repository.ts`, `packages/db/src/workspace/notebook-repository.ts`
- [x] T050 [P] Query-embedding outage/rate limit → `503 RetryableFailure`; over-long questions auto-truncate for the query embedding only (`FR-GC-01`, `C-02`) — tests `CHAT-17`, `packages/cloud/test/embeddings.test.ts`; code in `apps/api/src/chat/chat.service.ts`, `packages/cloud/src/embeddings.ts`
- [x] T051 [P] Concurrent publication of one `request_id` returns the winning turn instead of `500` (`FR-GC-01`, `C-02`) — test `CHAT-18`; code in `packages/db/src/chat-history.ts`
- [x] T052 [P] Web: Clear chat enabled while streaming and aborts the stream (`FR-GC-06`); tabs keep inactive panels mounted so chat scroll/search survive a citation jump (`FR-UI-01`); Source Inspector loads further pages via `next_cursor` (`FR-SI-04`); first sources-load failure shows a retry; failed sends and failed pasted-text inserts restore the user's input (`FR-SI-01`, `FR-GC-01`) — tests in `apps/web/test/workspace-chat-integration.test.tsx`, `apps/web/test/sources-upload.test.tsx`, `apps/web/test/source-inspector.test.tsx`, `apps/web/test/workspace-shell.test.tsx`; code in `apps/web/src/features/{chat,sources,workspace}/`

## Phase 9: Workspace presentation (FR-UI-01, FR-UI-02, FR-PL-02, CC-09)

- [x] [017-core-grounded-workspace] T053 Verify settings and composer fit at 320 CSS pixels in light and dark themes (FR-UI-01, FR-UI-02, CC-02), in apps/web/test/e2e/layout.spec.ts. The original settings menu was partially outside the viewport.
- [x] [017-core-grounded-workspace] T054 Apply the common theme, controls, and responsive presentation in apps/web, keeping existing layout, source, chat and Studio behavior (FR-UI-01, FR-UI-02, FR-PL-02, CC-09).
