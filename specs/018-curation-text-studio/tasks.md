---
description: "Task list for package 4.5.3 — Knowledge Curation & Text Studio"
---

# Tasks: Knowledge Curation & Text Studio (Package 4.5.3)

**Input**: Design documents from `specs/018-curation-text-studio/` ([spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/http-api.md), [quickstart.md](quickstart.md))
**Package Source**: [`spec/requirements/v4.5/package_4_5_3_curation_text_studio.md`](../../spec/requirements/v4.5/package_4_5_3_curation_text_studio.md) + [`spec/requirements/README.md`](../../spec/requirements/README.md)
**SRS IDs in Scope**: `FR-PL-01..03`, `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01..04`, `FR-ST-10`, `FR-ST-11`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01/02`, `NFR-EVAL-02/04`, `C-01..C-03` | **Release Gate**: `Gate v4.5` (Gate v2.0 items 1–3 on the local suites)

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (0 clarification markers; 2 clarifications recorded), `research.md`, `data-model.md`, `contracts/`

**Tests**: MANDATORY (`CC-02`). Ported `v4.0-legacy` tests (`git show v4.0-legacy:<path>`) and new spec-derived tests precede the code they cover and must be observed failing (`Red`) first. A ported test may change only in paths, field names, status codes, error codes and the harness swap (`DEV-08`); each ported file records its legacy origin in a header comment. Tests moved with the Studio engine are characterization tests: they must pass before and after the move, changing only import paths.

**Task references**: qualify as `[018-curation-text-studio] T001` in commits and hand-offs.

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path.ts`

---

## Phase 1: Setup (Workspace Package, Dependencies, Build Order)

**Purpose**: Create the `@everlast-lm/studio` workspace, wire dependencies and keep build/typecheck/CI order valid (`FR-PL-01`, `C-03`, `CC-09`).

- [X] T001 Verify prerequisites: branch `018-curation-text-studio` from `release/v4.5` (`db91095`), `.specify/feature.json` points to `specs/018-curation-text-studio`, `pnpm install` succeeds, `pnpm db:test:up` gives a reachable `TEST_DATABASE_URL`, and record the baseline of `pnpm test:unit`, `pnpm test:integration`, `pnpm test:web`, `pnpm eval:deterministic`, `pnpm check:architecture` as a note under this task (`Gate v4.5`, `CC-06`) in `.specify/feature.json`, `specs/018-curation-text-studio/tasks.md`
  - Baseline (2026-12-11, before changes): unit 42 files / 194 tests; web 17 / 82; integration 101 files pass + 2 skipped (797 tests; `release-v1.integration` needs the `@everlast-lm/api` build first, then 3/3); evals 18 / 90; `check:architecture` 0 findings, 0 exceptions; `test:architecture` 72/72.
- [X] T002 Scaffold `packages/studio` (`@everlast-lm/studio`, private, `"type": "module"`, explicit `exports` for `.` and `./testing` per [contracts/studio-package.md](contracts/studio-package.md), dependencies `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@google/genai`, `zod`; devDependencies `@everlast-lm/testkit`, `vitest`, `typescript`), add `tsconfig.json` and project references in the root `tsconfig.json`, and register the package in the Vitest `unit`/`integration` projects (`C-03`, `CC-09`) in `packages/studio/package.json`, `packages/studio/tsconfig.json`, `tsconfig.json`, `vitest.config.ts`
- [X] T003 Add `@everlast-lm/studio` and `@everlast-lm/notes` to `apps/api/package.json` `dependencies`, `@everlast-lm/studio` to `apps/worker/package.json` `dependencies`, `@everlast-lm/studio` to `packages/evals/package.json` `devDependencies`; update `pnpm-lock.yaml`; confirm no `apps/*` appears in any `packages/*` manifest (`FR-PL-01`, `CC-09`) in `apps/api/package.json`, `apps/worker/package.json`, `packages/evals/package.json`, `pnpm-lock.yaml`
- [X] T004 Ensure `packages/studio` type-checks and builds before `apps/api` and `apps/worker` in `scripts/typecheck.mjs`, `scripts/lint.mjs` and the CI jobs that build `@everlast-lm/api` (`FR-PL-03`) in `scripts/typecheck.mjs`, `scripts/lint.mjs`, `.github/workflows/ci.yml`
  - No script change needed: `packages/studio` is type-stripped source like `packages/notes`; the root `tsconfig.json` reference adds it to `tsc -b`; `pnpm typecheck` and `pnpm lint` pass.

**Checkpoint**: `pnpm install`, `pnpm typecheck`, `pnpm test:architecture` and `pnpm test:scripts` pass with the empty package.

---

## Phase 2: Foundational (Studio Extraction, Schema, Contracts, Preferences/Language, Harness, Client)

**Purpose**: Everything every story needs: the shared Studio engine, typed v2 tables, the new contract domain files and endpoints, the language resolver (prerequisite of all language-sensitive generators), explicit-pool v2 persistence, `./testing` doubles and the typed web client.

**⚠️ CRITICAL**: No user story work begins until Phase 2 is complete.

### Studio engine extraction (`C-03`, `CC-09`; clarification Q2)

- [X] T005 Characterize before moving: run `apps/worker/test/studio-*.test.ts`, `mindmap`, `data-table`, `flashcards`, `quiz`, `infographic`, `slide-deck`, `learning-overview` tests and `packages/evals/test/studio-*.test.ts` on the unmodified branch and record pass counts (`C-03`, `FR-ST-10`) in `specs/018-curation-text-studio/tasks.md` (note under this task)
  - Characterization: the moved suites (27 test files + `studio-fixtures.ts`) pass unchanged from `packages/studio/test/`; `studio-pr161-review`, `studio-structure-lifecycle`, `studio-structure-startup` and `studio-context-streaming` stay in `apps/worker/test/` (they exercise `server.ts`, `handler.ts`, `jobs.ts` or `packages/db` only).
- [X] T006 `git mv` the engine and all generators from `apps/worker/src/studio/**` to `packages/studio/src/**` except `handler.ts` (registry, runner, dispatcher, durable-runner, evidence, reduce, context-plan, context-cache, reports/, mindmaps/, tables/, flashcards/, quizzes/, infographics/, slides/, learning-overview/), fixing only relative imports (`C-03`, `D12`, `D13`) in `packages/studio/src/**`
- [X] T007 `git mv` the engine and generator tests plus `studio-fixtures.ts` from `apps/worker/test/` to `packages/studio/test/`, changing only import paths; tests that exercise `apps/worker/src/studio/handler.ts` or `apps/worker/src/jobs.ts` (e.g. `studio-structure-lifecycle.test.ts`) stay in `apps/worker/test/` and import the engine from `@everlast-lm/studio` (`C-03`, `CC-02`) in `packages/studio/test/**`, `apps/worker/test/**`
- [X] T008 Implement explicit public entrypoints `packages/studio/src/index.ts` (`.`) and `packages/studio/src/testing.ts` (`./testing`: deterministic report model, deterministic suggestion model, fixture helpers) exactly as listed in [contracts/studio-package.md](contracts/studio-package.md); no wildcard exports (`C-03`, `CC-09`) in `packages/studio/src/index.ts`, `packages/studio/src/testing.ts`
- [X] T009 Replace the bridge lookup `getNotebookOwner` in the durable runner with the owner read from the artifact row through `StudioArtifactRepository` (no `runWithV2Persistence` / `poc-bridge` dependency) and add a failing-then-passing test (`C-03`, `D16`, `FR-PL-03`) in `packages/studio/src/durable-runner.ts`, `packages/studio/test/studio-durable-runner.test.ts`
- [X] T010 Rewire the worker: `apps/worker/src/studio/handler.ts` and `apps/worker/src/server.ts` import from `@everlast-lm/studio`; remove the `./studio/*` subpath exports from `apps/worker/package.json` (`C-03`, `CC-09`) in `apps/worker/src/studio/handler.ts`, `apps/worker/src/server.ts`, `apps/worker/package.json`
- [X] T011 [P] Rewire harnesses from `@everlast-lm/worker/studio/*` to `@everlast-lm/studio` / `@everlast-lm/studio/testing` (`NFR-EVAL-02`, `C-03`) in `packages/evals/src/studio-gate.ts`, `packages/evals/src/studio-structure-eval.ts`, `packages/evals/test/studio-reports-gate.eval.test.ts`
- [X] T012 Verify the extraction: T005 suites pass with identical counts from their new locations; `pnpm check:architecture` reports `0` findings and `0` exceptions; `rg "@everlast-lm/worker/studio"` returns nothing (`C-03`, `CC-09`) in `packages/studio/test/**`, `scripts/architecture-policy.json` (unchanged)
  - After the move: unit 194/194 (moved unit paths updated in `vitest.config.ts`), integration 102 files pass + 2 skipped (799 tests, +1 file from T009), evals 90/90, `check:architecture` 0 findings / 0 exceptions, no `@everlast-lm/worker/studio` import left; `scripts/eval-v3-studio.mjs` and `docs/architecture-refactoring-baseline.md` repointed.

