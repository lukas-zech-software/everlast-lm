# Research: Core Grounded Workspace (Package 4.5.2)

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-10
**SRS IDs**: `FR-SI-01` (subset A), `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-UI-01`, `FR-WM-07`, `FR-WM-04`, `NFR-SEC-01`, `NFR-EVAL-01..04`, `FR-PL-01..03`

All Technical Context unknowns are resolved below by inspecting `v4.0-legacy`, `packages/db`, `packages/cloud`, `packages/contracts`, `apps/api`, and `apps/web`.

## R1. Legacy Test Inventory & Porting Scope (`CC-02`, `DEV-08`)

- **Findings (`v4.0-legacy`)**:
  - `apps/api/test/sources.test.ts` (`SRC-01`..`SRC-08`), `apps/api/test/workspace.test.ts` (`API-14` Failed-row dismissal)
  - `apps/api/test/chat.test.ts` (`CHAT-01`..`CHAT-16`, `CHAT-LOG-01`), `apps/api/test/chat-verifier.test.ts`, `apps/api/test/chat-context-scope.test.ts`, `apps/api/test/chat-sanitize.test.ts`, `apps/api/test/chat-routing.test.ts`, `apps/api/test/chat-session-cleanup.test.ts` (`CHAT-SESS-01`..`02`, noting `CHAT-SESS-03` covers `FR-GC-08` code correction in 4.5.4)
  - `apps/web/test/sources.spec.ts` (`SI-E01`..`SI-E07`), `apps/web/test/chat.spec.ts` (`GC-E01`..`GC-E08`), `apps/web/test/gate-v1.spec.ts` (`GATE-1`, `GATE-3`), `apps/web/test/layout.spec.ts` (`UI-E01`..`UI-E05`), `apps/web/test/workspace.spec.ts` (`WM-E01` upload text, `WM-E05`)
  - `packages/evals/test/release-v1.test.ts`, `packages/evals/test/release-v1.integration.test.ts`
- **Decision**: Port every suite before writing production code. Allowed `DEV-08` adjustments: `422 ValidationFailed` for schema validation (where legacy returned `400` on body schema errors except `400 EmptyScope` for empty `active_source_ids`), `createTestApp()` harness instead of `startTestApi()`, and HTTP status/code alignment (`API-01..17` conventions established in 4.5.1).

## R2. Source Ingestion & Local Signed Upload Transport (`FR-SI-01`, `FR-WM-07`, `FR-PL-01`, `FR-PL-02`)

- **Findings**:
  - `packages/cloud/src/storage.ts` `LocalObjectStorage.createUploadUrl` returns `{ url: "${publicBaseUrl}/dev-storage/upload/${token}", method: "PUT", headers: { "content-type": ... }, expires_at }`.
  - In `v4.0-legacy:apps/api/src/app.ts`, `PUT /dev-storage/upload/:token` verified the HMAC capability token, validated `Content-Type` and `maxBytes`, and wrote the raw upload bytes to `LocalObjectStorage` when `storage.kind === "local"`.
  - In `apps/api/src/bootstrap.ts`, `json-body.ts` currently registers `body-parser` JSON parsing at 100 KB (`102_400` bytes). Copied text (`POST /api/notebooks/:notebookId/sources/text`) can carry up to 500,000 words (~4–16 MB UTF-8), which legacy handled with a 16 MiB body limit.
- **Decision**:
  - Add `DevStorageController` (`@Public()`) in `apps/api/src/cloud/dev-storage.controller.ts` that handles `PUT /dev-storage/upload/:token` ONLY when the injected `OBJECT_STORAGE` has `kind === "local"` (returning `404 NotFound` when GCS is active). Raw stream reads enforce `claims.maxBytes` before writing. Because `apps/api` enables strict `CORS_ORIGIN` (`PUT` included in CORS methods), cross-origin browser uploads from `apps/web` (`127.0.0.1:4317` → `127.0.0.1:4318`) work without a proxy.
  - Extend `apps/web/src/proxy.ts` CSP `connect-src` with `https://storage.googleapis.com` so signed GCS V4 PUTs work in Cloud Run deployments (`originOf(API_BASE_URL)` already covers local PUTs).
  - Support a 16 MiB JSON body parser for `/api/notebooks/:notebookId/sources/text` (or parse raw body inside `SourcesController` / middleware for that path while keeping 100 KB default elsewhere) AFTER `NotebookOwnershipGuard` passes, so foreign notebooks still receive `403` before reading upload bytes (`FR-PL-01`).

## R3. Grounded Chat ADK Boundary & SSE Streaming (`FR-GC-01..03`, `FR-GC-06`, `NFR-SEC-01`, `D13`, `D23`)

