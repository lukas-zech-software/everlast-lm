# Research & Technical Findings: Multimodal Ingestion & Analytics (Package 4.5.4)

**Feature**: `specs/019-multimodal-analytics` | **Date**: 2026-12-12 | **Plan**: [plan.md](plan.md)
**SRS IDs**: `FR-PL-01..03`, `FR-SI-01` (Subset B), `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`

## R1 — Existing v3 Persistence & Additive Migration `0017_v45_oauth_start_tickets.sql`

- **Finding**: Migrations `0009_multimodal_ingestion_sync.sql`, `0010_code_execution.sql`, and `0011_studio_structure.sql` plus `packages/db/src/{source-sync,code-execution,studio-artifacts,scoped-context,scoped-corpus}.ts` are already present on `release/v4.5` (`82f93fe`). `sources`, `source_revisions`, `source_pages`, `chunks`, `delegated_connections`, `source_operations`, `source_publication_events`, `source_sync_channels`, `oauth_states`, `code_executions`, `code_execution_sandboxes`, `chart_artifacts`, and `studio_artifacts` already hold the columns and constraints needed for Subset B ingestion, sync, code execution, Mindmaps, and Data Tables.
- **Decision (`D11`, `FR-PL-01`, `FR-PL-03`)**: Add one small additive migration `0017_v45_oauth_start_tickets.sql` defining `oauth_start_tickets` (`ticket_hash TEXT PRIMARY KEY`, `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `return_to TEXT NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `consumed_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`) so `POST /api/connections/google-drive/authorize` returns the API start URL and a one-time ticket as separate response fields. Regenerate `packages/db/src/generated/db.ts` via `pnpm db:types` and back new queries (`oauth-ticket-repository.ts`, `connections-repository.ts`) with explicit Kysely executors and typed mappers (`FR-PL-03`).

## R2 — Rebuilt First-Party Start-Ticket Google Drive OAuth, Picker & Webhooks (`FR-SI-01`, `FR-SI-05`, `D11`)

- **Finding**: In v4.5 (`FR-PL-01`/`FR-PL-02`), the API and SPA run on separate origins (`API_BASE_URL` vs web origin), so setting an `HttpOnly` OAuth nonce cookie directly on a `fetch()` response or redirecting with a bearer token fails across origins.
- **Decision**: Implement Package 4.5.4's mandated start-ticket redirect in `apps/api/src/connections/`:
  1. `POST /api/connections/google-drive/authorize` (protected by `AuthGuard`): validates optional `return_to`, inserts a single-use `oauth_start_tickets` row (`5 min` TTL, SHA-256 hashed ticket), and returns `{ start_url: "<apiOrigin>/api/connections/google-drive/start", start_ticket: "<raw>", expires_at }`.
  2. `POST /api/connections/google-drive/start` (`@Public()`): checks the configured frontend `Origin` and accepts the ticket only in the form body, atomically consumes the non-expired ticket, creates the `oauth_states` row with PKCE `code_verifier`, sets the `HttpOnly`, `SameSite=Lax` nonce cookie on the API origin, and responds `303` to Google OAuth (`drive.readonly`).
  3. `GET /api/connections/google-drive/callback` (`@Public()`): validates cookie + `oauth_states`, exchanges code for tokens, stores the refresh token in Secret Manager (`SECRET_STORE` token), persists `delegated_connections`, clears the nonce cookie, and `302` redirects back to `return_to` on the configured frontend origin.
  4. `GET /api/connections/google-drive`: returns the public Picker identifiers (`picker`) when `GOOGLE_PICKER_API_KEY` / `GOOGLE_PICKER_APP_ID` are configured; the browser obtains its own short-lived `drive.file` token through Google Identity Services and never sends it to the API, as in v4.0 (`FR-SI-01`, `D11`).
  5. `POST /webhooks/google-drive` (`@Public()`): verifies `X-Goog-Channel-ID` + `X-Goog-Channel-Token` hash against `source_sync_channels` and calls `requestSourceSync` (`trigger: "webhook"`).

## R3 — Real-Endpoint `FR-PL-01` Media & Chart Headers + Pre/Post-Read Auth (`FR-PL-01`, `FR-SI-01`, `FR-SI-04`, `FR-GC-08`)

