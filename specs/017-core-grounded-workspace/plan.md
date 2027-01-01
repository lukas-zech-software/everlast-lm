# Implementation Plan: Core Grounded Workspace (Package 4.5.2)

**Branch**: `017-core-grounded-workspace` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)
**Package Source**: [`spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md`](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md) (rebuild of Packages 1.2–1.4 and moved upload/chat scenarios of 1.1)
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-SI-01` (subset A), `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01` (full panels), `FR-WM-07` (upload path), `FR-WM-04` (chat scenarios), `NFR-SEC-01`, `NFR-EVAL-01..04`, `C-01`, `C-02`, `C-03` | **Release Gate**: `Gate v4.5` (Gate v1.0 local suites)
**Input**: Feature specification from `specs/017-core-grounded-workspace/spec.md`

## Summary

Package 4.5.2 rebuilds Packages 1.2–1.4 plus the upload-quota (`FR-WM-07`) and chat-isolation (`FR-WM-04`) duties moved from 4.5.1 onto the NestJS backend (`apps/api`) and Next.js SPA (`apps/web`) (`D26`, `FR-PL-01..03`). It adds NestJS `CloudModule`, `SourcesModule`, and `ChatModule`, Kysely-typed source/chat repositories and mappers in `packages/db`, shared source/chat/SSE contracts and `ENDPOINTS` entries in `packages/contracts`, the full Sources, Source Inspector (with virtualized 400,000-word rendering), and Grounded Chat/Citations panels in `apps/web`, restores the `packages/evals` Gate v1.0 deterministic suite against `@everlast-lm/api/testing`, wires the worker-backed E2E server in `scripts/serve-api.mjs`, and extends `FR-PL-03` type proofs with P6–P7.

## Technical Context

**Language/Version**: TypeScript 7.0.2 (strict, ESM) on Node.js 26, pnpm 12 workspaces; `apps/api` compiled with `tsc` 7 (`emitDecoratorMetadata`); all other packages type-stripped; ESLint/architecture checker on pinned TypeScript 6.0.2
**Primary Dependencies**: NestJS 12.6 (`@nestjs/common`, `core`, `platform-express`, `testing`), `@google/adk` 2.5.0, `@google/genai` ^3.6.1, Next.js 16.5 + React 19.3, Zod 4 (`packages/contracts`), Kysely 0.29 (`packages/db`), `pg` 8
**Storage**: Existing PostgreSQL 16 + `pgvector` schema (migrations `0001`–`0014` unchanged, `D1`); tables: `sources`, `source_revisions`, `source_pages`, `chunks`, `chat_threads`, `chat_messages`, `jobs`
**Authentication & Residency**: Identity Platform ID tokens via `AuthGuard` + `NotebookOwnershipGuard` (Owner-only `v1–v5`); `D23` pinned EU multi-region Vertex AI Flash with LOW thinking and keyless ADC (`europe-west4` default, no consumer API keys) — region-map exception: None
**Testing**: Vitest 5 (`unit`, `integration`, `web`), `@nestjs/testing`, Playwright (two-server Chromium journeys), `packages/evals` deterministic suite (`NFR-EVAL-02/04`), `scripts/type-proofs.mjs` (P0–P7)
**Execution Model**: Deterministic pipelines for ingestion (`apps/worker`), `C-02` retrieval/inspection, and `D13` pre-publication citation verification; ADK `LlmAgent` for grounded chat (`FR-GC-01`)
**Performance Goals**: `> 200 MB` declared upload rejection `<= 200 ms`; 20-page PDF Ready `<= 5.0 s` P95 locally; source counter update `<= 50 ms`; citation hover & click-to-scroll `<= 300 ms`; 50-turn history load `<= 500 ms`; judged `NFR-EVAL-01` (`< 10%`), `NFR-EVAL-03` (`>= 90%`), and warm TTFT (`<= 10.0 s` P95 per `D24`/`DEV-07`) deferred to live `Gate v4.5` in 4.5.5
**Constraints**: `200,000,000` bytes & `500,000` words inclusive per source; `1..10,000` trimmed code points per chat message; `<= 1,000` code points per chat search; `1..100` code points per source title on upload; `C-01..C-03` frozen; `apps/api` never imports `apps/worker` (`CC-09`)
**Within-Release Prerequisites**: Package 4.5.1 (`specs/016-platform-foundation`) merged on `release/v4.5` (`96909fa`); `C-01..C-03` frozen in `packages/contracts`

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research | Post-Design | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Every requirement, contract, task, and test cites SRS IDs; clarifications (media-header boundary with 4.5.4, Failed dismissal vs `FR-SI-05`, local upload PUT) flowed back into [package_4_5_2 card](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md). |
| `CC-02` | **II. Test-First** | PASS | PASS | Legacy test suites (`SRC-01..08`, `API-14`, `CHAT-01..16`, `CHAT-SESS-01..02`, `release-v1*.test.ts`, `SI-E01..07`, `GC-E01..08`, `GATE-1/3`, `UI-E01..05`, `WM-E05`) are ported as failing test tasks before implementation (`Red → Green`). |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | Every chat retrieval, citation hydration, and inspector read goes through `C-02` (`packages/db/src/scoped-context.ts` + `scope-guard.ts`) with explicit non-empty `Ready` `active_source_ids`, submission-time `(source_id, revision)` snapshots, and access re-checks. |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | `D13` pre-publication validation in `apps/api/src/chat/verifier.ts` discards drafts with unknown/foreign chunk IDs and publishes an immediate refusal; provenance-based history filtering and deleted-source projection enforce `NFR-EVAL-04` (`Leakage = 0`). |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | Shared Zod contracts in `packages/contracts` (`sources.ts`, `chat.ts`, `endpoints.ts`); `C-01..C-03` unchanged; deterministic ingestion/verifier pipelines + ADK `LlmAgent` solely for grounded chat. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | Second package of `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5` on `release/v4.5`; excludes 4.5.3–4.5.6 scope and deferred features (`D5`, `D8`, `D10`). |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | `AuthGuard` + `NotebookOwnershipGuard` run before validation/upload bytes; Owner-only (`v1–v5`); atomic slot reservation under notebook lock; `D23` EU Vertex ADC (`NFR-SEC-01`, no `GEMINI_API_KEY`); `apps/web` holds no secrets. |
| `CC-08` | **Platform & Cost** | PASS | PASS | Fits NestJS/Next.js/Cloud SQL Postgres stack; zero new idle-cost services; `D24`/`DEV-07` hobby-tier metrics; `pnpm check:kpi-sanity` passes with 0 failures. |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS | PASS | Boundary inventory, workflow ownership, dependency review below; 0 legacy exceptions; automated checkers (`test:architecture`, `check:architecture`, `check:architecture-artifacts`) available and run. |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-PL-01`, `FR-PL-03`, `FR-SI-01`, `FR-GC-01..06` | `packages/contracts/src/{sources,chat,endpoints,index}.ts` (4.5.2) | contract | `ENDPOINTS` entries, `SourceDto`, `InspectorContentDto`, `VisibleChatMessageDto`, `ChatTurnRequestSchema`, SSE event schemas | consumed by `apps/api`, `apps/web`, `packages/db`, `packages/evals`; depends on `zod` only (`contracts-only`) | n/a | `packages/contracts/test/api-contracts.test.ts`; `check:architecture` contracts-only = 0 |
| `FR-PL-03`, `FR-SI-01`, `FR-WM-07`, `FR-GC-01..06`, `C-02` | `packages/db/src/{sources,chat}/*-{mappers,repository}.ts`, `quota.ts`, `scoped-context.ts`, `chat-history.ts` | adapter (SQL, locks, transactions, Kysely queries + typed mappers) | `listNotebookSources`, `getNotebookSource`, `toSourceDto`, `loadVisibleChatMessages`, `toVisibleChatMessageDto`, plus existing `C-02`/quota/chat exports | consumed by `apps/api` (production), `packages/evals` / `apps/worker` | `apps/api/src/database/database.module.ts` | `packages/db/test/*.integration.test.ts`; P6 proof (`source-mappers.ts`) |
| `FR-PL-01`, `NFR-SEC-01`, `D23` | `apps/api/src/cloud/{cloud.module,tokens,dev-storage.controller}.ts` | adapter wiring + local dev storage PUT controller | `OBJECT_STORAGE`, `EMBEDDER`, `GROUNDED_MODEL`, `JOB_NOTIFIER`, `TURN_OBSERVER` tokens | used by `apps/api` modules; depends on `@everlast-lm/cloud`, `@everlast-lm/contracts` | `apps/api/src/app.module.ts` | `apps/api/test/module-coverage.test.ts`, `sources.test.ts`, `chat-routing.test.ts` |
| `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-WM-07`, `C-02` | `apps/api/src/sources/{sources.module,sources.controller,sources.service}.ts` | transport (`SourcesController`) + application workflow (`SourcesService`) | `SourcesModule`, `SourcesService` (internal to `apps/api`) | depends on `@everlast-lm/db`, `@everlast-lm/contracts`, `cloud`, `notebooks` (`NotebookOwnershipGuard`) | `apps/api/src/sources/sources.module.ts` | `apps/api/test/sources.test.ts` (`SRC-01..08`), `notebooks.test.ts` (`API-14`), `endpoint-types.test.ts` |
| `FR-GC-01..03`, `FR-GC-06`, `FR-WM-04`, `D13`, `D23`, `NFR-SEC-01` | `apps/api/src/chat/{chat.module,chat.controller,chat.service,model,draft,prompt,verifier,sanitize,context-plan}.ts` | transport (`ChatController` SSE) + workflow (`ChatService`, `AdkGroundedModel`) | `ChatModule`, `ChatService`, `GROUNDED_MODEL` port | depends on `@everlast-lm/db`, `@everlast-lm/contracts`, `@everlast-lm/cloud`, `@google/adk`, `@google/genai` | `apps/api/src/chat/chat.module.ts` | `apps/api/test/chat*.test.ts` (`CHAT-01..16`, `CHAT-SESS-01..02`), `endpoint-types.test.ts` |
| `FR-PL-01`, `NFR-EVAL-02/04` | `apps/api/src/testing/index.ts` | harness entry | `createTestApp`, `TestApp`, `AppOverrides`, `GroundedModel`, `TurnObservation`, `UnverifiableDraftError` | harnesses only (`apps/api/test`, `packages/evals`, `scripts/serve-api.mjs`); never imported by `main.ts` | `apps/api/src/testing/index.ts` | `apps/api/test/test-only-routes.test.ts`; `check:architecture` = 0 |
| `FR-PL-02`, `FR-SI-01..04`, `FR-GC-01..06`, `FR-UI-01`, `FR-WM-07` | `apps/web/src/{proxy.ts,lib/api/client.ts,features/{sources,chat,workspace}/**}` | frontend API client + client views | `createApiClient` (`src/lib/api/client.ts`), `SourcesPanel`, `SourceInspector`, `ChatPanel` | `@everlast-lm/contracts` only (`browser-safe` + `contracts-only`); `fetch` solely in `src/lib/api/**` | `apps/web/src/app/notebook/[id]/page.tsx` | `apps/web/test/*.test.tsx`, `apps/web/test/e2e/*.spec.ts`, P7 proof (`source-status-badge.tsx`) |
| `NFR-EVAL-02/04`, `Gate v1.0` | `packages/evals/src/{runner,deterministic-models}.ts`, `scripts/serve-api.mjs` | harness / eval runner / E2E server | `runEvaluation`, `LexicalCitingModel`, `AdversarialCitingModel` | `packages/evals` (`HARNESS_PACKAGES`) devDepends on `@everlast-lm/api` (`./testing`), `@everlast-lm/worker` | `scripts/serve-api.mjs` | `packages/evals/test/release-v1*.test.ts`, `pnpm test:e2e`, `platform-cleanup.test.mjs` |
| `FR-PL-03` | `scripts/type-proofs.mjs`, `scripts/type-proofs/P6..P7-*.patch` | build/CI tooling | CLI only | dev tooling | `.github/workflows/ci.yml` | `scripts/test/type-proofs.test.mjs`, `pnpm type-proofs` |