### Schema: typed columns for v2 record tables (`FR-PL-03`, `DEV-08`; research R5)

- [X] T013 Write a failing schema test asserting the typed columns of [data-model.md](data-model.md) for `user_preferences` (`theme` "`light` \| `dark` \| `system` (default `system`)", `input_language` "`auto` or a supported BCP-47 tag (default `auto`)", `output_language` nullable), `notebook_user_preferences` (`is_pinned` "boolean default false", `last_opened_at`, `input_language`, `output_language`), `chat_configurations` (`style`, `custom_instructions`, `response_length`), `message_feedback` (`rating`, `category`, `comment`, `created_at`), `message_followups` (`scope_key`, `output_language`, `followups`), `source_guides` (`status`, `summary_md`, `key_topics`, `supporting_chunk_ids`, `source_word_count`, `origin`, `failure_code`) and `notebook_overviews` (`overview_md`, `starter_prompts`, `supporting_chunk_ids`), including CHECK constraints for the enums and cascades to `notebooks` (`FR-PL-03`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04/05/07/09`) in `packages/db/test/v45-curation-schema.integration.test.ts`
- [X] T014 Implement forward migration `0015_v45_curation.sql` that drops and recreates the seven `record`-blob tables with the typed columns, keys and constraints of [data-model.md](data-model.md) (no data kept, `DEV-08`); keep `notes`, `note_source_provenance`, `notebook_v2_metadata`, `guide_admissions`, `guide_primary_languages`, `studio_artifacts` unchanged (`FR-PL-03`) in `packages/db/migrations/0015_v45_curation.sql`
- [X] T015 Regenerate `packages/db/src/generated/db.ts` with `pnpm db:types` and confirm `pnpm db:types:check` passes (`FR-PL-03`) in `packages/db/src/generated/db.ts`
  - *Evidence*: `0015_v45_curation.sql` applied; schema test 10/10 Red → Green; `pnpm db:types` regenerated `generated/db.ts`. Implementation decisions (flowed back to [data-model.md](data-model.md)): columns follow the existing contract DTOs — `source_guides` keeps `ready_at`/`generated_at` and has no `origin` column (the `guide_admissions` ledger records on-demand starts); `notebook_overviews` stores `output_language`, `source_revisions`, `generation_parameters`, `generated_at`; `message_followups` stores `source_revisions` and chips `{ text, supporting_chunk_ids }` with PK (`notebook_id`, `user_id`, `message_id`, `output_language`) and no FK on `message_id` (cleared with the chat); feedback/follow-up `category`/`custom_instructions` iff-CHECKs. `v2-schema.integration.test.ts` seeds ported to typed columns (5/5). Expected Red until their story rewrites: `package-v2-2.pg`, `source-guide-sync`, `scoped-guides`, `code-execution-history` (T041/T066).

### Contracts (`packages/contracts`; [contracts/http-api.md](contracts/http-api.md))

- [X] T016 [P] Write failing contract tests for the new schemas and boundaries: notebook DTO extension (`icon_emoji`, `icon_source`, `ready_source_count`, `is_pinned`, `last_opened_at`), user/notebook preference bodies (40 output tags, `auto` input, theme enum), Source Guide DTO (status union, `≤ 350` words, `1–10` topics × `≤ 60` code points), overview (`3–5` starter prompts × `≤ 120` characters), follow-ups (`0–3` × `≤ 100` characters), chat configuration (`custom_instructions` `5,000` accepted / `5,001` rejected / empty Custom rejected), feedback (comment `1,000` accepted / `1,001` rejected), notes (`title` `1–200` code points, body `0–100,000` words, `note_ids` `1–50` for the assistant), Studio create (`custom_prompt` `1–5,000`, `plugin_type: report` only) and suggestions states (`FR-PL-01`, `FR-WM-02/03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04/05/07/09`, `FR-NM-01..04`, `FR-ST-10/11`) in `packages/contracts/test/curation.test.ts`
- [X] T017 [P] Implement `preferences.ts` (theme, language tags, user/notebook preference DTOs and bodies) and extend `NotebookDtoSchema` in `notebooks.ts` (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`) in `packages/contracts/src/preferences.ts`, `packages/contracts/src/notebooks.ts`
- [X] T018 [P] Implement `guides.ts` (Source Guide DTO, status union `GuidePending` \| `GuideReady` \| `GuideFailed`) and `chat-control.ts` (overview, follow-ups, chat configuration, feedback, save-note bodies); extend `VisibleChatMessageSchema` with caller `feedback` in `chat.ts` (`FR-SI-02`, `FR-GC-04/05/07/09`) in `packages/contracts/src/guides.ts`, `packages/contracts/src/chat-control.ts`, `packages/contracts/src/chat.ts`
- [X] T019 [P] Implement `notes.ts` (`NoteDto`, `NoteSummaryDto`, create/update/convert/assistant bodies, assistant action enum `summarize` \| `outline` \| `related_ideas` \| `critique`) and `studio.ts` (artifact summary/detail DTOs over the unchanged `C-03` lifecycle, report subtypes `briefing_doc` \| `study_guide` \| `faq` \| `timeline` \| `dynamic` \| `custom`, suggestion DTO) (`FR-NM-01..04`, `FR-ST-10/11`, `C-03`) in `packages/contracts/src/notes.ts`, `packages/contracts/src/studio.ts`
- [X] T020 Add the new error codes `NoteNotFound`, `NoteReadOnly`, `RevisionConflict`, `MessageNotFound`, `ArtifactNotFound`, `RetryNotAllowed`, `EmptyNoteContent` with their HTTP statuses and add every endpoint of [contracts/http-api.md](contracts/http-api.md) to `ENDPOINTS` (no `PUT`) (`FR-PL-01`) in `packages/contracts/src/errors.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/src/index.ts`
  - *Evidence*: Contracts 22 files / 308 tests green (`curation.test.ts` 17 Red → Green, now in the `unit` project). `package-v2-1..4.ts` renamed to `preferences.ts`/`chat-control.ts`/`notes.ts`/`studio.ts` (git mv, single definition), guide schemas split into `guides.ts`; legacy input schemas replaced by HTTP bodies (`CreateNoteBodySchema`, `UpdateNoteBodySchema`, `ConvertNotesToSourceBodySchema`, `NoteAssistantBodySchema`). Decisions: `NotebookDtoSchema` extension lands with its repository in T079 and the caller `feedback` field of `VisibleChatMessageSchema` with T066/T067 (schemas `NotebookWorkspaceMetadataSchema`/`MessageFeedbackSummarySchema` exist now) so every checkpoint stays type-green; the Note Assistant SSE route stays outside `ENDPOINTS` like chat turns (client method `streamNoteAssistant`); follow-up chips use the existing field `text`, suggestions the existing `ReportSuggestionsResultSchema` states, save-note the frozen shared `SaveResponseNoteResponseSchema`. `apps/api/test/endpoint-types.test.ts` carries an explicit `PendingCurationRoute` ratchet that each story shrinks; T088 asserts it is `never`. `CurationError` maps the seven new codes to their statuses.

### Persistence: explicit pools, preferences and language resolution (`FR-UI-02`, `FR-PL-03`; research R4, R7)

- [X] T021 Write failing repository/mapper tests for user and notebook preferences (defaults, patch semantics, Owner-only notebook language), `last_opened_at` without touching `updated_at`, and the effective output language precedence "`explicit job language > notebook > user default > supported Accept-Language > en-US`" (`FR-UI-02`, `FR-WM-03`, `FR-PL-03`) in `packages/db/test/preferences-repository.integration.test.ts`
- [X] T022 Implement Kysely preference repositories and typed mappers taking an explicit `Kysely<DB>`/transaction, plus the pure resolver reuse from `packages/contracts` (`FR-UI-02`, `FR-PL-03`) in `packages/db/src/preferences/preferences-repository.ts`, `packages/db/src/preferences/preferences-mappers.ts`, `packages/db/src/index.ts`
  - *Evidence*: `packages/db/src/preferences/` (explicit `Kysely<DB>`), `pickSupportedOutputLanguage` (Accept-Language, q-weights, primary-subtag fallback) in contracts; T021 11/11 green (Red by missing exports). Legacy record-blob `workspace-preferences.ts` and its two tests removed (no production consumer; dead after 0015): its notebook-metadata cases (icon claim, topic icon, overview sort) are ported in T079 from `git show db91095:packages/db/test/workspace-preferences.pg.integration.test.ts`. `touchNotebookModified` case ported to `touchNotebookContentModified` in `v2-bridge.integration.test.ts`. `pnpm typecheck` exit 0.