- **Finding**: `apps/api/src/common/media-headers.ts` already provides `applyEmbeddableMediaHeaders(res)` setting `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, and `Vary: Origin`, previously tested only via test-only routes in Package 4.5.1.
- **Decision**: Apply `applyEmbeddableMediaHeaders(res)` on both real endpoints:
  - `GET /media/:capability` (`MediaController`, `@Public()` because `<audio>`/`<video>` tags use capability tokens signed with HMAC over `(user_id, notebook_id, source_id, revision, exp)`, while re-checking `requireOwnedNotebook`, source `Ready` status, and active `revision` both BEFORE and AFTER reading the object range from `OBJECT_STORAGE`, supporting HTTP `206 Partial Content` `Range` reads).
  - `GET /api/notebooks/:notebookId/chat/messages/:messageId/charts/:artifactId` (`ChartsController`, behind `AuthGuard` + `NotebookOwnershipGuard`): checks ownership, `chart_artifacts.state === 'published'` (returning `410 Gone` when invalidated), source provenance availability, reads the object bytes, and rechecks state before sending PNG or sanitized SVG bytes with `applyEmbeddableMediaHeaders(res)`.

## R4 — Code Execution Sandbox Port (`FR-GC-08`, `D18`, `D19`, `D20`, `D24`/`DEV-07`)

- **Finding**: `v4.0-legacy:apps/api/src/chat/execution/{controller,manifest,output,reconcile,runtime}.ts` contains the complete Agent Platform managed sandbox lifecycle (`2 vCPU / 1.5 GB RAM`, zero network, `<= 100 MB` I/O, `15.0 s` execution timeout, `5.0 s` bounded destroy polling, single-flight `code_executions` fence, FK-free `code_execution_sandboxes` cleanup ledger, `1` exception retry, SVG XML/CSS validation, `neutralizeMarkers()`, exact `repr()` values).
- **Decision**: Port those pure/adapter modules into `apps/api/src/chat/execution/` with NestJS DI tokens `CODE_EXECUTION_SANDBOX` (wrapping `CodeExecutionRuntime` / deterministic test stub), `CODE_EXECUTION_MODEL` (Python code generation + 1-shot exception correction + statistical ambiguity clarification), and `CODE_EXECUTION_RUNTIME_CONFIG`, wire them into `ChatService` (`runPreparedTurn`), register `code-execution.reconcile` in `LifecycleModule` (`AppModule` startup sweep), and update `Clear chat` / `deleteSource` / `deleteNotebook` to invalidate charts and abort in-flight executions (`ChatService.abortNotebook`).

## R5 — Mindmaps (`FR-ST-08/09`), Data Tables (`FR-ST-18`) & `exceljs@4.4.0`

- **Finding**: `packages/studio` (extracted in Package 4.5.3) ALREADY contains `mindmaps/{model,pipeline,plugin,validation}.ts`, `tables/{model,pipeline,plugin,validation}.ts`, and their Vitest suites (`mindmap.test.ts`, `data-table.test.ts`). Only the API runtime wiring (`StudioModule` registry + `drilldown.ts` + `map-export.ts` + `table-export.ts`), controller routes, and Next.js viewers/exports are missing.
- **Decision**:
  - Extend `StudioModule` (`studio-runtime.ts`) to inject optional `MINDMAP_MODEL` and `DATA_TABLE_MODEL` tokens (defaulting to EU Flash / deterministic fallback when configured) and register `mindmap` and `data_table` in `createStudioPluginRegistry` alongside `report`.
  - Allow `StudioService.create` to accept `plugin_type: "mindmap"` and `plugin_type: "data_table"` (`subtype: "default"`), returning `202` with `StudioArtifact`.
  - Port `drilldown.ts` (server-side verification of node + parent supporting revisions against `S_aktiv`, calling `ChatService.runPreparedTurn` so chat history/verifier/citations stay unified), `map-export.ts` (escaped full-bounds SVG export scene), and `table-export.ts` (`exceljs@4.4.0` added to `apps/api/package.json` for OOXML `.xlsx` + RFC 4180 UTF-8-BOM `.csv` with `Row item`, adjacent citation columns, `[Conflict]` arrays, numeric precision preservation, and formula-injection sanitization).

## R6 — Local 100k Scale Eval & `D27` Retirement (`NFR-PERF-01`, `D24`/`DEV-07`, `D27`/`DEV-09`)

- **Finding**: `packages/db/src/scoped-corpus.ts`, `packages/studio/src/context-*.ts`, `packages/evals/src/v3-scale-fixture.ts`, `packages/evals/src/v3-scale-client.ts`, and `packages/db/test/scoped-context-scale.integration.test.ts` already exist on `release/v4.5`. Meanwhile, `v4.0-legacy` contained `v3-scale-runner.ts` and `v3-scale.eval.test.ts` (targeting the old `apps/api` server) alongside retired private-benchmark files (`code-execution-collector*`, `private-benchmark*`).
- **Decision**: Port `v3-scale-runner` + `v3-scale.eval.test.ts` + `apps/api/test/chat-scale.test.ts` + `apps/api/test/studio-scale-api.integration.test.ts` onto `@everlast-lm/api/testing` (`createTestApp`), exercising the `105,000`-token needle fixture across `40` active sources + deselected Source 41 decoy (`"155.0 bar"` vs `"142.8 bar"` in `chk_needle_77`, `NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`) and the Studio `99,999 / 100,000 / 100,001`-token `CachedFullContext` ↔ `ChunkMapReduce` boundary (`D24`/`DEV-07`, `D27`/`DEV-09`). Do NOT restore any `D27`-retired private benchmark code.

## R7 — Type-Propagation Proofs `P10` & `P11` (`FR-PL-03`)

- **Decision**: Extend `scripts/type-proofs.mjs` (which currently runs `P0`–`P9` in `<= 300 s`) with two 4.5.4 proofs:
  - `P10` (`P10-oauth-ticket-column-rename.patch`): renames `ticket_hash` on `OauthStartTickets` in `packages/db/src/generated/db.ts` → fails `tsc` in `packages/db/src/connections/oauth-ticket-repository.ts`.
  - `P11` (`P11-mindmap-export-format-variant.patch`): adds `"pdf"` to `MindmapExportFormatSchema` in `packages/contracts/src/package-v3-3.ts` → fails `tsc` at `assertNever` in `apps/web/src/features/studio/mindmap-viewer.tsx`.
  Update `scripts/test/type-proofs.test.mjs` accordingly.