- **Findings**:
  - `v4.0-legacy:apps/api/src/chat/model.ts` uses `@google/adk` (`2.5.0`) `LlmAgent` + `InMemoryRunner` + `Gemini` via `resolveEnterpriseGeminiConfig` from `@everlast-lm/cloud` (`D23` EU multi-region Flash with LOW thinking and keyless ADC; ignores `GEMINI_API_KEY`/`GOOGLE_API_KEY`). Every turn deletes its in-memory ADK session in a `finally` block (`CHAT-SESS-01..02`).
  - `apps/api/src/common/sse.ts` `SseResponder` already implements the exact `D13` / `FR-PL-01` contract: if an error is thrown before the first `send(...)` call, it propagates to `ErrorEnvelopeFilter` (returning JSON `400`/`403`/`409`/`422`); once `status` has been sent, errors emit `event: error` with `{ error, request_id }`.
  - `packages/db/src/scoped-context.ts` (`retrieveScopedChunks`, `getSnapshotChunksByIds`, `readSourceForInspection`) and `packages/db/src/chat-history.ts` (`getOrCreateThread`, `publishTurn`, `clearThread`, `loadVisibleThread`, `searchThread`) already enforce `C-02` snapshots, `generation_epoch` fencing, and deleted-source projection.
- **Decision**:
  - Add `@google/adk` (`2.5.0`), `@google/genai` (`^3.6.1`), and `zod` (`^4.6.7`) to `apps/api/package.json`.
  - Wrap `packages/db` operations with Kysely-typed mappers/repositories (`packages/db/src/sources/`, `packages/db/src/chat/`) for `FR-PL-03` DB-to-UI type propagation while delegating atomic transactions/locks to the proven `packages/db` adapters.
  - Keep `apps/api` strictly independent of `apps/worker` (`CC-09`). `JOB_NOTIFIER` defaults to a no-op / Cloud Tasks HTTP or callback hook wired in `CloudModule` and overridden in harnesses (`scripts/serve-api.mjs` triggers `@everlast-lm/worker` in the harness process, never inside `apps/api`).

## R4. Harness Entry (`@everlast-lm/api/testing`) & TypeScript Build Order (`CC-09`, `FR-PL-03`)

- **Findings**:
  - `scripts/test/platform-cleanup.test.mjs` asserts that NO `package.json` lists `@everlast-lm/api` in `dependencies` and that `apps/api/package.json` exports ONLY `./testing` (`dist/testing/index.{js,d.ts}`).
  - `scripts/architecture/roles.mjs` permits `@everlast-lm/evals` (a declared `HARNESS_PACKAGES` entry) to depend on `@everlast-lm/api` via `devDependencies` and import `@everlast-lm/api/testing`.
  - `pnpm typecheck --force` (used in `scripts/type-proofs.mjs`) and `scripts/lint.mjs` (`tsc -b --noEmit`) run in clean checkouts where `apps/api/dist/` might not exist yet unless `apps/api` is built first.
- **Decision**:
  - Add `"@everlast-lm/api": "workspace:*"` to `packages/evals/package.json` `devDependencies`.
  - Extend `apps/api/src/testing/index.ts` (`createTestApp` + `AppOverrides`) to expose `storage`, `embedder`, `groundedModel`, `notifyJobs`, and `onTurnObserved`, plus type exports (`GroundedModel`, `TurnObservation`, `UnverifiableDraftError`, etc.).
  - Update `package.json` `"typecheck"` (`pnpm --filter @everlast-lm/api build && tsc -b --pretty`), `scripts/lint.mjs` (build `apps/api` before `tsc -b --noEmit`), and `.github/workflows/ci.yml` (`deterministic-evals` and `integration-tests` build `@everlast-lm/api` before running Vitest) so `./testing` declarations and JS outputs are always fresh in clean worktrees and CI.

## R5. Frontend Virtualization & Layout Integration (`FR-SI-04`, `FR-UI-01`, `FR-PL-02`)

- **Findings**:
  - `SI-E07` and `FR-SI-04` require opening a `400,000`-word source in the Source Inspector and jumping to a late chunk (e.g. `chk_1500`) in `<= 300 ms` without freezing the browser tab.
  - Rendering thousands of paragraphs eagerly in the DOM freezes React/layout; windowing pages/paragraphs around the active scroll range (and immediately centering the window on `highlight.page_number` when opened via `[n]` or jumped to via `data-chunk-id`) keeps rendered DOM nodes bounded (~10–20 pages) while keeping the target `[data-chunk-id]` element present, scrolled into view, and highlighted deterministically (`GATE-3` 20/20).
- **Decision**:
  - Implement windowed page rendering in `apps/web/src/features/sources/source-inspector.tsx` with automatic window centering on `highlight.page_number` + `requestAnimationFrame` / layout-effect `scrollIntoView({ block: "center" })` on `[data-chunk-id="<id>"]` + highlight class.
  - Keep `Send` disabled in `chat-panel.tsx` until both initial `sources` and `chat` history fetches complete (`GC-E08`), and preserve draft + scroll position when collapsing panels (`UI-E02`) or switching tabs on citation click (`UI-E04`, `UI-E05`).
