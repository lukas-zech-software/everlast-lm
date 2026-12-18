# Research: Knowledge Curation & Text Studio (Package 4.5.3)

**Feature**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md) · **Date**: 2026-12-11

All Technical Context unknowns are resolved below. Each item gives the decision, the rationale and the
alternatives considered. SRS IDs are cited per item (`CC-01`).

## R1 — Shape and scope of `packages/studio` (`C-03`, `FR-ST-10/11`, `CC-09`; clarified 2026-12-11)

- **Decision**: Create `@everlast-lm/studio` (`packages/studio`) and move `apps/worker/src/studio/**` into it,
  except `handler.ts` (the worker's outbox `JobHandler` glue, which imports `apps/worker/src/jobs.ts`). Moved:
  `registry`, `runner`, `dispatcher` (`InlineStudioDispatcher`), `durable-runner`, `evidence`, `reduce`,
  `context-plan`, `context-cache` and every generator folder (`reports`, `mindmaps`, `tables`, `flashcards`,
  `quizzes`, `infographics`, `slides`, `learning-overview`). The existing `apps/worker/test/studio-*.test.ts`,
  `mindmap`, `data-table`, `flashcards`, `quiz`, `infographic`, `slide-deck`, `learning-overview` tests and
  `studio-fixtures.ts` move to `packages/studio/test/` unchanged except for import paths (characterization,
  `CC-02`). `apps/worker` keeps `studio/handler.ts` as its composition-side adapter and imports the engine
  from `@everlast-lm/studio`. The worker's `./studio/*` exports are removed.
- **Public exports** (explicit, no wildcard): `.` (registry factory, `StudioJobRunner`, dispatchers,
  `createDurableStudioRunner`, report model ports and Vertex/deterministic adapters, `ReportSuggestionService`)
  plus focused subpath exports only where a consumer needs a narrower surface (`./reports`, `./testing` for
  deterministic doubles consumed by harnesses). Exact list in [contracts/studio-package.md](contracts/studio-package.md).
- **Dependencies**: `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@google/genai`, `zod`.
  No `apps/*` dependency (`no-shared-to-app`); no cycle (`db` and `cloud` do not depend on `studio`).
- **Rationale**: One copy of the engine for both deployment applications (removes R1: the legacy API imported
  `@everlast-lm/worker/studio/*`). Moving everything keeps the worker's durable v3/v4 outbox consumer running
  without a second engine copy (clarification Q2).
- **Alternatives**: report-only move (two engine copies until 4.5.5); engine-core-only move (reports still in
  the worker, API would need a worker import, forbidden by `CC-09`).

## R2 — Execution placement of Source Guides, topic icons and report jobs (`D16`, `C-03`)

- **Decision**: Unchanged from v4.0. The API process runs Source Guide generation, topic-emoji selection and
  report jobs (inline `StudioJobRunner` through `InlineStudioDispatcher`); the worker keeps its durable `studio`
  outbox consumer for the generators whose recovery needs it (mindmaps/tables, 4.5.4). One API instance;
  `D16` restart sweeps run in `onApplicationBootstrap` before listening (existing `LifecycleModule`
  `restartSweeps`).
- **Rationale**: Constitution IV: moving code must not implicitly change execution placement; relaxing `D16`
  needs a new `Dn` (design §9). No owner decision exists, so placement stays.
- **Alternatives**: move report jobs to the worker (needs a new `Dn`, durable dispatch, and changes the
  restart semantics recorded in `D16`).

## R3 — Detecting `Ready` transitions in the API (`FR-SI-02`, `FR-WM-02`, `D16`)

- **Decision**: Port the v4.0 bounded-interval Ready-transition watcher into a NestJS provider
  (`apps/api/src/source-guides/ready-watcher.service.ts`), started in `onApplicationBootstrap` after the
  restart sweeps and stopped in `onApplicationShutdown`. Each tick reads newly `Ready` `(source_id, revision)`
  pairs from PostgreSQL and runs the Ready hooks once per pair (Source Guide in the primary language; topic
  emoji for the first Ready source of a notebook with a default icon). In-flight identity deduplication as in
  v4.0. Hook failures are logged (sanitized) and never change ingestion state.
- **Implementation notes (T043)**: two trigger paths, as in v4.0: a keyset poll over Ready sources by
  `(updated_at, id)` with a `30 s` lookback (page size `readyWatcherBatchSize`, default `500`), and the durable
  `source_publication_events` written with every Ready publication (restart-safe). An event closes once the
  guide in the frozen primary language is `GuideReady`/`GuideFailed` or the source left that revision; there is no
  attempt cap, so a slow guide never loses its event. Ticks wait for `LifecycleService.swept` (all restart sweeps
  done) and never overlap; dispatch runs in the background with in-flight dedup per `(source, revision, language)`
  shared with polling clients; a thrown hook (not a stored `GuideFailed`) is retried by the next tick. Shutdown
  stops the timer and awaits running guides in `beforeApplicationShutdown`, before the pool closes. Limits come
  from `CURATION_LIMITS` (env `GUIDE_MAX_CONCURRENT`, `GUIDE_MAX_STARTS_PER_HOUR`, `READY_WATCH_INTERVAL_MS`;
  explicit overrides win).
- **Rationale**: Ingestion runs in the worker (4.5.2); the API has no in-process callback. The watcher is the
  recorded v4.0 mechanism (`D16`, specs/006 convergence). The harness can drive a tick deterministically.
- **Alternatives**: worker → API HTTP callback (new internal endpoint and auth); PostgreSQL `LISTEN/NOTIFY`
  (needs a dedicated connection and new failure modes; no benefit for one instance).

## R4 — v2 persistence: repositories with explicit pools (`FR-PL-03`, `D16`, design §7.1/§7.5)

- **Decision**: Rewrite the v2 data access as Kysely-typed repositories with explicit `Kysely<DB>`/transaction
  parameters and typed mappers in feature folders: `packages/db/src/{preferences,guides,chat-control,notes,studio}/`.
  Remove the async-local-storage store selection (`v2-persistence.ts`), the in-memory notebook bridge
  (`poc-bridge.ts`) and the module-level in-memory stores of `workspace-preferences.ts`, `package-v2-2.ts` and
  `notes.ts` (their only remaining consumers are the v2 modules themselves and `apps/worker/src/studio/durable-runner.ts`,
  verified 2026-12-11); in-memory doubles survive only in test helpers. `studio-artifacts.ts` keeps its
  `StudioArtifactRepository` port; its Postgres adapter takes an explicit pool, and the durable runner resolves
  the owner from the artifact row instead of the bridge's `getNotebookOwner`.
- **Rationale**: Design §7.1 retires the store selection and bridge; `FR-PL-03` requires generated table types
  and typed mappers on every path crossing the API boundary.
- **Alternatives**: keep `runWithV2Persistence` (ambient state, conflicts with design §7.1).

## R5 — Typed columns instead of JSON `record` blobs (`FR-PL-03`, `DEV-08`, design §7.5)

- **Finding** (generated types, 2026-12-11): `user_preferences`, `notebook_user_preferences`,
  `chat_configurations`, `message_feedback`, `message_followups`, `source_guides` and `notebook_overviews` store
  their data in one `record: Json` column, so a renamed field is invisible to the type chain. `notes`,
  `notebook_v2_metadata`, `note_source_provenance`, `guide_admissions`, `guide_primary_languages` and
  `studio_artifacts` are already column-typed (with JSON only for arrays and plugin payloads).
- **Decision**: One forward migration `packages/db/migrations/0015_v45_curation.sql` drops and recreates the seven
  `record`-blob tables with typed columns (exact layout in [data-model.md](data-model.md)); no data is kept
  (`DEV-08`, the `dev` database is reset in 4.5.5). Remaining JSON columns (`citations_json`, `key_topics`,
  `starter_prompts`, `supporting_chunk_ids`, `payload_json`, `params_json`, `source_revisions_snapshot`) hold
  arrays or `C-03` plugin payloads and are parsed through their contract schemas in the mappers. Types are
  regenerated with `kysely-codegen`; the CI generated-types check stays green.
- **Rationale**: Design §7.5 lets each package rewrite the tables it owns; `FR-PL-03` needs schema-level types.
- **Alternatives**: keep JSON blobs with Zod parsing (silent drift between column content and contract);
  rewrite every v2 table (no gain for already-typed tables).

## R6 — HTTP surface and transport choices (`FR-PL-01`, `DEV-08`)

- **Decision**: New endpoints follow the v4.0 shapes with v4.5 conventions (manifest entries in
  `packages/contracts/src/endpoints.ts`, strict Zod bodies, `403` before validation via
  `NotebookOwnershipGuard`, the single error envelope, `422 ValidationFailed` for schema failures, distinct domain
  codes). `HttpMethod` stays `GET | POST | PATCH | DELETE` (no `PUT`): chat configuration and preferences use
  `PATCH`, feedback uses `POST`/`DELETE`. The save-note route keeps the shared contract path
  `POST /api/notebooks/:notebookId/chat/messages/:messageId/note`. The Note Assistant uses the same SSE transport
  as chat turns (status events `converting` → `synthesizing`, then `final` or `error`). Studio job progress is
  polled from the artifact list (as in v4.0); no SSE for jobs. Full list:
  [contracts/http-api.md](contracts/http-api.md).
- **Rationale**: `DEV-08` permits path/status/code changes only when consistent; reusing chat SSE keeps one
  buffered-publication path (`D13`).
- **Alternatives**: WebSocket job updates (new infrastructure); `PUT` in the manifest (no need).

## R7 — Effective output language and theme storage (`FR-UI-02`)

- **Decision**: `user_preferences` holds `theme`, `input_language`, `output_language`; the notebook language
  is the Owner's `notebook_user_preferences` row (Owner-only in v1–v5). The backend resolves the effective
  output language (`explicit job language > notebook > user default > supported browser locale > en-US`) from the
  request's `Accept-Language` (browser locale) and stored preferences, in one shared resolver in
  `packages/contracts` (pure function, already present as `resolveOutputLanguage`). Theme: an inline
  nonce-carrying script in `app/layout.tsx` reads `localStorage` and sets `data-theme` on `<html>` before first
  paint; the server value replaces it after load.
- **Rationale**: Nonce CSP (`proxy.ts`) forbids un-nonced inline scripts; the nonce is already available in
  the layout. One resolver avoids divergent precedence across generators.
- **Alternatives**: cookie-based SSR theme (server rendering of user data, against `FR-PL-02` client
  rendering); CSS-only `prefers-color-scheme` (cannot honour explicit choice before paint).

## R8 — Note Assistant execution (`FR-NM-04`, `D13`, Constitution IV)

- **Decision**: Port the v4.0 Note Assistant: `NotesAssistantService` orchestrates snapshot conversion through
  the same `NoteSourceService` as `FR-NM-03` (reuse by origin key of note IDs + revisions), waits for `Ready`,
  then publishes through the grounded chat path (`ChatService` model port + `verifier` + `publishTurn`), so the
  result is a chat turn in the user's thread with `Note`-labelled citations. ADK `LlmAgent` stays the chat
  model (interactive note assistant is an allowed agentic loop).
- **Rationale**: One grounding/publication path; no second verifier.
- **Alternatives**: a deterministic summarizer pipeline (would duplicate citation validation).

## R9 — Note conversion ingestion path (`FR-NM-03`, `FR-WM-07`, `C-01`, `D16`)

- **Decision**: Conversion reserves the slot with `reserveSources` (atomic, shared with uploads), builds the
  Markdown with `@everlast-lm/notes` (`normalizer`, `chunker`, `note-source-ingest`), and ingests in the API
  request (as v4.0: note sources are small; `≤ 2.0 s` for `≤ 5,000` words) writing `C-01` chunks, `source_pages`
  and `Ready` in one transaction with provenance (`note_source_provenance`). Embeddings use the injected
  `EMBEDDER` port. Failure releases the slot (`Failed`).
- **Rationale**: Matches the recorded `D16` exception for note-sources and the Gate v2.0 #2 timing.
- **Alternatives**: hand off to the worker queue (adds latency and a second ingestion contract for Markdown).

## R10 — Frontend structure (`FR-PL-02`)

- **Decision**: New feature folders `apps/web/src/features/{notes,studio,preferences}`; extend `home`
  (grid/list, sort, pin, icon), `workspace` (header settings menu, Right Panel host), `sources` (Source Guide
  card in the inspector) and `chat` (overview hero, follow-up chips, configure dialog, response toolbar,
  feedback popover). The Right Panel renders a Studio section (report tiles, artifact list, viewer) and a Notes
  section (list, editor, assistant bar). Emoji picker: a small built-in emoji list (no new dependency); the
  server validates any grapheme. Markdown rendering for notes/reports reuses the chat answer renderer.
  All API traffic through `src/lib/api/client.ts`.
- **Rationale**: Feature folders mirror backend domains (design §7.3); no new runtime dependency keeps
  `browser-safe`/`contracts-only` rules intact.
- **Alternatives**: a third-party emoji picker or rich-text editor (new dependencies and `allowBuilds` review;
  Markdown textarea with toolbar satisfies `FR-NM-01`).

## R11 — Type-propagation proofs for this slice (`FR-PL-03`)

- **Decision**: Add `P8-note-column-rename.patch` (renames `notes.content_md` in `src/generated/db.ts`; fails in
  the note mapper) and `P9-studio-status-variant.patch` (adds a `StudioArtifactStatus` variant in contracts;
  fails in the exhaustive studio status view). Details: [contracts/type-proofs.md](contracts/type-proofs.md).
- **Rationale**: Covers one DB→mapper and one contract-union→view edge of this slice within the `≤ 5 min` job.

## R12 — Local gate suites and model doubles (`Gate v2.0`, `NFR-EVAL-02/04`, `D24`/`DEV-07`)

- **Decision**: Restore `packages/evals/test/{source-guide-gate,notes-roundtrip}.eval.test.ts` and rewire
  `studio-reports-gate.eval.test.ts` to run through `@everlast-lm/api/testing` (`createTestApp`) with
  deterministic doubles: guide/overview/follow-up/suggestion structured generator double, deterministic report
  model (`reports/deterministic-model.ts`), and the existing `LexicalCitingModel` for chat/Note Assistant.
  `scripts/serve-api.mjs` gains the same doubles for Playwright. Live latency and judged quality stay in 4.5.5.
- **Rationale**: Gate v2.0 items 1–3 must pass locally with unchanged thresholds (package card).

## R13 — KPI sanity (`D24`/`DEV-07`, `CC-08`)

- **Decision**: All timing targets in this plan are either local UI/app-path budgets (`≤ 50 ms`, `≤ 100 ms`,
  `≤ 200 ms`, `≤ 300 ms`, `≤ 1.0 s`, `≤ 2.0 s`, `≤ 3.0 s`, `≤ 6.0 s` with doubles) or `DEV-07` live values
  (Source Guide `≤ 30.0 s`, reports `≤ 60.0 s`, length ratios `≤ 75%`/`≥ 125%`) deferred to 4.5.5. The former
  `FR-NM-04` `≤ 2.5 s` TTFT is dropped (clarification Q1). `node scripts/check-kpi-sanity.mjs`: 0 failures,
  0 warnings (2026-12-11).