- **Workflow ownership**:
  - *Authorization*: `AuthGuard` (global) + `NotebookOwnershipGuard` on every `:notebookId` route (`SourcesController`, `ChatController`) execute before body validation, JSON parsing of `/sources/text`, or storage calls (`403` foreign, `404` malformed/missing).
  - *Transactions & quota*: `packages/db/src/quota.ts` (`reserveSources`, `acceptReceivedSource`, `dismissSourceError`) owns slot locks and transitions; `packages/db/src/chat-history.ts` (`publishTurn`, `clearThread`) owns atomic question+answer persistence under `verifyScopeSnapshot(..., { lock: "share" })` and `generation_epoch` fencing.
  - *Dispatch*: `SourcesService` invokes injected `JOB_NOTIFIER` after `acceptReceivedSource` commits `Processing` + `jobs` row; `apps/api` never imports `apps/worker`.
  - *Cancellation & recovery*: `ChatController` aborts `AbortController` on `res.on("close")` and `ChatService` aborts active streams on `clearThread`; `D16` single-instance invariant preserved.
- **Simple CRUD rationale**: `SourcesController.list`/`get` and `ChatController.history`/`search` delegate through `SourcesService`/`ChatService` so operation enrichment, `C-02` inspection scope mapping, and thread/query validation stay in services.
- **Dependency review**: `apps/api/package.json` adds `@google/adk` (`2.5.0`), `@google/genai` (`^3.6.1`), and `zod` (`^4.6.7`). `packages/evals/package.json` adds `"@everlast-lm/api": "workspace:*"` in **`devDependencies`** (NOT `dependencies`, preserving `platform-cleanup.test.mjs` and `CC-09` harness rules). Zero production edges to `@everlast-lm/api` or `@everlast-lm/worker`; zero deep imports or wildcard exports.
- **Legacy exceptions**: None requested or added (`0` entries in `scripts/architecture-policy.json`).
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, and `pnpm lint` are available and run.