### API foundation and harness (`apps/api`)

- [X] T023 Write failing tests for new DI tokens and `./testing` overrides (`STRUCTURED_MODEL` for guides/overview/follow-ups/suggestions, `GUIDE_GENERATOR`, `TOPIC_EMOJI_SELECTOR`, `REPORT_MODEL`, `STUDIO_DISPATCHER`, `READY_WATCHER_INTERVAL_MS`, guide admission limits `2` concurrent / `20` per rolling hour as configurable positive integers) and for `EffectiveLanguageService` reading stored preferences plus `Accept-Language` (`FR-PL-01`, `FR-UI-02`, `NFR-EVAL-02`) in `apps/api/test/curation-module.test.ts`
- [X] T024 Implement all T023 DI tokens, `EffectiveLanguageService` and `AppOverrides` extensions with deterministic defaults from `@everlast-lm/studio/testing` and a structured-generation double; keep ADC-only production adapters (`D23`) (`FR-PL-01`, `FR-UI-02`) in `apps/api/src/cloud/tokens.ts`, `apps/api/src/preferences/effective-language.service.ts`, `apps/api/src/testing/index.ts`
  - *Evidence*: `apps/api/test/curation-module.test.ts` 5/5 Red → Green. Tokens `STRUCTURED_MODEL`, `TOPIC_EMOJI_SELECTOR`, `REPORT_MODEL`, `CURATION_LIMITS` (defaults `2` / `20` / `2,000 ms`, positive integers enforced) in `CloudModule`; production defaults are the ADC adapters (`createVertexStructuredGenerationFromEnv`, `createVertexReportModelFromEnv`, `VertexTopicEmojiSelector`) with `503 RetryableFailure` fallbacks when no Vertex project is configured. Decisions: `GUIDE_GENERATOR` collapsed into `STRUCTURED_MODEL.generateSourceGuide` (one port, one double); `STUDIO_DISPATCHER` is provided by the Studio module in US6 (it needs the runner). `PreferencesModule` + `EffectiveLanguageService` added to `AppModule`; `@everlast-lm/api/testing` exports `DeterministicStructuredModel` and re-exports `DeterministicReportModel`. `pnpm check:architecture` 0 findings.

### Frontend client (`apps/web`)

- [X] T025 [P] (after T020) Write failing client tests for every new `ENDPOINTS` key including the Note Assistant SSE stream and `429 GuideAdmissionLimited` mapping (`FR-PL-02`) in `apps/web/test/api-client.test.ts`
- [X] T026 Extend the typed client (sole `fetch` caller) with the new endpoints and SSE parsing reuse for the Note Assistant (`FR-PL-02`) in `apps/web/src/lib/api/client.ts`, `apps/web/src/lib/api/errors.ts`
  - *Evidence*: Web 17 files / 86 tests green (T025: 4 new, 2 Red → Green; the generic `call` already covered the other two). SSE reader generalized over status/final schemas; `streamNoteAssistant` posts to `/notes/assistant`; `isRetryLater` marks `429 GuideAdmissionLimited`.

**Checkpoint**: Studio extracted with unchanged test counts; `0015` applied and types regenerated; contract tests green; preferences/language repository green; `pnpm check:architecture` `0` findings.

---

## Phase 3: User Story 1 — Save a Chat Answer, Convert It to a Source, and Cite It (Priority: P1) 🎯 MVP

**Goal**: One shared save-note contract, read-only saved-response notes that survive `Clear chat`, and note → `Ready` source conversion that the next turn cites (`FR-NM-02`, `FR-NM-03`, `FR-GC-09`, `FR-WM-07`, `C-01`, `C-02`, `Gate v2.0 #2`).

**Independent Test**: Save → clear → convert → select only the note-source → ask: the answer cites the note-source; quota, idempotency and limits rejected at the API and PostgreSQL boundary.

### Tests for User Story 1 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T027 [P] [US1] Port `v4.0-legacy` `apps/api/test/notes-saved-response.test.ts` + `notes-fixtures.ts`: title from the preceding user question trimmed to `200` code points or `"Saved response"`, citations copied, `origin_type: saved_response`, read-only, idempotent per `(user, message)` (`201` then `200`), body/path ID mismatch rejected, foreign notebook `403` before validation, `0`-citation answer stored cleanly, `convert-to-editable` copy (`FR-NM-02`, `FR-GC-09`, `FR-WM-04`) in `apps/api/test/notes-saved-response.test.ts`, `apps/api/test/notes-fixtures.ts`
- [X] T028 [P] [US1] Port `notes-convert.test.ts` and `notes-quota.integration.test.ts` (+ `notes-pg-support.ts`): one/selected/all conversion, `"Combined notes"` title, `display_order` ascending under titles, source title clamp at `100` code points with the full title as first heading, citation markers removed and kept as provenance, `N_max` (`50 / 50`) → `409 SourceQuotaExceeded`, `> 200,000,000` bytes / `> 500,000` words rejected without slot, empty content `422 EmptyNoteContent`, slot reserved atomically with uploads, a `5,000`-word note reaches `Ready` in `≤ 2.0 s` with the deterministic embedder (`FR-NM-03`, `FR-WM-07`, `C-01`, SC-002) in `apps/api/test/notes-convert.test.ts`, `apps/api/test/notes-quota.integration.test.ts`, `apps/api/test/notes-pg-support.ts`
- [X] T029 [P] [US1] Port `notes-roundtrip.integration.test.ts` and `packages/evals/test/notes-roundtrip.eval.test.ts` (TITAN-77 scenario through `createTestApp`; `citation_precision = 1.0`, `scoping_leakage_count = 0`) (`Gate v2.0 #2`, `NFR-EVAL-02/04`) in `apps/api/test/notes-roundtrip.integration.test.ts`, `packages/evals/test/notes-roundtrip.eval.test.ts`
- [X] T030 [P] [US1] Write failing note repository/mapper tests over the kept `notes` and `note_source_provenance` tables (unique `(owner_id, source_message_id)`, `revision` increment, `read_only` derived from `origin_type = saved_response`, provenance `origin_key` hash of sorted `(note_id, revision)`) and rewire `packages/db/test/notes*.test.ts`, `note-sources.integration.test.ts` to the explicit-pool API (`FR-NM-01..03`, `FR-PL-03`) in `packages/db/test/notes-repository.integration.test.ts`
- [X] T031 [P] [US1] Port `apps/web/test/notes-saved-response.test.ts`, `saved-response-note.test.ts` (+ `notes-fake-api.ts`) as React tests: `save-to-note` toast `"Saved to notes"`, disabled while pending, `saved-response-note` read-only with working `citation-badge`, `convert-to-source` disabled with tooltip `"Source limit reached"` at `N_max` and for empty content, saved note rendered `≤ 300 ms` after the save response (`FR-NM-02`, `FR-NM-03`, `FR-GC-09`, SC-002) in `apps/web/test/notes-saved-response.test.tsx`, `apps/web/test/saved-response-note.test.tsx`, `apps/web/test/notes-fake-api.ts`

### Implementation for User Story 1

