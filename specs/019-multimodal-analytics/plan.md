# Implementation Plan: Multimodal Ingestion & Analytics (Package 4.5.4)

**Branch**: `019-multimodal-analytics` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)
**Package Source**: [`spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md`](../../spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md) (re-delivery of Packages 3.1–3.4 on the NestJS + Next.js platform)
**SRS IDs in Scope**: `FR-PL-01..03`, `FR-SI-01` (Subset B), `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`, `FR-WM-04`, `FR-WM-07`, `FR-SI-02`, `FR-SI-04`, `FR-GC-01..03`, `FR-GC-06`, `NFR-SEC-01/02`, `NFR-EVAL-02/04`, `C-01`, `C-02`, `C-03` | **Release Gate**: `Gate v4.5` (Gate v3.0 items 1–3 on local suites + local 100k scale eval per `D27`/`DEV-09`)
**Input**: Feature specification from `specs/019-multimodal-analytics/spec.md`

## Summary

Package 4.5.4 rebuilds all v3 capabilities on the NestJS backend (`apps/api`) and Next.js SPA (`apps/web`) (`D26`, `FR-PL-01..03`): Subset B multimodal ingestion (`.docx`, `.pptx`, Google Docs/Slides with rebuilt first-party start-ticket OAuth + Google Picker, Web URLs with SSRF/Readability, Video URLs, and Audio ASR with `time_span` / `mm:ss` playback via `/media/:capability`), source rename/delete/atomic re-sync + Drive webhook + durable `source_publication_events` Guide triggers, the quantitative Python code execution sandbox (`FR-GC-08`) with inline PNG/SVG charts served via real `FR-PL-01` endpoints, Mindmap generation/canvas/drilldown/SVG+PNG export (`FR-ST-08/09`), Data Table extraction/sorting/CSV+XLSX export (`FR-ST-18`, using `exceljs@4.4.0`), and the local 100,000-token `NFR-PERF-01` scale eval (`D27`, `DEV-09`). Existing `@everlast-lm/studio` plugins (`mindmap`, `data_table`, context planning/caching) and v3 persistence (`0009`–`0011`) are reused directly; only additive `0017_v45_oauth_start_tickets.sql` is added.

## Technical Context