## Legacy Test Port Plan (`CC-02`, `DEV-08`)

| Legacy file (`v4.0-legacy`) | Destination in v4.5 | Scenarios | `DEV-08` adjustments |
| :- | :- | :- | :- |
| `apps/api/test/sources.test.ts` | `apps/api/test/sources.test.ts` | `SRC-01`..`SRC-08` + `403`-before-bytes | `createTestApp()` harness; `422 ValidationFailed` for schema rejections |
| `apps/api/test/workspace.test.ts` (`API-14`) | `apps/api/test/notebooks.test.ts` | `API-14` Failed dismissal | `createTestApp()` harness |
| `apps/api/test/chat.test.ts` | `apps/api/test/chat.test.ts` | `CHAT-01`..`CHAT-16`, `CHAT-LOG-01`, `OMEGA-991`, mid-stream SSE error | `createTestApp()` harness; `422 ValidationFailed` for message/search bounds (`400 EmptyScope` preserved) |
| `apps/api/test/chat-{verifier,context-scope,sanitize,routing,session-cleanup}.test.ts` | `apps/api/test/chat-*.test.ts` | Verifier, scope, sanitize, D23 routing, `CHAT-SESS-01..02` | Import paths updated to NestJS `apps/api/src/chat/*`; `CHAT-SESS-03` (`correctCode`) deferred to 4.5.4 |
| `packages/evals/test/release-v1*.test.ts` | `packages/evals/test/release-v1*.test.ts` | Gate v1.0 lifecycle & `EVI-01..05` deterministic evals | Driven through `@everlast-lm/api/testing` (`createTestApp`) |
| `apps/web/test/sources.spec.ts`, `chat.spec.ts`, `gate-v1.spec.ts` | `apps/web/test/e2e/{sources,chat,gate-v1}.spec.ts` | `SI-E01..07`, `GC-E01..08`, `GATE-1`, `GATE-3` (20/20) | Two-server Playwright harness (`scripts/serve-api.mjs` + `serve-web.mjs`) |
| `apps/web/test/layout.spec.ts`, `workspace.spec.ts` | `apps/web/test/e2e/{layout,workspace}.spec.ts` | Full `UI-E01..05`, `WM-E01` upload text, `WM-E05` capacity limit | Extend 4.5.1 E2E files with source/chat assertions |