- [X] T032 [US1] Implement note repositories and typed mappers (`NoteDto` with hydrated citations, deleted sources shown as `"Source deleted"`), save-note idempotent upsert, and note-source provenance with explicit pools (`FR-NM-01..03`, `FR-PL-03`) in `packages/db/src/notes/note-repository.ts`, `packages/db/src/notes/note-mappers.ts`, `packages/db/src/note-sources.ts`
- [X] T033 [US1] Implement `NoteSourceService`: validate limits before reservation, `reserveSources`, build Markdown via `@everlast-lm/notes`, write `C-01` chunks + `source_pages` + `Ready` + provenance in one transaction with `EMBEDDER`, release the slot on failure, reuse by `origin_key` (`FR-NM-03`, `FR-WM-07`, `C-01`, `D16`) in `apps/api/src/notes/note-source.service.ts`
- [X] T034 [US1] Implement `NotesService.saveFromMessage` / `convertToEditable`, the `ChatControlModule` skeleton hosting the `saveMessageAsNote` route (extended in T067), and the `convertNotesToSource`, `convertNoteToEditable`, `listNotes`, `getNote` routes behind `AuthGuard` + `NotebookOwnershipGuard` (`FR-NM-02`, `FR-NM-03`, `FR-GC-09`, `FR-PL-01`) in `apps/api/src/notes/notes.service.ts`, `apps/api/src/notes/notes.controller.ts`, `apps/api/src/notes/notes.module.ts`, `apps/api/src/chat-control/chat-control.controller.ts`, `apps/api/src/app.module.ts`
- [X] T035 [US1] Implement the Right Panel Notes host, notes list, saved-response view, `convert-to-editable`, conversion controls (single/selected/all) that select the new source in the requesting browser, and the chat toolbar `save-to-note` action (`FR-NM-02`, `FR-NM-03`, `FR-PL-02`) in `apps/web/src/features/notes/notes-panel.tsx`, `apps/web/src/features/notes/saved-response-note.tsx`, `apps/web/src/features/notes/convert-to-source.tsx`, `apps/web/src/features/chat/response-toolbar.tsx`, `apps/web/src/features/workspace/workspace-shell.tsx`
- [X] T036 [US1] Port `apps/web/test/notes-roundtrip.spec.ts` as a two-server Playwright journey with the deterministic doubles in `scripts/serve-api.mjs` (`Gate v2.0 #2`) in `apps/web/test/e2e/notes-roundtrip.spec.ts`, `scripts/serve-api.mjs`
  - Evidence (2026-12-11): US1 green — API `notes-saved-response`, `notes-convert`, `notes-quota.integration`, `notes-roundtrip.integration`, db `notes-repository.integration`, eval `notes-roundtrip.eval`, web `notes-saved-response`/`saved-response-note` (9 files / 34 tests); Playwright `notes-roundtrip.spec.ts` passed (`Gate v2.0 #2`). Decisions: note CRUD routes landed with T034 (T060 keeps the US4 tests); `NotSavedResponse` 409 added for `convert-to-editable` on a manual note; note bodies parsed after `NotebookOwnershipGuard` with a 4 MiB bounded reader (`isDeferredJsonBody`); `request_id` is the reservation `attempt_id`, concurrent replays join the in-flight conversion in process (D16). CC-09: `NotesModule` exports `NotesService` + `NoteSourceService`; `NOTE_SOURCE_STORE` wired in the module; SQL only in `packages/db/src/notes/*`, `note-sources.ts`. `pnpm lint` (incl. architecture checks) and `pnpm typecheck` exit 0.

**Checkpoint**: T027–T031 and T036 green; Gate v2.0 #2 passes locally.

---

## Phase 4: User Story 2 — Automatic Source Guide in the Source Inspector (Priority: P1)

**Goal**: Guide on every `Ready` transition through a `C-02` singleton scope in the effective output language, inspector card with topic chips, on-demand language variants under admission limits, `D16` sweep (`FR-SI-02`, `FR-UI-02`, `C-02`, `D16`, `Gate v2.0 #1`).

**Independent Test**: Deterministic guide double; assert trigger, singleton scope, persisted chunk IDs, limits, retries, `GuideFailed` non-blocking, admission `429`, topic-chip turn.

### Tests for User Story 2 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T037 [P] [US2] Port `apps/api/test/source-guides/package-v2-2.test.ts`, `package-v2-2-context.test.ts`, `package-v2-2-gemini.test.ts`, `package-v2-2-runtime.test.ts`, `ready-hooks-logging.test.ts` and top-level `package-v2-2.test.ts` / `package-v2-2-runtime.test.ts` guide cases: trigger per `Ready` transition, singleton scope `[source_id]`, `< 50` words → one sentence and `1–3` topics, reject (never truncate) summary `> 350` words, `> 10` topics (`> 3` below 50 words) or a topic `> 60` code points, retries `100 ms` then `200 ms` (3 attempts) for transient errors only, `GuideFailed` keeps text readable, sanitized logs (`FR-SI-02`, `DEV-07`, `NFR-SEC-01`) in `apps/api/test/source-guides/*.test.ts`
- [X] T038 [P] [US2] Port `source-guide-sync.test.ts`, `guide-admission-config.test.ts`, `guide-admission.integration.test.ts`: on-demand language variant, per-notebook `2` concurrent / `20` starts per rolling hour (configurable positive integers), reuse without charging, `429 GuideAdmissionLimited`, `Ready` guides bypass the ledger; `D16` sweep drops orphaned `GuidePending` and releases admissions keeping start times (`FR-SI-02`, `FR-UI-02`, `D16`) in `apps/api/test/source-guides/source-guide-sync.test.ts`, `apps/api/test/source-guides/guide-admission-config.test.ts`, `apps/api/test/source-guides/guide-admission.integration.test.ts`
- [X] T039 [P] [US2] Port `packages/evals/test/source-guide-gate.eval.test.ts` through `createTestApp` (guide triggered on `Ready`, inspector not blocked, chunk IDs within the source) (`Gate v2.0 #1`, `NFR-EVAL-02/04`) in `packages/evals/test/source-guide-gate.eval.test.ts`
- [X] T040 [P] [US2] Port `apps/web/test/source-guide.test.ts`: collapsible `source-guide` card above the text, pending/failed states, `topic-chip` sends a grounded turn or shows `select-sources-prompt` when the source is not selected, `source-guide-limited` on `429` (`FR-SI-02`) in `apps/web/test/source-guide.test.tsx`

### Implementation for User Story 2

