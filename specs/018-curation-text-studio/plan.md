# Implementation Plan: Knowledge Curation & Text Studio (Package 4.5.3)

**Branch**: `018-curation-text-studio` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Package Source**: [`spec/requirements/v4.5/package_4_5_3_curation_text_studio.md`](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md) (rebuild of Packages 2.1–2.4 plus extraction of `packages/studio`)
**SRS IDs in Scope**: `FR-PL-01..03`, `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01..04`, `FR-ST-10`, `FR-ST-11`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01/02`, `NFR-EVAL-02/04`, `C-01`, `C-02`, `C-03` | **Release Gate**: `Gate v4.5` (Gate v2.0 items 1–3 on the local suites)
**Input**: Feature specification from `specs/018-curation-text-studio/spec.md`

## Summary

Package 4.5.3 rebuilds the v2 features (workspace comfort, Source Guides and chat control, notes, text reports)
on the NestJS backend and Next.js SPA (`D26`, `FR-PL-01..03`) and moves the whole Studio engine from
`apps/worker` into a new shared `packages/studio` (clarification Q2). The backend gains `PreferencesModule`,
`SourceGuidesModule` (with the `D16` Ready-transition watcher), `ChatControlModule` (overview, configuration,
follow-ups, feedback, save-note), `NotesModule` (CRUD, conversion, Note Assistant over the chat SSE path) and
`StudioModule` (report jobs inline in the API process, suggestions). `packages/db` gets Kysely-typed repositories
with explicit pools for every v2 table, a migration that turns the seven JSON-`record` tables into typed columns,
and drops the async-local-storage store selection and the in-memory notebook bridge. The frontend fills the Right
Panel (Notes, Studio), extends home, header settings, Source Inspector and chat. Gate v2.0 #1–#3 return as local
deterministic evals and Playwright journeys; type proofs P8–P9 extend `FR-PL-03`.

## Technical Context

**Language/Version**: TypeScript 7.0.2 (strict, ESM) on Node.js 26, pnpm workspaces; `apps/api` compiled with `tsc` (decorator metadata); other workspaces type-stripped; ESLint/architecture checker on pinned TypeScript 6
**Primary Dependencies**: NestJS 12.6, `@google/adk` 2.5.0 (grounded chat / Note Assistant), `@google/genai` ^3.6 (structured Flash-Lite and Flash report clients via `@everlast-lm/cloud`), Next.js 16.5 + React 19.3, Zod 4 (`packages/contracts`), Kysely 0.29 + `kysely-codegen` (`packages/db`), `@everlast-lm/notes` (Markdown normalizer/chunker), new `@everlast-lm/studio`; no new third-party runtime dependency
**Storage**: PostgreSQL 16 + `pgvector` (`D1`); migrations `0001`–`0014` kept; new `0015_v45_curation.sql` recreates `user_preferences`, `notebook_user_preferences`, `chat_configurations`, `message_feedback`, `message_followups`, `source_guides`, `notebook_overviews` with typed columns (no data kept, `DEV-08`); `notes`, `note_source_provenance`, `notebook_v2_metadata`, `guide_admissions`, `guide_primary_languages`, `studio_artifacts` kept; additive `0016_studio_request_id.sql` adds the nullable `studio_artifacts.request_id` replay key (implementation decision T052) ([data-model.md](data-model.md))
**Authentication & Residency**: `AuthGuard` + `NotebookOwnershipGuard` on every new route (Owner-only v1–v5); `D23` EU multi-region enterprise Gemini with keyless ADC: Flash-Lite (MINIMAL thinking) for guides, overview, follow-ups, suggestions, topic emoji; Flash (LOW thinking) for reports and chat/Note Assistant; region-map exception: None
**Testing**: Vitest 5 (`unit`, `integration`, `web` projects), `@nestjs/testing`, Playwright two-server journeys, `packages/evals` deterministic Gate v2.0 suites (`NFR-EVAL-02/04`), `scripts/type-proofs.mjs` (P0–P9), architecture checker
**Execution Model**: Deterministic pipelines for Source Guides, overview, follow-ups, report suggestions, topic emoji and all Studio generators (`C-03`); ADK `LlmAgent` only for grounded chat and the Note Assistant (interactive agentic loop); note conversion is a deterministic ingestion path
**Performance Goals**: Local (doubles): metadata `≤ 200 ms`, sort/view `≤ 100 ms` for 100 notebooks, theme `≤ 50 ms`, copy/feedback `≤ 200 ms`, save-to-note `≤ 300 ms`, auto-save `≤ 1.0 s`, note conversion `≤ 2.0 s` (`≤ 5,000` words), follow-ups `≤ 1.0 s`, suggestions `≤ 3.0 s`, overview `≤ 6.0 s`. Live in 4.5.5 only (`D24`/`DEV-07`): Source Guide `≤ 30.0 s` P95, reports `≤ 60.0 s` P95, length ratios `≤ 75%`/`≥ 125%`. `FR-NM-04` has no separate TTFT (clarified). `check:kpi-sanity`: 0 failures
**Constraints**: Code-point limits (note title `1–200`, custom instructions/prompts `1–5,000`, feedback comment `0–1,000`); note body `0–100,000` words; guide `≤ 350` words / topics `1–10` × `≤ 60` code points; per-source `200,000,000` bytes / `500,000` words for note-sources; `C-01..C-03` frozen; `apps/api` and `apps/worker` never import each other; `D16` single API instance and execution placement unchanged
**Within-Release Prerequisites**: 4.5.1 (`specs/016`, `96909fa`) and 4.5.2 (`specs/017`, `db91095`) merged on `release/v4.5`; inside the package: `FR-UI-02` language resolution precedes the language-sensitive generators; one save-note contract for `FR-GC-09`/`FR-NM-02`; `packages/studio` extraction precedes the report endpoints

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research | Post-Design | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Spec cites SRS IDs per requirement; clarifications Q1/Q2 flowed back to the Package 2.3 and 4.5.3 cards and SRS `DEV-07`; every research item, contract and table cites SRS IDs. Plan-level choices (typed-column migration, error codes, endpoints) stay within `DEV-08` freedom and are recorded in [research.md](research.md) and [contracts/](contracts/). |
| `CC-02` | **II. Test-First** | PASS | PASS | [Legacy Test Port Plan](#legacy-test-port-plan-cc-02-dev-08) lists the `v4.0-legacy` suites ported as failing tests before each implementation step; moved Studio tests characterize the extraction (not forced red); new limits (code-point boundaries, `5,000`/`5,001`, `350` words, `60` code points) get boundary tests. |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | Guides use a `C-02` singleton scope; overview, follow-ups, suggestions, reports and Note Assistant carry explicit non-empty `Ready` `active_source_ids`, capture `(source_id, revision)` at submission and re-verify before publication; cache keys include notebook, revisions, authorization and output language. |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | `D13` validation before display/publication for guides, overview, follow-ups (chunk IDs filtered to current scope), Note Assistant (chat verifier) and reports (refusal/`Failed`, no payload); `NFR-EVAL-04` leakage `= 0` in the restored Gate v2.0 evals. |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | New DTOs in `packages/contracts` domain files; `C-01..C-03` untouched; deterministic pipelines for guides/overview/follow-ups/suggestions/Studio; ADK only for chat and Note Assistant. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | Third package of `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5`, branched from `release/v4.5` (`db91095`); v3/v4 generator endpoints/UI left to 4.5.4/4.5.5; deferred items (`D5`, `D8`, `D10`) excluded. |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Guards before validation on every route; Owner-only; note conversion reserves slots atomically with uploads (`reserveSources`); `D23` enterprise endpoints with ADC, no developer API keys; sanitized logs (`NFR-SEC-01`); note Markdown sanitized on save. |
| `CC-08` | **Platform & Cost** | PASS | PASS | No new framework, datastore, service or runtime dependency; new workspace package only; `D16` placement unchanged; hobby-tier KPIs (`node scripts/check-kpi-sanity.mjs`: 0 failures, 0 warnings). |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS | PASS | Boundary inventory below; R1 debt (API using worker Studio code) resolved by `packages/studio`; 0 exceptions requested; checkers `test:architecture`, `check:architecture`, `check:architecture-artifacts` exist and run at implementation and on the final diff. |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `C-03`, `FR-ST-10/11`, `D12`, `D13` | `packages/studio/src/**` (moved from `apps/worker/src/studio/**` minus `handler.ts`) | workflow engine + generator pipelines + model adapters | `.` and `./testing` ([contracts/studio-package.md](contracts/studio-package.md)) | consumers `apps/api`, `apps/worker`, harnesses; depends on `contracts`, `db`, `cloud`, `@google/genai`, `zod` | `apps/api/src/studio/studio.module.ts`, `apps/worker/src/server.ts` | `packages/studio/test/**` (moved), `apps/api/test/studio-*.test.ts`, `studio-reports-gate.eval` |
| `FR-PL-01/03`, all slice FRs | `packages/contracts/src/{preferences,guides,chat-control,notes,studio}.ts`, extended `notebooks.ts`, `workspace.ts`, `chat.ts`, `errors.ts`, `endpoints.ts` | contract | DTO/request schemas, `ENDPOINTS` entries, error codes | all workspaces; depends on `zod` only | n/a | `packages/contracts/test/*.test.ts`; P9 |
| `FR-PL-03`, `FR-WM-02/03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04/05/07/09`, `FR-NM-01..04`, `FR-ST-10` | `packages/db/src/{preferences,guides,chat-control,notes,studio}/*-{repository,mappers}.ts`, `guide-admission.ts`, `note-sources.ts`, `studio-artifacts.ts`, `quota.ts` (reuse), migration `0015_v45_curation.sql` | adapter (SQL, transactions, locks, typed mappers) | repository functions taking `Kysely<DB>`/transaction; `StudioArtifactRepository` port + Postgres adapter | `apps/api`, `packages/studio`, `apps/worker`, harnesses | `apps/api/src/database/database.module.ts` | `packages/db/test/*.integration.test.ts`; P8 |
| `FR-WM-02/03`, `FR-UI-02` | `apps/api/src/preferences/{preferences.module,preferences.controller,preferences.service}.ts`; `apps/api/src/notebooks/*` (icon, opened, extended DTO) | transport + simple CRUD | `PreferencesModule` | `db`, `contracts`, `cloud` (topic emoji port) | `app.module.ts` | `apps/api/test/workspace-preferences.test.ts`, `notebooks.test.ts` |
| `FR-SI-02`, `FR-WM-02`, `D16` | `apps/api/src/source-guides/{source-guides.module,source-guides.controller,source-guides.service,guide-generator,ready-watcher.service}.ts` | transport + workflow (generation, admission, Ready hooks, restart sweep) | `SourceGuidesModule`, `GUIDE_GENERATOR`, `TOPIC_EMOJI_SELECTOR` tokens | `db`, `contracts`, `cloud` | `source-guides.module.ts`, `LifecycleModule` sweeps | `apps/api/test/source-guides/*.test.ts`, `guide-admission*.test.ts`, `source-guide-gate.eval` |
| `FR-GC-04/05/07/09`, `FR-NM-02` | `apps/api/src/chat-control/{chat-control.module,chat-control.controller,overview.service,follow-ups.service,chat-configuration.service,feedback.service}.ts`; `apps/api/src/chat/{prompt,model}.ts` (configuration + language injection) | transport + workflows | `ChatControlModule`, `STRUCTURED_MODEL` token | `db`, `contracts`, `cloud`, `notes` module (save-note) | `chat-control.module.ts` | `apps/api/test/chat-preferences.test.ts`, `chat-length-instruction.test.ts`, `chat-control.test.ts` |
| `FR-NM-01..04`, `FR-WM-07`, `C-01` | `apps/api/src/notes/{notes.module,notes.controller,notes.service,note-source.service,notes-assistant.service}.ts` | transport + workflows (CRUD, conversion with slot reservation, assistant via chat publication) | `NotesModule`, `NoteSourceService` (exported to `StudioModule`) | `db`, `contracts`, `@everlast-lm/notes`, `cloud` (`EMBEDDER`), `chat` module (model + verifier) | `notes.module.ts` | `apps/api/test/notes*.test.ts`, `notes-roundtrip.eval` |
| `FR-ST-10/11`, `C-03`, `D16` | `apps/api/src/studio/{studio.module,studio.controller,studio.service,studio-runtime}.ts` | transport + workflow (submit, retry, delete, convert, suggestions); runner wiring (`studio-runtime.ts`: repository, registry, `InlineStudioDispatcher`, access verifier) | `StudioModule`; tokens `STUDIO_REPOSITORY`, `STUDIO_REGISTRY`, `STUDIO_DISPATCHER` (`StudioDispatcher` port), `STUDIO_ACCESS` | `@everlast-lm/studio`, `db`, `contracts`, `notes` module (`NoteSourceService`), `preferences` module | `studio.module.ts` (inline dispatcher, `STUDIO_RESTART_SWEEPS` registered by `app.module.ts`) | `apps/api/test/studio-artifacts.test.ts`, `studio-convert.test.ts`, `studio-reports-gate.eval` |
| `FR-PL-02` + slice FRs | `apps/web/src/features/{home,preferences,sources,chat,notes,studio,workspace}/**`, `src/lib/api/client.ts`, `app/layout.tsx` | browser views + API client | components per [contracts/web-ui.md](contracts/web-ui.md) | `@everlast-lm/contracts` only; `fetch` only in `src/lib/api/**` | `app/notebook/[id]/page.tsx`, `app/page.tsx` | `apps/web/test/**`, `apps/web/test/e2e/*.spec.ts`; P9 |
| `Gate v2.0`, `NFR-EVAL-02/04` | `packages/evals/src/**`, `scripts/serve-api.mjs` | harness | eval runners, deterministic doubles | `@everlast-lm/api/testing`, `@everlast-lm/studio/testing`, `@everlast-lm/worker` (devDependencies) | `scripts/serve-api.mjs` | `packages/evals/test/{source-guide-gate,notes-roundtrip,studio-reports-gate}.eval.test.ts`, `pnpm test:e2e` |
| `FR-PL-03` | `scripts/type-proofs.mjs`, `scripts/type-proofs/P8..P9-*.patch` | CI tooling | CLI | dev tooling | `.github/workflows/ci.yml` | `scripts/test/type-proofs.test.mjs` |

- **Workflow ownership**:
  - *Authorization*: global `AuthGuard` + `NotebookOwnershipGuard` on every `:notebookId` controller; services
    re-check that notes/messages/artifacts belong to the notebook and caller; workers/runners re-verify notebook
    and source access before reading and publishing (`C-02`).
  - *Transactions & quota*: `packages/db` owns SQL and locks: `reserveSources` (shared with uploads) for note
    conversion, note-source `Ready` + chunks + provenance in one transaction, save-note idempotency via unique
    `(owner_id, source_message_id)`, feedback upsert/delete, guide admission under the existing
    owner→notebook→source lock order, artifact leases/fencing in the `StudioArtifactRepository` adapter.
  - *Dispatch*: `StudioService` creates the `Queued` artifact and hands it to the injected `StudioDispatcher`
    (inline in the API process, `D16`); `ReadyWatcherService` dispatches guides/topic emoji; no `apps/api` →
    `apps/worker` import.
  - *Cancellation & recovery*: `D16` sweeps in `LifecycleModule` (reports `Queued`/`Running` → `Failed`
    `GenerationError`; orphaned `GuidePending` dropped; orphaned admissions released) before listening; Note
    Assistant SSE aborts on client close like chat turns; reports have no cancel action.
  - *Publication*: report runner, guide generator and Note Assistant validate citations and re-check the snapshot
    immediately before writing the final row.
- **Simple CRUD rationale**: preferences (`GET/PATCH /api/preferences`, notebook preferences, icon, opened), note
  list/get/delete and chat configuration are single-statement reads/writes guarded by ownership; controllers call
  a thin service only where validation of language/emoji or idempotency needs domain logic; otherwise the service
  method is the repository call with authorization context (documented per method).
- **Dependency review** (planned edges): new workspace `@everlast-lm/studio`; `apps/api` adds `@everlast-lm/studio`,
  `@everlast-lm/notes`; `apps/worker` adds `@everlast-lm/studio` and removes its `./studio/*` exports;
  `packages/evals` adds `@everlast-lm/studio` (devDependency, `./testing`). No `apps/*` in any `packages/*`
  manifest; no wildcard exports; no new cycle (`studio` → `db`/`cloud`/`contracts`, none back).
- **Legacy exceptions**: None requested or added (`scripts/architecture-policy.json` stays at `0`).
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`
  and `pnpm lint` exist; results are recorded at implementation and on the final diff (not claimed here).
- **Implementation evidence (per story, recorded as implemented)**:
  - *US1/US2 (notes, Source Guides)*: `pnpm check:architecture` 0 findings, 0 legacy exceptions.
  - *US3 (Studio reports)*: `StudioController` owns transport only (scope parsing → `EmptyScopeError`/`422`);
    `StudioService` owns submit/retry/convert workflows; SQL stays in `PostgresStudioArtifactRepository`
    (`request_id` replay key, `0016`) and `sweepInterruptedStudioArtifacts`; the runtime ports are wired in
    `studio-runtime.ts` and handed over as one `STUDIO_RUNTIME` token; conversion reuses `NoteSourceService`
    (FR-NM-03 slot reservation); web Studio components call only the typed client. `pnpm check:architecture`
    0 findings; `check:architecture-artifacts` 0 findings against `release/v4.5`.
  - *US4 (notes, Note Assistant)*: `NotesController` owns SSE transport and body parsing (`EmptyScope` for
    comparison actions); `NotesAssistantService` owns the workflow and delegates model → verifier → atomic
    publication to `ChatService.runPreparedTurn` (no duplicated publication path); note-source reuse stays behind
    the `NoteSourceStore` port (`findReusable`); trusted action instructions and the output language travel as
    `GroundedModelInput.task`/`preferences.output_language`. Web editor/autosave/assistant components call only
    the typed client. `pnpm check:architecture` 0 findings.
  - *US5 (chat control)*: `ChatControlController` owns transport (scope parsing through the shared
    `common/scoped-body.ts`, also used by `StudioController`); `OverviewService`/`FollowUpsService` own the
    structured-generation workflows (C-02 capture, D13 chunk validation, scope-key caching, re-verification before
    storage); `ChatConfigurationService` and `FeedbackService` are authorized simple CRUD (single-row upsert behind
    `NotebookOwnershipGuard`, validation in the contract schema). SQL lives only in
    `packages/db/src/chat-control/chat-control-repository.ts` (explicit Kysely executor, typed mappers parsing JSONB
    with contract schemas). `ChatService` applies the stored configuration and effective language as
    `GroundedModelInput.preferences`; only the validated length enum reaches the system instruction (ADK
    `instruction` function over session state), style/custom text stay in the user payload. Feedback enums moved
    into `contracts/chat.ts` so chat history carries `feedback` without an import cycle. Web components call only
    the typed client. `pnpm check:architecture` 0 findings.
  - *US6 (report suggestions)*: `StudioController` adds the `report-suggestions` transport route;
    `ReportSuggestionsService` (separate from `StudioService`, which keeps its five dependencies) composes
    `ReportSuggestionService` + `structuredSuggestionModel` from `@everlast-lm/studio` over `STRUCTURED_MODEL`, with
    a `SourceGuideProvider` adapter over `getSourceGuide` (SQL stays in `packages/db/src/guides`). Dynamic/custom
    submissions reuse the existing create workflow (contract validation of `custom_prompt`). Web modal calls only
    the typed client. `pnpm check:architecture` 0 findings.
  - *US7 (workspace comfort)*: `PreferencesController`/`NotebooksController` own transport; `PreferencesService` and
    the icon/opened routes are authorized simple CRUD (single-row upserts behind `NotebookOwnershipGuard`, body
    validation in contract schemas → `422 InvalidEmoji`/`InvalidPreference`; rationale in the service header). The
    topic-emoji workflow is `TopicIconService` (claim → title/media type only → validated emoji → apply), invoked by
    `ReadyWatcherService` (D16, one instance) behind the `TOPIC_EMOJI_SELECTOR` port wired in `CloudModule`. SQL lives
    in `packages/db/src/preferences/notebook-metadata-repository.ts` (explicit executor; the notebook mappers attach
    metadata in `notebook-repository.ts`); the Ready touch of `notebooks.updated_at` stays inside the existing
    publication transaction (atomicity preserved). Web home/preferences components call only the typed client;
    theme state lives in `features/preferences/theme.ts`. `pnpm check:architecture` 0 findings.
  - *Phase 10 (legacy removal, T084–T086)*: the app-scoped v2 store selection is gone — `v2-persistence.ts`
    (`runWithV2Persistence`/`v2Pool`/`allowV2MemoryStores`), `poc-bridge.ts`, `package-v2-2.ts`, the legacy
    `notes.ts` store and `vitest.setup.ts` were deleted; the worker Studio handler/dispatcher call the runner, which
    holds its own explicit pool. The in-memory Studio and learning-progress doubles left the production barrel
    (`packages/db/src/index.ts` now lists those modules' exports explicitly) and are TEST-ONLY exports of
    `@everlast-lm/db/testing`. The Ready touch of `notebooks.updated_at` moved from inside the publication
    transaction to right after its commit: inside, the notebook row lock inverted the quota reservation lock order
    (`notebooks FOR SHARE` → `sources`) and deadlocked 20 concurrent uploads (`US1-I03`); publication atomicity and
    fencing are unchanged (the touch is metadata only). `pnpm check:architecture` 0 findings.
  - *T088 final-diff verification (2026-12-12)* — checker output: `pnpm test:architecture` 72/72,
    `pnpm check:architecture` 0 findings / 0 legacy exceptions, `check:architecture-artifacts --base-ref
    origin/release/v4.5` 0 findings, `pnpm lint` exit 0. Manual evidence (separate from the checkers): no
    `apps/*/src` import of another deployment app (`rg` over `@everlast-lm/(api|worker|web|render)` and relative
    `apps/` escapes: none); production packages import no app; the only package → app edges are the
    `@everlast-lm/evals` harness using the declared `@everlast-lm/api/testing` export (D25, allowed for harness
    code); no wildcard `exports` entry in any package manifest; `scripts/architecture-policy.json` unchanged
    against the base (0 exceptions); `PendingCurationRoute` is `never`; D16 single-instance, C-02 snapshot reads,
    publication atomicity and fencing preserved (the post-commit Ready touch is metadata only).
  - *Convergence (T090–T092)*: web-only changes inside `features/home`, `features/chat`, `features/preferences`
    and CSS modules; the output-language signal is a feature-local DOM event + hook in `features/preferences`
    (no new cross-feature store, no API change); theme colours are CSS custom properties in `app/globals.css`.
    `pnpm check:architecture` 0 findings.

### Post-merge fix: owner-row lock order (2026-12-13)

`FR-SI-02`, `FR-GC-01`, `FR-WM-01`, `CC-09`. A chat write's foreign-key checks take `KEY SHARE` on the notebook row
and then on the owner row. Guide admission, the primary-language claim (`packages/db/src/guide-admission.ts`) and
notebook create/delete (`packages/db/src/workspace/notebook-repository.ts`) locked the owner row `FOR UPDATE` first,
which deadlocked against it. They now lock the owner row `FOR NO KEY UPDATE`: owner writers still serialize, child
inserts are no longer blocked. Notebook row locks are unchanged. Persistence adapters only; no export, port,
dependency or workflow-ownership change. Regression: `packages/db/test/guide-admission.integration.test.ts`.

## Legacy Test Port Plan (`CC-02`, `DEV-08`)

| Legacy file (`v4.0-legacy`) | Destination in v4.5 | Scenarios | `DEV-08` adjustments |
| :- | :- | :- | :- |
| `apps/api/test/workspace-preferences.test.ts`, metadata cases of `workspace.test.ts` | `apps/api/test/workspace-preferences.test.ts`, `notebooks.test.ts` | icon, pins, sort data, theme/language prefs, precedence | `createTestApp()`; `422 InvalidEmoji`/`InvalidPreference` |
| `apps/api/test/source-guides/*.test.ts`, `source-guide-sync.test.ts`, `guide-admission-config.test.ts`, `guide-admission.integration.test.ts` | `apps/api/test/source-guides/*.test.ts` | Ready trigger, singleton scope, limits, retries, admission, topic emoji, D16 sweep | NestJS providers; watcher tick driven by harness |
| `apps/api/test/chat-preferences.test.ts`, `chat-length-instruction.test.ts`, overview/follow-up/feedback cases of `package-v2-2*.test.ts` | `apps/api/test/chat-control.test.ts`, `chat-preferences.test.ts`, `chat-length-instruction.test.ts` | overview cache/staleness, follow-up scope filter, configuration bounds, trusted routing, feedback | new paths; `PATCH` instead of `PUT` |
| `apps/api/test/notes*.test.ts` (6 files) | `apps/api/test/notes*.test.ts` | CRUD, sanitization, save-note idempotency, convert/quota/limits, assistant, round trip | new paths; `RevisionConflict`/`NoteReadOnly` codes |
| `apps/api/test/studio-artifacts.test.ts`, `studio-suggestions.test.ts`, report cases of `studio-runtime.integration.test.ts`, `studio-pr161-list.test.ts` | `apps/api/test/studio-*.test.ts` | submit/list/get/delete/retry/convert, snapshot fencing, sweep, suggestions states | report-only plugin filter (`422` for others) |
| `apps/worker/test/studio-*.test.ts` + generator tests (on `release/v4.5`) | `packages/studio/test/**` | engine and all generators (characterization) | import paths only |
| `packages/evals/test/source-guide-gate.eval.test.ts`, `notes-roundtrip.eval.test.ts`; existing `studio-reports-gate.eval.test.ts` | `packages/evals/test/*` | Gate v2.0 #1–#3, precision `1.0`, leakage `0` | driven through `@everlast-lm/api/testing` |
| `apps/web/test/workspace-preferences.test.ts`, `chat-control.test.ts`, `source-guide.test.ts`, `notes-*.test.ts`, `saved-response-note.test.ts`, `studio-panel.test.ts`, `studio-artifact-list.test.ts`, `studio-reports-modal.test.ts` | `apps/web/test/*.test.tsx` | component behaviour | React components; selectors per [contracts/web-ui.md](contracts/web-ui.md) |
| `apps/web/test/workspace-comfort.spec.ts`, `notes-roundtrip.spec.ts`, `studio-reports.spec.ts` | `apps/web/test/e2e/*.spec.ts` | journeys incl. Gate v2.0 #2/#3 | two-server harness |

## Project Structure

### Documentation (this feature)

```text
specs/018-curation-text-studio/
├── spec.md · plan.md · research.md · data-model.md · quickstart.md
├── contracts/{http-api,studio-package,web-ui,type-proofs}.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code

```text
packages/
├── studio/              # NEW: engine + all generator plugins moved from apps/worker/src/studio (minus handler.ts); tests moved
├── contracts/src/       # + preferences.ts, guides.ts, chat-control.ts, notes.ts, studio.ts; extend notebooks/workspace/chat/errors/endpoints; retire package-v2-*.ts once unused
├── db/
│   ├── migrations/0015_v45_curation.sql   # typed columns for the 7 record-blob tables
│   └── src/{preferences,guides,chat-control,notes,studio}/   # Kysely repositories + mappers; remove v2-persistence.ts, poc-bridge.ts, in-memory stores
├── notes/               # reuse (normalizer, chunker, ingest); adapt to explicit pools
└── evals/               # restore source-guide-gate, notes-roundtrip; rewire studio-reports-gate

apps/
├── api/src/             # + preferences/, source-guides/, chat-control/, notes/, studio/; extend notebooks/, chat/, lifecycle/, testing/
├── worker/src/          # studio/handler.ts imports @everlast-lm/studio; studio/** removed; package exports trimmed
└── web/src/             # + features/{preferences,notes,studio}; extend home, workspace, sources, chat; layout theme script

scripts/
├── serve-api.mjs        # deterministic guide/overview/suggestion/report doubles
└── type-proofs/         # P8, P9
```

**Structure & File Ownership Decision**: All changes stay inside the directories above in worktree
`.worktrees/018-curation-text-studio`. Shared files edited in this package (serialized per Constitution
workflow): `packages/contracts`, `packages/db` migrations and generated types, root `package.json`/`pnpm-lock.yaml`
(new workspace), `.github/workflows/ci.yml` (only if the new package needs a build-order entry). `C-01..C-03`
schemas are not modified. `apps/render` untouched.

## Complexity Tracking

No Constitution Check violations or architecture exceptions.

| Gate / Decision | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `0015_v45_curation.sql` (design §7.5, `DEV-08`) | JSON `record` columns hide field changes from the `FR-PL-03` chain | Zod-parsed JSON keeps schema drift invisible to type-checking |
| `D16` Ready watcher in the API | ingestion runs in the worker; guides and topic emoji run in the API process | worker callback or `LISTEN/NOTIFY` add new transport/failure modes without user value |