## Project Structure

```text
packages/
├── contracts/src/       # Add sources.ts, chat.ts; extend endpoints.ts & index.ts (C-01..C-03 frozen)
├── db/src/              # Add sources/{source-mappers,source-repository}.ts, chat/{chat-mappers,chat-repository}.ts
└── evals/               # Restore runner.ts, deterministic-models.ts, test/release-v1*.test.ts (devDep @everlast-lm/api)

apps/
├── api/src/             # Add cloud/, sources/, chat/; extend app.module.ts & testing/index.ts
└── web/src/             # Extend proxy.ts, lib/api/client.ts; add features/{sources,chat}/ & wire workspace-page/shell

scripts/
├── serve-api.mjs        # Upgrade E2E backend harness with LocalObjectStorage, HashingTestEmbedder, FixtureModel & worker drainer
├── lint.mjs / package.json / .github/workflows/ci.yml  # Ensure @everlast-lm/api builds before tsc -b / evals
└── type-proofs/         # Add P6-source-column-rename.patch & P7-source-status-variant.patch
```

**Structure & File Ownership Decision**: All changes are scoped to the directories listed above inside worktree `.worktrees/017-core-grounded-workspace`. No edits to `packages/contracts` `C-01..C-03` schemas, no DB migrations, and no edits to `apps/worker` or `apps/render` production code.