- [X] T041 [US2] Implement guide repositories and typed mappers over the recreated `source_guides` (PK `(source_id, revision, output_language)`) and rewire `guide-admission.ts`, `sweepOrphanedSourceGuides` and `packages/db/test/{scoped-guides,source-guide-sync,guide-admission}.integration.test.ts` to explicit pools (`FR-SI-02`, `FR-PL-03`, `D16`) in `packages/db/src/guides/guide-repository.ts`, `packages/db/src/guides/guide-mappers.ts`, `packages/db/src/guide-admission.ts`
- [X] T042 [US2] Implement `GuideGenerator` (deterministic pipeline: `C-02` singleton read, Flash-Lite structured output via `STRUCTURED_MODEL`, `D13` chunk-ID validation, limit validation without truncation, retry policy) and `SourceGuidesService` (read, on-demand admission) (`FR-SI-02`, `C-02`, `D13`, `D23`) in `apps/api/src/source-guides/guide-generator.ts`, `apps/api/src/source-guides/source-guides.service.ts`
- [X] T043 [US2] Implement `ReadyWatcherService` (bounded interval, started after restart sweeps in `onApplicationBootstrap`, stopped on shutdown, in-flight identity dedup, Ready hooks: guide in the primary language; topic emoji handled in US7) and register the guide/admission sweeps in `LifecycleModule` before listening (`FR-SI-02`, `D16`) in `apps/api/src/source-guides/ready-watcher.service.ts`, `apps/api/src/source-guides/source-guides.module.ts`, `apps/api/src/lifecycle/lifecycle.module.ts`
- [X] T044 [US2] Implement `getSourceGuide` controller route (`AuthGuard` + `NotebookOwnershipGuard`, `409 SourceNotReady`, `429 GuideAdmissionLimited`) (`FR-SI-02`, `FR-PL-01`) in `apps/api/src/source-guides/source-guides.controller.ts`
- [X] T045 [US2] Implement the `SourceGuideCard` in the inspector with topic chips wired to the chat send action and the select-sources prompt (`FR-SI-02`, `FR-PL-02`) in `apps/web/src/features/sources/source-guide-card.tsx`, `apps/web/src/features/sources/source-inspector.tsx`, `apps/web/src/features/workspace/workspace-page.tsx`
- [X] T046 [US2] Add a Playwright journey: upload → `Ready` → guide card → topic chip sends a turn (`Gate v2.0 #1`) in `apps/web/test/e2e/source-guide.spec.ts`
  - Evidence (2026-12-11): US2 green — API `source-guides/{guide-generator,guide-admission-config,source-guides,guide-admission.integration}` (4 files / 21 tests), cloud `structured-generation` (Vertex adapter cases of `package-v2-2-gemini.test.ts`, 8 tests; the adapter lives in `packages/cloud`), db `guide-repository`, `scoped-guides`, `source-guide-sync`, `guide-admission` integration, eval `source-guide-gate.eval` (20 corpus samples in en-US/de-DE, ready rate 1.0, support precision 1.0, text readable while pending/failed; the live Flash-Lite `≤ 30.0 s` P95 run stays UNAVAILABLE here, Gate v4.5 run in 4.5.5), web `source-guide` (4 tests; web project 20 files / 93 tests), Playwright `source-guide.spec.ts` with `layout`/`notes-roundtrip` (13 passed). Legacy `source-guide-sync.test.ts` (GUIDE-RT-01/02) is covered by the D16 block of `guide-admission.integration.test.ts` (restart reuse, durable event older than the poll lookback). Decisions (flowed back to [contracts/http-api.md](contracts/http-api.md), [contracts/web-ui.md](contracts/web-ui.md), [research.md](research.md#r3--detecting-ready-transitions-in-the-api-fr-si-02-fr-wm-02-d16), [data-model.md](data-model.md)): a missing guide answers `200 GuidePending`; the watcher combines the keyset poll and durable publication events (no attempt cap), waits for `LifecycleService.swept` and drains in `beforeApplicationShutdown`; `readyWatcherBatchSize` joins `CurationLimits`; env `GUIDE_MAX_CONCURRENT`, `GUIDE_MAX_STARTS_PER_HOUR`, `READY_WATCH_INTERVAL_MS`; the select-sources prompt offers `select-inspected-source`; `scripts/serve-api.mjs` wires `DeterministicStructuredModel`. Evals import `apps/api/dist`: run `pnpm typecheck` (emits it) before the eval tests. CC-09: `SourceGuidesModule` exports `SourceGuidesService` + `ReadyWatcherService`; SQL only in `packages/db/src/guides/*`, `guide-admission.ts`, `source-sync.ts`; the controller owns transport only. Full `vitest run`: only the known Red remains (`package-v2-2.pg` chat-control 3 cases → T066, `code-execution-history` CE-HIST-DB-04). `pnpm lint` (incl. architecture checks), `pnpm typecheck`, `check-spec-integrity`, `check:kpi-sanity` pass.

**Checkpoint**: T037–T040 and T046 green; Gate v2.0 #1 passes locally.

---

## Phase 5: User Story 3 — Standard Text Reports on the Shared Studio Engine (Priority: P1)

**Goal**: Four report templates as `C-03` jobs inline in the API process, viewer with Copy/Delete/Convert, restart sweep (`FR-ST-10`, `C-02`, `C-03`, `D12`, `D13`, `D16`, `Gate v2.0 #3`).

**Independent Test**: Deterministic report model; all four templates reach `Completed` with required sections, valid citations, `Leakage = 0`; snapshot fencing, retry and sweep; Playwright covers the job row and viewer.

### Tests for User Story 3 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T047 [P] [US3] Port `apps/api/test/studio-artifacts.test.ts` and report cases of `studio-runtime.integration.test.ts`, `studio-pr161-list.test.ts`: submit (`202`, `Queued`, `request_id` replay), list/get/delete, required section keys per subtype (`briefing_doc` → `executive_summary`, `core_themes`, `key_takeaways`, `quotes`; `study_guide` → `topic_review`, `short_answer_questions`, `answer_key`, `essay_questions`, `glossary`; `faq` → ≥ 1 question/answer; `timeline` → `events`, `cast_of_characters`), Timeline without dates, `EmptyScope`, invalid citation or missing required section → `Failed` (`CitationValidationFailed`) without payload, insufficient evidence (`InsufficientEvidence`), snapshot change → `Failed` with `SourceChanged` (revoked access → `Unauthorized`), retry only from `Failed` (`409 RetryNotAllowed` otherwise) with fresh scope, non-report `plugin_type` → `422`, effective output language captured at submission and passed to the report model, `20 s` attempt deadline with ≤ 2 retries, restart sweep `Queued`/`Running` → `Failed` (`GenerationError`) before listening, custom prompts and report output absent from logs and failure messages (`FR-ST-10`, `C-02`, `C-03`, `D12`, `D13`, `D16`, `NFR-SEC-01`) in `apps/api/test/studio-artifacts.test.ts`, `apps/api/test/studio-runtime.integration.test.ts` — Evidence: Red 21/21 failing before routes existed, Green 24/24 with T048. Decision: a model that omits a required section is refused as `InsufficientEvidence` by the pipeline (never padded); runner-level `CitationValidationFailed` stays covered by `packages/studio/test/studio-validation.test.ts`. Retry is allowed only from `Failed`; replays return `202` with the first artifact.
- [X] T048 [P] [US3] Write a failing test for `convertArtifactToSource` (report saved as a note, then converted through `FR-NM-03`, quota shared) (`FR-ST-10`, `FR-NM-03`) in `apps/api/test/studio-convert.test.ts` — Evidence: Red before `convertToSource`, Green in the 24/24 run; added `409 ArtifactNotCompleted` (contracts/http-api.md).
- [X] T049 [P] [US3] Rewire `packages/evals/test/studio-reports-gate.eval.test.ts` to submit the four templates through `createTestApp` and assert `4/4` valid, `citation_precision = 1.0`, `scoping_leakage_count = 0` (`Gate v2.0 #3`, `NFR-EVAL-02/04`) in `packages/evals/test/studio-reports-gate.eval.test.ts` — Evidence: `packages/evals/src/studio-gate.ts` drives `POST …/studio/artifacts` on `createTestApp` (PostgreSQL); 4/4 green.
- [X] T050 [P] [US3] Port `apps/web/test/studio-panel.test.ts`, `studio-artifact-list.test.ts`: report tiles disabled with `0` selected sources, `"Generating <title>..."` row, `artifact-status-badge` exhaustive over the lifecycle, viewer `report-copy`, `report-delete` (confirm), `report-convert-to-source`, `report-retry` (`FR-ST-10`) in `apps/web/test/studio-panel.test.tsx`, `apps/web/test/studio-artifact-list.test.tsx` — Evidence: Red (modules missing), Green 10/10 (`apps/web/test/studio-panel.test.tsx`, `studio-artifact-list.test.tsx`); web project 103/103.
- [X] T051 [P] [US3] Rewire `packages/db/test/studio-artifacts*.test.ts` to the explicit-pool Postgres adapter (`C-03`, `FR-PL-03`) in `packages/db/test/studio-artifacts.test.ts`, `packages/db/test/studio-artifacts.pg.integration.test.ts` — Evidence: Red 2 failing (`findByRequestId`, mappers), Green 9/9; migration `0016_studio_request_id.sql` (data-model.md flow-back).

### Implementation for User Story 3

- [X] T052 [US3] Make the `studio_artifacts` Postgres adapter take an explicit pool, add typed artifact mappers to the contract DTOs, and keep `sweepInterruptedStudioArtifacts` (`C-03`, `FR-PL-03`, `D16`) in `packages/db/src/studio-artifacts.ts`, `packages/db/src/studio/studio-mappers.ts` — Evidence: `request_id` replay key + `StudioRequestConflictError`, `packages/db/src/studio/studio-mappers.ts`, sweep on Kysely `sql`; `pnpm db:types:check` current.
- [X] T053 [US3] Implement `StudioService` (submit with captured `(source_id, revision)` snapshot and effective output language, list/get/delete, retry as a new attempt, convert via `NotesService` + `NoteSourceService`) and `StudioModule` wiring `InlineStudioDispatcher` + `StudioJobRunner` from `@everlast-lm/studio` with the injected `REPORT_MODEL`; register the report sweep in `LifecycleModule` (`FR-ST-10`, `C-03`, `D16`) in `apps/api/src/studio/studio.service.ts`, `apps/api/src/studio/studio.module.ts`, `apps/api/src/lifecycle/lifecycle.module.ts`, `apps/api/src/app.module.ts` — Evidence: `apps/api/src/studio/{studio.service,studio-runtime}.ts`; single `STUDIO_RUNTIME` token (repository, registry, `StudioDispatcher` port, access verifier); 5 s shutdown drain.
- [X] T054 [US3] Implement the Studio controller routes `listStudioArtifacts`, `createStudioArtifact`, `getStudioArtifact`, `deleteStudioArtifact`, `retryStudioArtifact`, `convertArtifactToSource` (`FR-ST-10`, `FR-PL-01`) in `apps/api/src/studio/studio.controller.ts` — Evidence: `apps/api/src/studio/studio.controller.ts`; six keys removed from `PendingCurationRoute` (`endpoint-types.test.ts` 2/2).
- [X] T055 [US3] Implement the Studio section: report tiles, polled artifact list, exhaustive `artifact-status-badge` (`assertNever`), report viewer with Markdown + citation badges, copy, delete confirm, convert, retry (`FR-ST-10`, `FR-PL-02`) in `apps/web/src/features/studio/studio-panel.tsx`, `apps/web/src/features/studio/artifact-list.tsx`, `apps/web/src/features/studio/artifact-status-badge.tsx`, `apps/web/src/features/studio/report-viewer.tsx` — Evidence: `apps/web/src/features/studio/{studio-panel,artifact-list,artifact-status-badge,report-viewer}.tsx`; Markdown rendered as text nodes (no HTML injection), `[n]` → badges → Source Inspector.
- [X] T056 [US3] Port `apps/web/test/studio-reports.spec.ts` as a Playwright journey (four templates, viewer actions, convert-to-source) (`Gate v2.0 #3`) in `apps/web/test/e2e/studio-reports.spec.ts` — Evidence: `apps/web/test/e2e/studio-reports.spec.ts` 1/1 (four templates, viewer, citation, convert, delete); `scripts/serve-api.mjs` injects `DeterministicReportModel`.

**Checkpoint**: T047–T051 and T056 green; Gate v2.0 #3 passes locally.

---

## Phase 6: User Story 4 — Manual Notes and Note Assistant Operations (Priority: P2)

**Goal**: Markdown notes with debounced auto-save and offline draft recovery; four Note Assistant actions through the note-source snapshot and the grounded chat path (`FR-NM-01`, `FR-NM-04`, `FR-NM-03`, `C-02`, `D13`). Depends on US1 (`NoteSourceService`).

**Independent Test**: CRUD, sanitization, auto-save, revision conflicts; assistant snapshot conversion, reuse, quota failure, scope composition and `Note`-labelled citations.

### Tests for User Story 4 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T057 [P] [US4] Port `apps/api/test/notes.test.ts`: create as `"New note"`, title `1–200` code points (`0`/`201` rejected), body `0–100,000` words (`100,001` rejected), raw HTML and `javascript:` links removed on save, `PATCH` with stale `revision` → `409 RevisionConflict`, saved response → `409 NoteReadOnly`, delete, foreign notebook `403`, other-notebook note `404`, captured logs and error bodies never contain note titles or bodies (`FR-NM-01`, `FR-WM-04`, `NFR-SEC-01`) in `apps/api/test/notes.test.ts` — Evidence: `apps/api/test/notes.test.ts` 8/8 green on first run: CRUD, sanitization, revisions and read-only were already delivered by T034 (US1), so this port characterizes existing behavior (no Red phase possible; recorded per CC-02).
- [X] T058 [P] [US4] Port `apps/api/test/notes-assistant.test.ts`: `1–50` notes (`51` rejected), snapshot conversion before synthesis, reuse for unchanged revisions without a new slot, quota/conversion failure → error and no model call, Summarize/Outline use the note-source alone, Related/Critique add selected sources and `0` sources → `400 EmptyScope` without model call, result is a validated chat turn with `Note` labels in the effective output language, SSE `converting` → `synthesizing` → `final`, no note content or model output in logs/error events (`FR-NM-04`, `FR-NM-03`, `C-02`, `D13`, `NFR-SEC-01`) in `apps/api/test/notes-assistant.test.ts` — Evidence: Red 14/15 failing (route missing), Green 15/15 after T061.
- [X] T059 [P] [US4] Port `apps/web/test/notes-editor.test.ts`, `notes-pinboard.test.ts`, `notes-assistant-bar.test.ts`: `add-note` focuses content, debounced save `≤ 1.0 s`, flush on close, `note-save-status` states including `offline-draft` with recovery, delete confirm, assistant labels disclose the snapshot, Related/Critique prompt for sources (`FR-NM-01`, `FR-NM-04`) in `apps/web/test/notes-editor.test.tsx`, `apps/web/test/notes-pinboard.test.tsx`, `apps/web/test/notes-assistant-bar.test.tsx` — Evidence: Red (modules missing, pinboard 3/4 failing), Green 16/16 (`notes-editor`, `notes-pinboard`, `notes-assistant-bar`); web project 119/119.

### Implementation for User Story 4

- [X] T060 [US4] Implement note create/update/delete with sanitization, `display_order` from `notebook_v2_metadata.note_order_counter`, optimistic `revision`, and `notebooks.updated_at` touch (`FR-NM-01`, `FR-WM-02`) in `packages/db/src/notes/note-repository.ts`, `apps/api/src/notes/notes.service.ts`, `apps/api/src/notes/notes.controller.ts` — Evidence: implemented in T034 (`note-repository.ts` display order, revision, sanitization, `touchNotebookContentModified`); verified by T057.
- [X] T061 [US4] Implement `NotesAssistantService` (snapshot via `NoteSourceService`, wait for `Ready`, compose scope, run the grounded chat model + verifier + `publishTurn` with action-specific trusted instructions, `Note` citation labels) and the SSE route `runNoteAssistant` (`FR-NM-04`, `C-02`, `D13`) in `apps/api/src/notes/notes-assistant.service.ts`, `apps/api/src/notes/notes.controller.ts`, `apps/api/src/chat/chat.service.ts` — Evidence: `NotesAssistantService` (`prepare` before the stream: notes, comparison scope, language; `run`: `reuseOrConvert` → snapshot → note chunks (≤ 60) + retrieved comparison chunks → `ChatService.runPreparedTurn`), `GroundedModelInput.task/outputLanguage`, SSE route `POST /notes/assistant`; NFR-SEC-01 metadata-only logs.
- [X] T062 [US4] Implement the note editor (Markdown toolbar, debounced auto-save, local draft in `localStorage`, status indicator), note selection and the assistant bar posting the result into the chat thread (`FR-NM-01`, `FR-NM-04`, `FR-PL-02`) in `apps/web/src/features/notes/note-editor.tsx`, `apps/web/src/features/notes/notes-panel.tsx`, `apps/web/src/features/notes/note-assistant-bar.tsx`, `apps/web/src/features/notes/use-note-autosave.ts` — Evidence: `note-editor.tsx`, `use-note-autosave.ts` (500 ms debounce, `localStorage` draft, `saving/saved/error/offline-draft`), `markdown-toolbar.ts`, `note-assistant-bar.tsx`, `notes-panel.tsx` (add, delete confirm, 50-note cap), `Note` badge label (`citation-note-label`).

**Checkpoint**: T057–T059 green.

---

## Phase 7: User Story 5 — Chat Control: Overview, Follow-ups, Personas and Response Actions (Priority: P2)

**Goal**: Scope-keyed overview + starter prompts, scope-filtered follow-ups, chat configuration with trusted length routing, copy modes and feedback (`FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `C-02`, `NFR-SEC-02`).

**Independent Test**: Overview cache keys and stale hiding, follow-up scope filter, configuration validation and routing, feedback replace/clear; component tests for hero, chips, dialog, copy and popover.

### Tests for User Story 5 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T063 [P] [US5] Port overview/follow-up/feedback cases of `v4.0-legacy` `apps/api/test/source-guides/package-v2-2*.test.ts` and `package-v2-2*.test.ts`: overview `3–5` starter prompts `≤ 120` characters from `C-02` scope only, cache key (notebook, sorted revisions, authorization, output language), `EmptyScope`; follow-ups `0–3` × `≤ 100` characters with chunk IDs, out-of-scope chips dropped; feedback one record per user/message, replace, `DELETE` clears, comment `0–1,000` code points, category only for `down` (`FR-GC-04`, `FR-GC-05`, `FR-GC-09`, `C-02`) in `apps/api/test/chat-control.test.ts`
- [X] T064 [P] [US5] Port `apps/api/test/chat-preferences.test.ts` and `chat-length-instruction.test.ts`: styles `default` \| `learning_guide` \| `analyst` \| `custom`, `custom_instructions` `5,000` accepted / `5,001` and empty Custom rejected keeping the previous row, enum-selected system guidance for length, custom text stays user-turn data, grounding not overridable, concurrent requests independent, effective output language applied to answers, custom instructions never logged (`FR-GC-07`, `NFR-SEC-02`, `FR-UI-02`, `NFR-SEC-01`) in `apps/api/test/chat-preferences.test.ts`, `apps/api/test/chat-length-instruction.test.ts`
- [X] T065 [P] [US5] Port `apps/web/test/chat-control.test.ts`: `notebook-overview` + `starter-prompt` hidden on scope change, `overview-empty` text `"Add a source to get started"`, `follow-up-chip` hidden while streaming, configure dialog counter and indicator, `copy-with-citations` default / `copy-without-citations`, `"Copied to clipboard"`, feedback popover categories and active-thumb clearing, copy and feedback complete `≤ 200 ms`, follow-up chips shown `≤ 1.0 s` and overview `≤ 6.0 s` after the deterministic response (`FR-GC-04/05/07/09`, SC-005, SC-006) in `apps/web/test/chat-control.test.tsx`

### Implementation for User Story 5

- [X] T066 [US5] Implement chat-control repositories and typed mappers over the recreated `notebook_overviews`, `message_followups`, `chat_configurations`, `message_feedback`; rewire `packages/db/test/package-v2-2*.test.ts` to them (`FR-GC-04/05/07/09`, `FR-PL-03`) in `packages/db/src/chat-control/chat-control-repository.ts`, `packages/db/src/chat-control/chat-control-mappers.ts`
- [X] T067 [US5] Extend `ChatControlModule` (created in T034) with `OverviewService`, `FollowUpsService`, `ChatConfigurationService`, `FeedbackService` (deterministic Flash-Lite pipelines through `STRUCTURED_MODEL`, `D13` chunk validation, scope-key caching) and the `getNotebookOverview`, `get/patchChatConfiguration`, `getMessageFollowUps`, `rateMessage`, `clearMessageRating` routes (`FR-GC-04/05/07/09`, `C-02`, `D13`) in `apps/api/src/chat-control/overview.service.ts`, `apps/api/src/chat-control/follow-ups.service.ts`, `apps/api/src/chat-control/chat-configuration.service.ts`, `apps/api/src/chat-control/feedback.service.ts`, `apps/api/src/chat-control/chat-control.controller.ts`, `apps/api/src/chat-control/chat-control.module.ts`
- [X] T068 [US5] Apply the stored configuration and effective output language in chat turns (trusted length routing; custom instructions as user-turn data) (`FR-GC-07`, `FR-UI-02`, `NFR-SEC-02`) in `apps/api/src/chat/prompt.ts`, `apps/api/src/chat/chat.service.ts`
- [X] T069 [US5] Implement overview hero, follow-up chips, configure dialog with indicator, the full response toolbar (copy modes, rating) and feedback popover (`FR-GC-04/05/07/09`, `FR-PL-02`) in `apps/web/src/features/chat/notebook-overview.tsx`, `apps/web/src/features/chat/follow-up-chips.tsx`, `apps/web/src/features/chat/chat-config-dialog.tsx`, `apps/web/src/features/chat/response-toolbar.tsx`, `apps/web/src/features/chat/feedback-popover.tsx`, `apps/web/src/features/chat/chat-panel.tsx`
- [X] T070 [US5] Add a Playwright journey for overview → starter prompt → follow-up chip → configure Custom (`5,000`/`5,001`) → copy → thumbs-down `"Incorrect citation"` (`FR-GC-04/05/07/09`) in `apps/web/test/e2e/chat-control.spec.ts`

**Checkpoint**: T063–T065 and T070 green.
  - Evidence (2026-12-12): US5 green — Red first: API `chat-control`/`chat-preferences`/`chat-length-instruction` 16 failed / 1 passed (the unchanged release-gate payload case), web `chat-control.test.tsx` failed on missing modules. Green: API `chat-control` 9, `chat-preferences` + `chat-length-instruction` 7, `notes-assistant` 15, `endpoint-types` 2 (`PendingCurationRoute` shrunk by the six US5 routes); db `chat-control-repository.integration` 5 (rewired from the deleted `package-v2-2.pg.integration.test.ts`) and `code-execution-history` 6 (CE-HIST-DB-04 now writes through the repository, `runWithV2Persistence`/`poc-bridge` removed from it); API project 251 passed; web project 27 files / 139 tests (`chat-control.test.tsx` 10); Playwright chromium 39 passed incl. `chat-control.spec.ts`. Decisions (flowed back to [contracts/http-api.md](contracts/http-api.md), [contracts/web-ui.md](contracts/web-ui.md), [plan.md](plan.md#architecture-boundary-evidence-mandatory-cc-09)): overview DTO returns `source_revisions`/`output_language`/`generated_at` (scope key stays internal as `cache_key`, authorization key `sha256(owner)`); `< 3` valid prompts or out-of-scope chunk IDs → `503 RetryableFailure` (never padded); follow-ups are generated once per message and output language from the message's provenance snapshot and filtered by the current scope on every read; non-`answer` messages store an empty chip list; feedback enums/summary live in `contracts/chat.ts` and `GET …/chat` carries the caller's `feedback`; `GroundedModelInput.preferences` replaces `outputLanguage` (Note Assistant included); the length line is the only system-level addition (ADK `instruction` function reading session state `response_length`); the user default language is still written through the repository in tests until US7 adds `PATCH /api/preferences`. The `notes-assistant` "comparison source deleted mid-run" case failed once while the API and db projects ran together and passed in every isolated and API-only run — tracked for the final full run.

---

## Phase 8: User Story 6 — Dynamic and Custom Reports (Priority: P2)

**Goal**: `3–4` guide-derived suggestions per scope, editable prompt, custom reports (`FR-ST-11`, `FR-SI-02`, `C-03`). Depends on US2 (guides) and US3 (Studio module).

**Independent Test**: Suggestion caching per scope key, pending/failed/limited guide states, custom prompt bounds; Playwright covers modal, edit and generate.

### Tests for User Story 6 (MANDATORY, test-first — `CC-02`) ⚠️

- [ ] T071 [P] [US6] Port `apps/api/test/studio-suggestions.test.ts`: `3–4` suggestions with title/description/prompt template, scope-key cache, pending guides → `loading` (not cached), failed or admission-limited guides → `unavailable`, `custom_prompt` `1–5,000` code points (`5,001` rejected), `subtype: dynamic | custom` recorded, suggestions returned `≤ 3.0 s` with the deterministic model (`FR-ST-11`, `FR-SI-02`, SC-006) in `apps/api/test/studio-suggestions.test.ts`
- [ ] T072 [P] [US6] Port `apps/web/test/studio-reports-modal.test.ts`: `report-modal`, `report-suggestion` (3–4), `suggestion-edit`, `custom-report-prompt` enabling Generate at one non-whitespace character, `suggestions-loading` / `suggestions-unavailable` with standard and custom still usable (`FR-ST-11`) in `apps/web/test/studio-reports-modal.test.tsx`

### Implementation for User Story 6

- [ ] T073 [US6] Wire `ReportSuggestionService` from `@everlast-lm/studio` (in-process scope-key cache, `D16`) into `StudioModule` and implement the `getReportSuggestions` route; accept `dynamic`/`custom` subtypes with `custom_prompt` in `createStudioArtifact` (`FR-ST-11`, `C-03`) in `apps/api/src/studio/studio.service.ts`, `apps/api/src/studio/studio.controller.ts`, `apps/api/src/studio/studio.module.ts`
- [ ] T074 [US6] Implement the Create-report modal with suggestions, pencil edit and custom prompt (`FR-ST-11`, `FR-PL-02`) in `apps/web/src/features/studio/create-report-modal.tsx`, `apps/web/src/features/studio/studio-panel.tsx`
- [ ] T075 [US6] Extend the Studio Playwright journey with suggestion edit + generate (`FR-ST-11`) in `apps/web/test/e2e/studio-reports.spec.ts`

**Checkpoint**: T071–T072 and T075 green.

---

## Phase 9: User Story 7 — Workspace Comfort: Metadata, Home, Theme and Language (Priority: P2)

**Goal**: Notebook icon (default/topic/custom), counts and timestamps, home grid/list/sort/pin, theme before first paint, language settings UI (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`).

**Independent Test**: Icon validation and topic-emoji selection, pins and `last_opened_at`, preferences; component and Playwright tests for cards/rows, sort, persistence, theme and generator language.

### Tests for User Story 7 (MANDATORY, test-first — `CC-02`) ⚠️

- [ ] T076 [P] [US7] Port `apps/api/test/workspace-preferences.test.ts` and metadata cases of `workspace.test.ts`: default `📓`, `PATCH icon` accepts exactly one emoji grapheme cluster incl. ZWJ and skin-tone sequences and rejects others with `422 InvalidEmoji`, `icon_source: custom` never overwritten, `ready_source_count` ignores `Failed`, `POST opened` sets only `last_opened_at`, pins per user, preferences `PATCH`/`GET` with `422 InvalidPreference`, foreign notebook `403` (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-WM-04`) in `apps/api/test/workspace-preferences.test.ts`, `apps/api/test/notebooks.test.ts`
- [ ] T077 [P] [US7] Port `apps/api/test/source-guides/topic-emoji.test.ts`: first `Ready` source selects a topic emoji once (`topic_selection_attempted`), skipped for `custom`, failure leaves the icon and ingestion unchanged (`FR-WM-02`, `D23`) in `apps/api/test/source-guides/topic-emoji.test.ts`
- [ ] T078 [P] [US7] Port `apps/web/test/workspace-preferences.test.ts`: `view-grid`/`view-list` and `home-sort` (`recent` \| `title_asc` \| `created_desc`) persisted in `localStorage`, pinned first regardless of sort, `home-empty` `"Create your first notebook"` with sort hidden, `emoji-picker`, settings menu theme/language, theme applied in `≤ 50 ms` without reload, sort/view switch of `100` notebooks `≤ 100 ms`, metadata rendered `≤ 200 ms` after the list response, `title_asc` ties by `created_at` descending (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`, SC-004) in `apps/web/test/workspace-preferences.test.tsx`, `apps/web/test/home-page.test.tsx`

### Implementation for User Story 7

- [ ] T079 [US7] Implement notebook metadata repository functions over `notebook_v2_metadata` and `notebook_user_preferences` (icon set/claim, pins, opened, `ready_source_count`, `updated_at` touch on `Ready` source/note/artifact change) and extend `listNotebooks`/`getNotebook` mappers (`FR-WM-02`, `FR-WM-03`, `FR-PL-03`) in `packages/db/src/preferences/notebook-metadata-repository.ts`, `packages/db/src/workspace/notebook-mappers.ts`
- [ ] T080 [US7] Implement `PreferencesModule` (`get/patchUserPreferences`, `get/patchNotebookPreferences`) and notebook routes `setNotebookIcon`, `recordNotebookOpened`; simple-CRUD rationale recorded in the service file header (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`) in `apps/api/src/preferences/preferences.controller.ts`, `apps/api/src/preferences/preferences.service.ts`, `apps/api/src/preferences/preferences.module.ts`, `apps/api/src/notebooks/notebooks.controller.ts`
- [ ] T081 [US7] Add the topic-emoji Ready hook to `ReadyWatcherService` using `TOPIC_EMOJI_SELECTOR` (`@everlast-lm/cloud` `topic-emoji`) (`FR-WM-02`, `D16`, `D23`) in `apps/api/src/source-guides/ready-watcher.service.ts`
- [ ] T082 [US7] Implement home grid/list, sort, pin, icon picker, settings menu (theme, output/input language, notebook language) and the nonce-carrying pre-paint theme script reading `everlast.theme` (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-PL-02`) in `apps/web/src/features/home/home-page.tsx`, `apps/web/src/features/home/notebook-card.tsx`, `apps/web/src/features/home/notebook-row.tsx`, `apps/web/src/features/preferences/settings-menu.tsx`, `apps/web/src/features/preferences/emoji-picker.tsx`, `apps/web/src/features/preferences/theme.ts`, `apps/web/src/features/workspace/workspace-header.tsx`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/globals.css`
- [ ] T083 [US7] Port `apps/web/test/workspace-comfort.spec.ts` as a Playwright journey (emoji persists, counter, pinned first, view persists after reload, theme without flash, German output language with English citations) (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`) in `apps/web/test/e2e/workspace-comfort.spec.ts`

**Checkpoint**: T076–T078 and T083 green.

---

## Phase 10: Polish, Legacy Removal, Type Proofs & Gates

**Purpose**: Remove the v2 store selection, prove the type chain, run all gates and flow back.

- [ ] T084 Remove `v2-persistence.ts`, `poc-bridge.ts` and the module-level in-memory stores of `workspace-preferences.ts`, `package-v2-2.ts`, `notes.ts` once `rg "runWithV2Persistence|v2Pool|poc-bridge|getNotebookOwner"` finds no production consumer; move remaining in-memory doubles into test helpers; delete or rewrite `packages/db/test/v2-persistence.test.ts`, `v2-bridge.integration.test.ts`, `v2-schema.integration.test.ts` accordingly (`FR-PL-03`, design §7.1) in `packages/db/src/index.ts`, `packages/db/src/v2-persistence.ts`, `packages/db/src/poc-bridge.ts`, `packages/db/test/**`
- [ ] T085 [P] Retire `packages/contracts/src/package-v2-1..4.ts` schemas replaced by the new domain files (keep the `C-03` lifecycle and `StudioFailureCodeSchema` module; move `resolveOutputLanguage` from `package-v2-1.ts` into `preferences.ts`), moving still-relevant assertions of `packages/contracts/test/package-v2-*.test.ts` into `curation.test.ts` (`FR-PL-01`) in `packages/contracts/src/**`, `packages/contracts/test/**`
- [ ] T086 [P] Add proofs `P8-note-column-rename.patch` (expected failure in `packages/db/src/notes/note-mappers.ts`) and `P9-studio-status-variant.patch` (expected failure in `apps/web/src/features/studio/artifact-status-badge.tsx`) and extend the expectations (`FR-PL-03`) in `scripts/type-proofs/P8-note-column-rename.patch`, `scripts/type-proofs/P9-studio-status-variant.patch`, `scripts/type-proofs.mjs`, `scripts/test/type-proofs.test.mjs`
- [ ] T087 Run `pnpm type-proofs` (P0–P9 within `≤ 5 min`), `pnpm test:unit`, `pnpm test:integration`, `pnpm test:web`, `pnpm eval:deterministic` and `pnpm test:e2e`; record results (`FR-PL-03`, `Gate v2.0 #1–#3`, `NFR-EVAL-02/04`) in `specs/018-curation-text-studio/quickstart.md` (results note)
- [ ] T088 Run `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` and `pnpm lint` on the final diff; verify the plan's boundary inventory (no `apps/*` → `apps/*` production edge, explicit exports, `0` exceptions) and record manual evidence separately from checker output (`CC-09`) in `specs/018-curation-text-studio/plan.md`
- [ ] T089 Flow-back (`CC-01`): reflect implementation discoveries (error codes, endpoint shapes, migration `0015`, watcher interval) in `spec.md`, the Package 4.5.3 card, the SRS and `docs/solution-architecture.md` (`Dn`) where they change recorded decisions, including the `D16` text that still describes the app-scoped store selection removed by T084 (`docs/v4.5-platform-rebuild-design.md` §7.1); run `node scripts/check-spec-integrity.mjs` and `pnpm check:kpi-sanity` (`Gate v4.5`) in `specs/018-curation-text-studio/spec.md`, `spec/requirements/v4.5/package_4_5_3_curation_text_studio.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)**: blocks every story.
- **US1 (P1)**: after Phase 2. Provides `NotesModule`, `NoteSourceService` and the save-note route.
- **US2 (P1)**: after Phase 2; independent of US1.
- **US3 (P1)**: after Phase 2; `convertArtifactToSource` (T048, T053) needs US1's `NoteSourceService`.
- **US4 (P2)**: after US1 (conversion and notes module).
- **US5 (P2)**: after Phase 2; T069 extends the toolbar created in T035 (US1).
- **US6 (P2)**: after US2 (guides) and US3 (Studio module).
- **US7 (P2)**: after Phase 2; T081 extends the watcher from T043 (US2).
- **Polish (Phase 10)**: after all stories; T086 needs T032 (note mappers) and T055 (status badge).
- Within each story: tests written and observed failing (`Red`) before implementation (`Green → Refactor`); moved Studio tests are characterization (green before and after).
- **Flow-back on reality gaps**: when implementation uncovers gaps, update `spec.md` and upstream (card, SRS, `Dn`), then rerun `/speckit-analyze` before completing.

### Parallel Opportunities (`[P]`)

- Phase 2: T011 alongside T013–T015; contract tasks T016–T019 in parallel; T025 in parallel with DB/API work.
- Test tasks marked `[P]` inside each story touch disjoint files and can be written together.
- After Phase 2, US1, US2 and US5 (API side) can proceed in parallel; US7 API tasks T076–T080 too.
- Example (US1): T027, T028, T029, T030, T031 together → then T032 → T033 → T034 → T035 → T036.
- Example (US3): T047, T049, T050, T051 together → T052 → T053 → T054 → T055 → T056.

## Implementation Strategy

- **MVP**: Phase 1 + Phase 2 + US1 (Gate v2.0 #2 round trip).
- **Gate completion**: add US2 (Gate #1) and US3 (Gate #3); Gate v2.0 #1–#3 then pass locally.
- **Increments**: US4 → US5 → US6 → US7, each independently verifiable; Phase 10 last.

## Architecture Task Coverage (mandatory; CC-09)

| Concern | Tasks | Evidence |
| :- | :- | :- |
| Characterize before extraction | T005, T007, T012 | identical pass counts before/after the move |
| New module/exports/ports per boundary inventory | T002, T008, T017–T020, T022, T024, T032, T041, T052, T066, T079 | explicit `exports`, no wildcard, DI tokens in composition roots |
| Remove cross-app edge (R1 debt) | T010, T011, T012 | `rg "@everlast-lm/worker/studio"` empty; `check:architecture` `0` findings |
| Authorization before validation | T027, T057, T063, T076 (+ every controller task) | `403` foreign notebook before body parsing |
| Atomic quota, idempotency, publication fencing | T028, T033, T047, T053 | `reserveSources`, unique save-note key, snapshot re-check before publish |
| `D16` placement and restart sweeps | T038, T043, T047, T053 | sweeps before listening; reports inline in API, durable consumer in worker |
| Remove legacy ambient persistence | T009, T084 | no `runWithV2Persistence`/`poc-bridge` consumer |
| Final diff verification | T088 | checker output + manual evidence in `plan.md`; missing checkers reported `UNAVAILABLE` |

No legacy exceptions are added; `scripts/architecture-policy.json` stays unchanged.