**Language/Version**: TypeScript 7.0.2 (strict mode, ESM) on Node.js 26 (`pnpm` workspaces); `apps/api` compiled with `tsc` (decorator metadata); ESLint/architecture checker on pinned TypeScript 6.0.2
**Primary Dependencies**: NestJS 12.6 (`apps/api`), Next.js 16.5 + React 19.3 (`apps/web`), Zod 4 (`packages/contracts`), Kysely 0.29 + `kysely-codegen` (`packages/db`), `@google/adk` 2.5.0 + `@google/genai` ^3.6.1, `@everlast-lm/studio` (reused from 4.5.3), `exceljs` 4.4.0 in `apps/api` (`FR-ST-18`, matching `v4.0-legacy` and approved by Package 3.3 FR card)
**Storage**: Single Cloud SQL for PostgreSQL 16 instance (`relational` + `pgvector` + FTS RRF, `D1`/`D4`) + Cloud Storage (`europe-west4`); reuses `0009`–`0011` and `0016`, adds `0017_v45_oauth_start_tickets.sql` ([data-model.md](data-model.md))
**Authentication & Residency**: `AuthGuard` + `NotebookOwnershipGuard` on notebook routes (Owner-only `v1–v5`); `D11` first-party start-ticket Drive OAuth (`drive.readonly`); `europe-west4` for Cloud Run, SQL, Storage, Speech V2 Chirp 2 ASR, Model Armor, and Agent Platform managed sandbox; `eu` multi-region for Gemini Flash / Flash-Lite inference, token counting, and explicit context caching (`D23`)
**Testing**: Vitest 5 (`unit`, `integration`, `web`), `@nestjs/testing`, Playwright two-server E2E (`scripts/serve-api.mjs`), `packages/evals` deterministic Gate v3.0 & 100k scale eval (`NFR-EVAL-02/04`), `scripts/type-proofs.mjs` (`P0`–`P11`), `check:architecture`, `check:architecture-artifacts`
**Execution Model**: Deterministic pipelines for Office/Web/Video/Audio ingestion, source sync, Mindmap/Data Table Studio jobs (`C-03` in `@everlast-lm/studio`), and SVG/PNG/CSV/XLSX export; ADK `LlmAgent` + managed sandbox delegation for grounded chat & quantitative code execution (`FR-GC-08`)
**Performance Goals**: Local (deterministic doubles): `100%` `C-01` `time_span` locators, `0 ms` deletion retrieval staleness, `105,000`-token local scale eval (`NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`), Mindmap viewer `>= 30 fps` / `<= 33.3 ms` P95 (`DEV-07`), `<= 300 s` `type-proofs`. Live in Gate v4.5 (4.5.5) only (`D24`/`DEV-07`): Audio ASR `<= 120.0 s` P95 on 5-min fixture, sandbox `"Running code…"` `<= 10.0 s` & boot+exec `<= 15.0 s`, Mindmap generation `<= 60.0 s`, warm chat TTFT `<= 10.0 s` ($N \ge 5$). `check:kpi-sanity`: 0 failures
**Constraints**: `200,000,000` bytes / `500,000` words per source (`FR-WM-07`); rename `1–200` code points; Mindmap `15–120` nodes, depth `2–5`, label `<= 80` code points; Data Table prompt `0–2,000` code points, `2–25` logical columns, `1–500` rows; sandbox `2 vCPU / 1.5 GB RAM`, zero network, `<= 100 MB` I/O, `15.0 s` execution timeout, `5.0 s` destroy poll; `C-01..C-03` frozen; `apps/api` and `apps/worker` never import each other; `D16` single API instance
**Within-Release Prerequisites**: 4.5.1 (`96909fa`), 4.5.2 (`db91095`), and 4.5.3 (`82f93fe`, delivering `@everlast-lm/studio` with `mindmap` and `data_table` plugins) merged on `release/v4.5`

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Every story, requirement, entity, research note, contract, and planned task cites SRS IDs (`FR-SI-01/05`, `FR-GC-08`, `FR-ST-08/09/18`, `NFR-PERF-01`, `FR-PL-01..03`, `C-01..03`). Clarifications from 2026-12-12 are recorded in [spec.md](spec.md#clarifications); plan contracts stay within `DEV-08`/`D11`/`D24`/`D27`. |
| `CC-02` | **II. Test-First** | PASS | PASS | [Legacy Test Port Plan](#legacy-test-port-plan-cc-02-dev-08) enumerates every `v4.0-legacy` test file ported before its implementation step in `tasks.md`; boundary tests cover limits (`200` code points, `2,000` prompt, `501` rows / `26` cols, `99,999`/`100,000`/`100,001` tokens). |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | All reads use `C-02` (`captureScopeSnapshot` / `verifyScopeSnapshot` / `listAllSnapshotChunks`), Mindmap/Data Table/Drilldown/Code Execution check `(source_id, revision)` at submission and before publication, and re-sync swaps revisions atomically (`0 ms` deletion staleness). |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | Pre-publication citation verification (`D13`) governs chat, code execution, Mindmaps, Data Tables, and drilldown; `NFR-EVAL-02 = 1.0` and `NFR-EVAL-04 = 0` enforced in multimodal, code-execution, structure, and 100k scale evals. |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | `C-01..C-03` stay frozen in `packages/contracts`; Mindmap/Data Table pipelines reuse `@everlast-lm/studio`; ADK `LlmAgent` + sandbox delegation used only for chat code execution. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | Fourth sequential v4.5 package (`4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5`) branched from `origin/release/v4.5` (`82f93fe`); v4.0 features and Gate v4.5 live runs remain deferred to 4.5.5; `D5`/`D8`/`D10`/`D27` exclusions honored. |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Global `AuthGuard` + `NotebookOwnershipGuard` (`403` before validation), Owner-only, atomic `reserveSources`, SSRF IP/redirect checks, fail-closed prompt screening, zero-network sandbox, `applyEmbeddableMediaHeaders`, `D23` EU endpoints, sanitized logs (`NFR-SEC-01`). |
| `CC-08` | **Platform & Cost** | PASS | PASS | Reuses pnpm TypeScript, NestJS, Next.js, PostgreSQL, Cloud Storage, `@everlast-lm/studio`, and `exceljs@4.4.0` (matching `v4.0-legacy`, zero new cloud services or idle cost); `D24`/`DEV-07` & `D27` hobby-tier budgets verified (`check:kpi-sanity`: 0 failures). |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS | PASS | Boundary inventory below maps every module, explicit export, dependency edge, composition root, and workflow owner; `apps/api` never imports `apps/worker`; 0 legacy exceptions requested; automated checkers (`test:architecture`, `check:architecture`, `check:architecture-artifacts`) verified on implementation and final diff. |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-PL-01/03`, `FR-SI-01/05`, `FR-GC-08`, `FR-ST-08/09/18` | `packages/contracts/src/{connections,sources,chat,studio,errors,endpoints}.ts` + existing `package-v3-*.ts` | contract (Zod DTOs, error codes, `ENDPOINTS` manifest) | named schema/DTO/type exports | all workspaces; depends on `zod` only | n/a | `packages/contracts/test/*.test.ts`, `endpoint-types.test.ts` |
| `FR-PL-03`, `FR-SI-01/05`, `FR-GC-08`, `FR-ST-08/18`, `D11` | `packages/db/src/{connections/{oauth-ticket-repository,connections-repository},sources/{source-repository,source-mappers},source-sync,code-execution,studio-artifacts,scoped-corpus}.ts`, `0017_v45_oauth_start_tickets.sql` | adapter (SQL, locks, transactions, Kysely typed mappers) | typed repository functions taking `Database`/`Pool`/`Queryable` | `apps/api`, `apps/worker`, `packages/studio`, harnesses | `apps/api/src/database/database.module.ts` | `packages/db/test/{multimodal-scope,source-sync*,code-execution*,studio-structure,scoped-context-scale}.integration.test.ts`, `P10` |
| `C-03`, `FR-ST-08/18`, `NFR-PERF-01` | `packages/studio/src/{mindmaps,tables,context-*}.ts` (existing from 4.5.3) | workflow engine + generator pipelines + context cache/map-reduce | `.` and `./testing` | `apps/api`, `apps/worker`, harnesses; depends on `contracts`, `db`, `cloud`, `@google/genai`, `zod` | `apps/api/src/studio/studio.module.ts`, `apps/worker/src/server.ts` | `packages/studio/test/{mindmap,data-table,studio-scale.integration,studio-context-*}.test.ts` |
| `FR-SI-01/05`, `FR-WM-07`, `FR-PL-01` | `apps/api/src/sources/{sources.module,sources.controller,sources.service}.ts` | transport + workflow (Subset B upload, import, rename, delete, sync, operation status) | `SourcesModule`, `SourcesService` | `db`, `contracts`, `cloud` (`OBJECT_STORAGE`, `JOB_NOTIFIER`), `NotebooksModule`, `ChatModule` (chart/execution invalidation hook) | `apps/api/src/app.module.ts` | `apps/api/test/{office-import,web-import,multimodal-scope,source-sync,source-guide-sync}.test.ts` |
| `FR-SI-01`, `FR-SI-05`, `D11`, `FR-PL-01` | `apps/api/src/connections/{connections.module,connections.controller,connections.service,drive-webhook.controller,oauth-state}.ts`, `apps/api/src/cloud/google-drive-oauth.ts` | transport + workflow (frontend-origin check and URL-encoded start ticket transport, nonce/PKCE workflow, public Picker identifiers, webhook verify, revoke) | `ConnectionsModule`, `DRIVE_OAUTH_CLIENT` token | `db`, `contracts`, `cloud`, `google-auth-library` | port bound in `apps/api/src/cloud/cloud.module.ts`; `apps/api/src/connections/connections.module.ts` | `apps/api/test/{google-drive-oauth,office-import,source-sync}.test.ts` |
| `FR-SI-01`, `FR-SI-04`, `FR-PL-01` | `apps/api/src/media/{media.module,media.controller,media.service,capability}.ts` | transport + capability auth (signed capability token, pre/post-read checks, `Range`, `applyEmbeddableMediaHeaders`) | `MediaModule`, `MediaService` | `db`, `contracts`, `cloud` (`OBJECT_STORAGE`), `common/media-headers.ts` | `apps/api/src/app.module.ts` | `apps/api/test/{media-content,video-player}.test.ts` |
| `FR-GC-08`, `FR-GC-01/02`, `FR-PL-01`, `D18`–`D20` | `apps/api/src/chat/execution/{controller,manifest,output,reconcile,runtime}.ts`, `apps/api/src/chat/charts.controller.ts`, `apps/api/src/chat/chat.{module,service,dependencies}.ts` | workflow + transport (sandbox execution, retries, chart `applyEmbeddableMediaHeaders`/`410`, startup reconcile) | `ChatModule`, `CODE_EXECUTION_SANDBOX`, `CODE_EXECUTION_MODEL` tokens | `db`, `contracts`, `cloud`, `LifecycleModule` sweeps | `apps/api/src/chat/chat.module.ts` | `apps/api/test/{code-execution*,chat-charts,chat-scale}.test.ts` |
| `FR-ST-08/09/18`, `C-03`, `D16` | `apps/api/src/studio/{studio.module,studio.controller,studio.service,studio-runtime,scoped-context,artifact-availability,mindmap.service,table.service,table.controller,drilldown,map-export,table-export}.ts` | transport + workflow (Mindmap/Data Table jobs, drilldown, SVG/PNG scene, ExcelJS/CSV export) | `StudioModule`, `MINDMAP_MODEL`, `DATA_TABLE_MODEL` tokens | `@everlast-lm/studio`, `db`, `contracts`, `ChatModule`, `NotesModule`, `PreferencesModule`, `exceljs` | `apps/api/src/studio/studio.module.ts` | `apps/api/test/{studio-structure*,studio-drilldown,studio-map-export,studio-table*,studio-scale-api.integration}.test.ts` |
| `FR-PL-02`, `FR-SI-01/04/05`, `FR-GC-08`, `FR-ST-08/09/18` | `apps/web/src/features/{sources,chat,studio}/**`, `apps/web/src/lib/api/client.ts` | browser views + single API client | feature components per [contracts/web-ui.md](contracts/web-ui.md) | `@everlast-lm/contracts` only; `fetch` only in `src/lib/api/**` | `apps/web/src/app/notebook/[id]/page.tsx` | `apps/web/test/**`, `apps/web/test/e2e/*.spec.ts`, `P11` |
| `Gate v3.0`, `NFR-PERF-01`, `NFR-EVAL-02/04` | `packages/evals/src/**`, `scripts/serve-api.mjs` | harness (deterministic evals, 100k scale eval, E2E server and its doubles in `scripts/e2e-doubles.mjs`) | harness scripts/suites | `@everlast-lm/api/testing`, `@everlast-lm/studio/testing`, `@everlast-lm/worker` (`devDependencies`) | `scripts/serve-api.mjs` | `packages/evals/test/{multimodal-deterministic,code-execution,v3-scale}.eval.test.ts` |
| `FR-PL-03` | `scripts/type-proofs.mjs`, `scripts/type-proofs/P10..P11-*.patch`, `scripts/test/type-proofs.test.mjs` | CI tooling | CLI | dev tooling | `.github/workflows/ci.yml` | `pnpm test:scripts`, `pnpm type-proofs` |

- **Workflow ownership**:
  - *Authorization*: global `AuthGuard` + `NotebookOwnershipGuard` on every `:notebookId` route; Drive connection routes verify `user.userId`; capability `/media/:capability` checks HMAC signature + `requireOwnedNotebook` + `Ready` + active revision pre- and post-storage read; chart routes check `AuthGuard` + `NotebookOwnershipGuard` + `published` state + source provenance pre- and post-read.
  - *Transactions & quota*: `packages/db` owns SQL, row locks, `admitLinkedImport`, `requestSourceSync`, `deleteSource`, `admitCodeExecution`, `code_execution_sandboxes` cleanup ledger, `chart_artifacts`, and `PostgresStudioArtifactRepository` fences.
  - *Dispatch & placement (`D16`)*: `SourcesModule` enqueues `ingest`/`sync` jobs on the existing `jobs` outbox (`apps/worker` executes ingestion/sync); `ReadyWatcherService` drains `source_publication_events`; `StudioService` dispatches `report`/`mindmap`/`data_table` via `InlineStudioDispatcher` in the API process while `apps/worker` keeps its durable consumer from `@everlast-lm/studio` (zero `apps/api` → `apps/worker` imports).
  - *Cancellation & recovery*: `LifecycleModule` runs `code-execution.reconcile` (`reconcileExpiredExecutions` + orphan sandbox destroy sweep) alongside `STUDIO_RESTART_SWEEPS` before listening; `clearThread` and `deleteNotebook` abort in-flight executions (`ChatService.abortNotebook`); `deleteSource` does not abort them (Package 3.2 card): it synchronously invalidates charts (`410 Gone`) and the pre-publication `C-02` check refuses an in-flight result.
- **Simple CRUD rationale**: `listDriveConnections`, `revokeGoogleDrive`, `getSourceOperation`, and `renameSource` are single-statement owner-scoped queries/updates behind `AuthGuard`/`NotebookOwnershipGuard` calling `packages/db` directly through thin service methods that validate input contracts and map DTOs.
- **Dependency review**: `apps/api/package.json` adds `"exceljs": "4.4.0"` only (no `@everlast-lm/worker` production dependency, no `apps/*` in `packages/*`, no wildcard exports, no new cycles).
- **Release review fix (2026-12-13, T090)**: `AuthorizeDriveBodySchema` (`FR-SI-01`, `NFR-SEC-02`; contract row above) also rejects a tab in `return_to`. The change stays inside `packages/contracts`: same exports, no new dependency, no workflow or transaction change. Evidence: `packages/contracts/test/package-v4-5-4.test.ts`.
- **PR #239, release regression review (CC-09)**: HTTP middleware and Drive controllers own headers, checked form transport, and redirects. `ConnectionsService` coordinates ticket/state and PKCE through the existing database and OAuth ports. `packages/db` owns quota, outbox, locking, Source Guide metadata, and C-02 reads; the API binds the existing `DATABASE`, `PG_POOL`, and job notifier at composition boundaries. Reports keep their title while their payload is fenced by the captured snapshot on detail and replay. Web polling, note revision handling, and Studio request consumption remain browser state. The judged evaluation uses the public configuration and turn endpoints through the existing test harness (`FR-SI-01/02`, `FR-WM-04/07`, `FR-GC-01/04/07`, `FR-NM-01/03/04`, `FR-ST-08/10`, `FR-PL-01/02`, `C-01..C-03`, `D13`, `D16`, `NFR-SEC-02`, `NFR-EVAL-04`). Regression evidence covers the API and web files changed in the review fix and the deployment check remains live evidence.
- **Legacy exceptions**: None (`scripts/architecture-policy.json` remains `0` exceptions).
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, and `pnpm lint` are installed and runnable. Result on the implemented diff (2026-12-13, `ARCHITECTURE_BASE_REF=origin/release/v4.5`): all pass, `0` findings, `0` legacy exceptions.

## Legacy Test Port Plan (`CC-02`, `DEV-08`)

Tests ported from `v4.0-legacy` before implementation of each story (adapting only HTTP paths, DTO fields, status/error codes, and NestJS/Next.js test harnesses):

- **US1 (`FR-SI-01` Subset B)**: `apps/api/test/{office-import,web-import,media-content,video-player,multimodal-scope}.test.ts`; `apps/web/test/v3-sources.test.tsx`; `apps/web/test/e2e/{office-import,web-import,drive-picker,media-citations}.spec.ts`; `packages/evals/test/multimodal-deterministic.eval.test.ts`.
- **US2 (`FR-SI-05`)**: `apps/api/test/{source-sync,source-guide-sync}.test.ts`; `apps/web/test/e2e/source-management.spec.ts`.
- **US3 (`FR-GC-08`)**: `apps/api/test/{code-execution,code-execution-manifest,code-execution-model,code-execution-output,code-execution-pr159-db,code-execution-pr159-lease,code-execution-pr159-review,code-execution-recovery,code-execution-retry,code-execution-runtime,code-execution-runtime.integration,code-execution-scope,code-execution-v2-compatibility,chat-charts}.test.ts`; `apps/web/test/{code-execution,code-execution-retry}.test.tsx`; `apps/web/test/e2e/{code-execution,code-execution-history}.spec.ts`; `packages/evals/test/code-execution.eval.test.ts`. *(Excluded by `D27`: `code-execution-collector*`, `code-execution-collection-cli*`, `code-execution-transport*`.)*
- **US4 (`FR-ST-08/09`)**: `apps/api/test/{studio-structure,studio-structure-startup,studio-drilldown,studio-map-export,studio-pr161-list,studio-runtime.integration}.test.ts`; `apps/web/test/{studio-mindmap,mindmap-viewer,mindmap-performance}.test.tsx`; `apps/web/test/e2e/{studio-mindmap,studio-mindmap-export}.spec.ts`.
- **US5 (`FR-ST-18`)**: `apps/api/test/{studio-table,studio-table-export,studio-table-export-numeric}.test.ts`; `apps/web/test/studio-table.test.tsx`; `apps/web/test/e2e/studio-table.spec.ts`.
- **US6 (`NFR-PERF-01`, `D27`)**: `apps/api/test/studio-scale-api.integration.test.ts`; `apps/web/test/e2e/{chat-scale,studio-scale}.spec.ts`; `packages/evals/test/v3-scale.eval.test.ts`. Legacy `chat-scale.test.ts` and `v3-scale-runner.test.ts` only exercise the `D27`-retired private benchmark and are not ported.

**Legacy cases not rebuilt** (`SC-005`, `D27`):

- `code-execution-scope`: the four `NFR-PERF-01` cases (operational proof, operational adapters, disabled instrumentation, server wiring) exercise the private signed-adapter benchmark that `D27` retires.
- `studio-scale-api`: the legacy stress run drives `scripts/eval-v3-context.mjs`, which does not exist on this stack. `D27` names the local replacement (100,000-token scale eval, `99,999`/`100,000`/`100,001` boundaries). The full-quota traversal (300 Ready sources, batches of at most 8 chunks) is kept as one case in `studio-scale-api.integration.test.ts`. Not rebuilt: its 40-Guide routing, paired-request, cache-lifecycle and memory-growth measurements.

## Project Structure

### Documentation (this feature)

```text
specs/019-multimodal-analytics/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md
│   ├── web-ui.md
│   └── type-proofs.md
├── checklists/
│   └── requirements.md
└── tasks.md              # Created by /speckit-tasks
```

### Source Code (files touched/owned by Package 4.5.4)

```text
packages/
├── contracts/src/{connections,sources,chat,studio,errors,endpoints}.ts
├── db/
│   ├── migrations/0017_v45_oauth_start_tickets.sql
│   └── src/{generated/db,connections/{oauth-ticket-repository,connections-repository},sources/{source-repository,source-mappers},index}.ts
├── studio/src/           # Reused without breaking C-03
└── evals/
    ├── src/                # v3-scale fixture/client reused
    └── test/{multimodal-deterministic.eval,code-execution.eval,v3-scale.eval}.test.ts

apps/
├── api/
│   ├── package.json      # Adds exceljs@4.4.0
│   └── src/{app.module,cloud/{cloud.module,tokens},connections/*,media/*,sources/*,source-guides/*,chat/{chat.module,chat.service,charts.controller,execution/*},studio/{studio.module,studio.controller,studio.service,studio-runtime,drilldown,map-export,table-export},testing/index}.ts
└── web/
    └── src/{lib/api/client.ts,features/{sources/*,chat/*,studio/*}}

scripts/
├── serve-api.mjs
├── type-proofs.mjs
├── type-proofs/{P10-oauth-ticket-column-rename,P11-mindmap-export-format-variant}.patch
└── test/type-proofs.test.mjs
```

**Structure & File Ownership Decision**: All changes reside inside the dedicated worktree `.worktrees/019-multimodal-analytics` on branch `019-multimodal-analytics`. Shared schemas (`packages/contracts`) and migration `0017_v45_oauth_start_tickets.sql` + `kysely-codegen` regeneration (`packages/db/src/generated/db.ts`) land in Phase 2 before any user-story work begins.

## Complexity Tracking

| Gate / Decision | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `D11` / `FR-PL-01` (`0017_v45_oauth_start_tickets.sql`) | Separate API and SPA origins (`FR-PL-01`/`FR-PL-02`) require setting the `HttpOnly` OAuth state cookie on a first-party navigation to the API origin without exposing bearer tokens in query strings | Direct `fetch()` cookie or URL bearer token fails cross-origin cookie rules or leaks credentials in browser history/logs |
| `FR-ST-18` (`exceljs@4.4.0` in `apps/api`) | OpenXML `.xlsx` export with explicit numeric decimal scales and zero formulas/macros (`Gate v3.0 #3`) | Hand-rolling ZIP/OOXML XML risks parser errors in Excel/openpyxl; matches `v4.0-legacy` and Package 3.3 FR card |