## Complexity Tracking

No Constitution Check violations or legacy architecture exceptions.

## Analyze Decisions (2026-12-10, `/speckit-analyze`)

0 CRITICAL, 0 HIGH findings across `spec.md`, `plan.md`, `tasks.md`, `data-model.md`, `contracts/*`, and upstream `package_4_5_2_core_grounded_workspace.md`:
- `CC-01`–`CC-09`: all 9 gates pass (`check-spec-integrity`: 0 findings; `check:kpi-sanity --include-specs`: 0 failures, 0 warnings; `check:architecture-artifacts`: 0 findings).
- Harness boundary (`FR-PL-01`, `CC-09`, `platform-cleanup.test.mjs`): `@everlast-lm/api` is added ONLY to `packages/evals/package.json` `devDependencies` (never `dependencies`), and `apps/api` exports ONLY `./testing`.
- Build-order guarantee (`T003`): `apps/api` builds `./testing` before `tsc -b --noEmit`, `pnpm typecheck`, and Vitest eval/integration runs so clean throwaway worktrees (`type-proofs.mjs`) and CI jobs resolve `@everlast-lm/api/testing`.

## Implementation Decisions (2026-12-10, Convergence)

- `apps/api/package.json` `./testing` exports adds `"source": "./src/testing/index.ts"` ahead of `types`/`import`/`default` so `scripts/check-architecture.mjs` resolves `@everlast-lm/api/testing` to scanned source (`apps/api/src/testing/index.ts`) both before and after `apps/api` builds while Node, Vitest, and `tsc` continue resolving `./dist/testing/index.{js,d.ts}` (preserving `FR-PL-01`/`FR-012` single `./testing` export and zero `unscanned-module` or `D21` exceptions).
- `WorkspacePage` (`apps/web/src/features/workspace/workspace-page.tsx`) caches already-authorized `(sourceId, revision)` `InspectorContentDto` responses in memory (`inspectorCacheRef`, pruned when the source list refreshes) so repeated citation navigation in `GATE-3` meets `<= 300 ms` P95.
- `specs/017-core-grounded-workspace/contracts/web-ui.md` synchronized with exact implemented and E2E selectors (`sources-pill`, `send`, `select-sources-prompt`, `message-user`, `message-assistant`, `chat-search`, `search-hit`, `no-search-results`, `clear-chat`, `inspector-scroll`).
- `GroundedDraft` implements Subset A (`status: "answered" | "not_in_sources"` + `missing_topic`; `compute`/`clarify` arrive in Package 4.5.4).

## CC-09 Final-Diff Evidence (2026-12-10)

- **Module boundaries**: Feature modules stay encapsulated inside `apps/api/src/{cloud,sources,chat}/`, `packages/db/src/{sources,chat}/`, `packages/contracts/src/{sources,chat}.ts`, `apps/web/src/features/{sources,chat,workspace}/`, and `packages/evals/src/`.
- **Dependency directions**:
  - `apps/api` → `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud` (`devDependencies`: `@everlast-lm/testkit`, `@everlast-lm/worker`).
  - `apps/web` → `@everlast-lm/contracts` only (`devDependencies`: `@everlast-lm/testkit` for UI tests; `fetch` isolated to `apps/web/src/lib/api/client.ts`; `process.env` isolated to `apps/web/src/proxy.ts` and `app/layout.tsx`).
  - `packages/evals` → `@everlast-lm/api` in `devDependencies` only, consuming only `@everlast-lm/api/testing`.
  - No production package under `packages/*` imports `apps/*`; no cross-app production imports; no `D21` exceptions added or modified in `scripts/architecture-policy.json`.
- **Explicit exports**: `apps/api/package.json` exports only `./testing`; `packages/contracts` and `packages/db` expose explicit non-wildcard exports.
- **Workflow & boundary owners**: `SourcesController`/`ChatController` own HTTP/SSE transport, Zod/envelope serialization, and auth/ownership guards; `SourcesService`/`ChatService` own ingestion orchestration, quota/context planning, ADK grounding, and deterministic verification; `packages/db` repositories own Kysely SQL, transactions, and row locks.
- **Architecture gate results vs `release/v4.5`**: `pnpm check:architecture --base-ref release/v4.5` (`0 finding(s); 0 exact legacy exception(s)`), `pnpm check:architecture-artifacts --base-ref release/v4.5` (`0 finding(s)`), and `pnpm test:architecture` (72 passed, 0 failed).


## CC-09 Review-Remediation Evidence (PR #230, 2026-12-11)

- **Scope**: Phase 8 tasks `T047`..`T052` (`tasks.md`). No new workspace dependency edges, exports or `scripts/architecture-policy.json` entries.
- **Workflow & boundary owners**: `SourcesService` owns the copied-text failure workflow (reserve → store → hand off, releasing the slot through the `failSource` adapter on failure) and maps admission errors to transport codes; `ChatService` maps query-embedding failures to `RetryableFailure`. `packages/db` owns all new SQL: lazy abandoned-upload expiry (`expireAbandonedUploads`, `ABANDONED_UPLOAD_SQL` in `quota.ts`, applied in `reserveSources`, `listNotebookSources` and the quota read) and the `publishTurn` unique-violation replay (`chat-history.ts`). Routes are unchanged.
- **Preserved invariants**: atomic slot reservation under the notebook lock (`FR-WM-07`), `attempt_id` idempotency, C-02 snapshot verification and `generation_epoch` fencing before publication (`publishTurn` still verifies both; the replay path only returns rows committed by the winning transaction).
- **Architecture gate results vs `origin/release/v4.5`**: `pnpm lint` with `ARCHITECTURE_BASE_REF=origin/release/v4.5` (`Architecture: 0 finding(s); 0 exact legacy exception(s)`, `Architecture artifacts: 0 finding(s)`).

## Workspace presentation follow-up (FR-UI-01, FR-UI-02, FR-PL-02, CC-09)

The presentation follows Astro's neutral surfaces, blue accent, Inter, and Space Grotesk. The
Next.js layout serves the fonts from the application origin. CSS Modules own feature layout, and
the existing viewport and preference state continue to select the panel layout and the theme. A bounded, scrollable source guide leaves room for the
cited passage as the guide loads (FR-SI-02, FR-SI-04, FR-GC-03).

| SRS IDs | Owner and paths | Responsibility and allowed dependencies | Composition and public interfaces | Regression evidence |
| --- | --- | --- | --- | --- |
| FR-PL-02, FR-UI-02 | Web foundation, apps/web/src/app/globals.css and apps/web/package.json | Common tokens and form defaults, plus two pinned external Fontsource packages with static CSS and font assets | Existing apps/web/src/app/layout.tsx imports globals.css. No new workspace dependency or exports. | Frozen installation, Next.js build and Playwright theme switching |
| FR-UI-01, FR-UI-02 | Web workspace, apps/web/src/features/workspace/ and apps/web/src/features/preferences/preferences.module.css | Panel geometry, header layout and menu styling. Existing components and responsive state own layout behavior. | Existing WorkspacePage composes WorkspaceShell and WorkspaceHeader. Component interfaces remain stable. | apps/web/test/e2e/layout.spec.ts and workspace-comfort.spec.ts cover panels, draft, citations, settings and themes |
| FR-UI-01, FR-PL-02 | Web features, apps/web/src/features/{chat,sources,studio,notes,home,sign-in}/ | Render existing state and callbacks with CSS Modules and the shared form and palette rules | Existing page and root layout wiring. No new imports between features. | Web component suite and existing source, report and note Playwright journeys |

Manual CC-09 review of the follow-up diff found only presentation changes and the two
browser-safe font assets. API calls, source scope, authorization, quota, cancellation, transactions,
and publication retain their existing owners and interfaces. No new legacy exceptions apply.

## Grounded chat transport hardening follow-up (FR-GC-01, FR-GC-02, FR-GC-08, NFR-SEC-01, CC-09)

Following the 2026-12-31 `dev` incident (four 60 s timeouts masked as `INVOCATION_ABORTED` and one 43.8 s Vertex EU `429`), `AdkGroundedModel` preserves `abortSignal.reason`, logs credential-masked HTTP error bodies with `server-timing` and `retry-after` on non-OK responses, aligns its default timeout with Studio (`120_000 ms`, also passed as `httpOptions.timeout` / `X-Server-Timeout`), and converts ADK's OpenAPI-style `responseSchema` to standard JSON Schema via the shared `toStandardJsonSchema` helper (`responseJsonSchema`, including `nullable: true` -> `type: [<type>, "null"]`). `countInput` counts `responseJsonSchema` bytes when present so guest metering stays accurate (`FR-GA-05`).

| SRS IDs | Owner and paths | Responsibility and allowed dependencies | Composition and public interfaces | Regression evidence |
| --- | --- | --- | --- | --- |
| FR-GC-01, FR-GC-02, NFR-SEC-01 | `packages/cloud/src/structured-generation.ts` | Adapter helper converting OpenAPI-style Gemini schemas (including `nullable: true`) to standard JSON Schema; no new dependencies | Re-exported via existing `packages/cloud/src/index.ts` (`export * from "./structured-generation.ts"`) as `toStandardJsonSchema` | `packages/cloud/test/structured-generation.test.ts` |
| FR-GC-01, FR-GC-02, FR-GC-08, NFR-SEC-01 | `apps/api/src/chat/model.ts` | Model adapter owning Vertex transport options, `responseJsonSchema` conversion, non-OK HTTP failure logging (masked via `@everlast-lm/telemetry`), timeout default (`120_000 ms`), and `abortSignal.reason` preservation | Existing `AdkGroundedModel` / `createGroundedModelFromEnv` wired in `apps/api/src/cloud/cloud.module.ts`; exports `DEFAULT_GROUNDED_MODEL_TIMEOUT_MS` | `apps/api/test/chat-routing.test.ts`, `apps/api/test/chat-session-cleanup.test.ts` |

No new package dependency edges, routes, SQL queries, or legacy architecture exceptions are introduced. Authorization, snapshot scoping (`C-02`), guest metering (`FR-GA-05`), cancellation, transactions, and publication keep their existing owners.

## Redacted HTTP failure logging follow-up (FR-GC-01, NFR-SEC-01, DEV-10, CC-09)

The transport hardening above logged up to 2,000 characters of the masked Vertex error body in every content mode. The upstream message can quote the request, and `DEV-10` allows content in logs in mode `full` only. Mode `redacted` now logs the numeric `error.code`, the `error.status` name and `error.details[].reason` names. Mode `full` also logs the credential-masked body, capped at 16 KiB.

| SRS IDs | Owner and paths | Responsibility and allowed dependencies | Composition and public interfaces | Regression evidence |
| --- | --- | --- | --- | --- |
| FR-GC-01, NFR-SEC-01 | `apps/api/src/chat/http-failure.ts` | Pure mapping from an upstream error body to log fields; depends on `@everlast-lm/telemetry` only | Module-local `describeHttpFailure`, called by `apps/api/src/chat/model.ts`; no public export | `apps/api/test/http-failure.test.ts`, `apps/api/test/chat-routing.test.ts` |

No new package dependency edges, routes, SQL queries or legacy architecture exceptions are introduced. Authorization, scoping, metering, transactions and publication are unchanged.
