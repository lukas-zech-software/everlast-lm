---

description: "Task list for package 4.5.1 — Platform Foundation & Walking Skeleton"
---

# Tasks: Platform Foundation & Walking Skeleton (Package 4.5.1)

**Input**: Design documents from `specs/016-platform-foundation/` ([spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/http-api.md))
**Package Source**: [`spec/requirements/v4.5/package_4_5_1_platform_foundation.md`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) + [`spec/requirements/README.md`](../../spec/requirements/README.md)
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-UI-01`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01` (`D27` removal) | **Release Gate**: `Gate v4.5`

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (0 clarification markers), `research.md`, `data-model.md`, `contracts/`

**Tests**: MANDATORY (`CC-02`). Ported `v4.0-legacy` tests and new spec-derived tests precede the code they cover and must
be observed failing (`Red`) first. A ported test may change only in paths, field names, status codes, error codes and the
harness swap (`DEV-08`); each ported file lists its changes in its header comment.

**Task references**: qualify as `[016-platform-foundation] T001` in commits and hand-offs.

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path.ts`

---

## Phase 1: Setup (Shared Prerequisites & Package Scaffolding)

**Purpose**: Verify prerequisites, record the feasibility checks, remove the v4.0 apps that occupy the new packages' paths, and
wire tooling for the two new workspaces.

- [X] T001 Verify within-release prerequisites: branch `016-platform-foundation` starts from `release/v4.5`, Gate v4.0 PASS (2026-12-09), `.specify/feature.json` → `specs/016-platform-foundation`, `pnpm install --frozen-lockfile` succeeds (`Gate v4.5`, `FR-PL-01`) in `.specify/feature.json`
- [X] T002 Run the five design §10 feasibility checks and record results and fallbacks (`FR-049`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`) in `specs/016-platform-foundation/research.md` — done during planning (R1: all PASS; one scoped `allowBuilds` entry)
- [X] T003 Remove the v4.0 backend and frontend completely with `git rm -r` (sources, tests, configs, `package.json`) so no old code survives as a library (`FR-051`, `FR-PL-01`, `FR-PL-02`, `D26`) in `apps/api/`, `apps/web/`
- [X] T004 Delete the nine `D21` `no-cross-app` records (all `apps/api` → `apps/worker`, task `specs/004` `T035`) without adding or widening any record, and close `T035` as resolved by `D26` (`FR-051`, `D21`, `D26`) in `scripts/architecture-policy.json`, `specs/004-ui-skeleton-quality-gates/tasks.md`
- [X] T005 Remove the deterministic/judged evals that import the old API — `cli.ts`, `runner.ts`, `deterministic-models.ts`, `source-guide-gate.ts` and the tests `release-v1.integration`, `multimodal-deterministic.eval`, `code-execution.eval`, `source-guide-gate.eval`, `notes-roundtrip.eval`, `v3-scale.eval` — plus every other evals module or test that transitively imports a removed file (found by `pnpm typecheck`), their `index.ts` exports and the `@everlast-lm/api` dependency (`FR-052`, `DEV-08`) in `packages/evals/`
- [X] T006 Remove the scripts that import the old apps (`build-web.mjs`, `eval-v3-context.mjs`, `eval-v3-mindmap-viewer.mjs`, `eval-v3-scale.mjs`, `eval-v3-code-execution.mjs`), their root scripts (`build:web`, `eval:v3-context`, `eval:v3-scale`, `eval:v3-code-execution`, `eval:judged`) and the removed tests' entries in the Vitest unit list (`FR-052`, `DEV-08`, `D27`) in `scripts/`, `package.json`, `vitest.config.ts`
- [X] T007 Create the backend package manifest `@everlast-lm/api` (ESM; dependencies `@nestjs/common`/`core`/`platform-express` 12.6, `reflect-metadata`, `rxjs`, `google-auth-library`, `@everlast-lm/contracts`, `@everlast-lm/db`; devDependency `@nestjs/testing`; `exports` only `./testing` → `dist/testing/index.js` with `.d.ts`; scripts `build` = `tsc -p tsconfig.build.json`) and its `tsconfig.json`/`tsconfig.build.json` with `experimentalDecorators`, `emitDecoratorMetadata`, `erasableSyntaxOnly: false` (`FR-PL-01`, `FR-012`, `D26`) in `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/tsconfig.build.json`
- [X] T008 Create the frontend package manifest `@everlast-lm/web` (dependencies `next` 16.5, `react`/`react-dom` 19.3, `firebase` 13, `@everlast-lm/contracts` only as workspace dependency; scripts `build` = `next build`, `start`), `next.config.ts` (`output: "standalone"`, `transpilePackages: ["@everlast-lm/contracts"]`, `outputFileTracingRoot` = repository root without `node:` imports, `poweredByHeader: false`) and `tsconfig.json` with Next's mandatory values preset (`FR-PL-02`, `FR-017`, `FR-021`) in `apps/web/package.json`, `apps/web/next.config.ts`, `apps/web/tsconfig.json`
- [X] T009 Add `kysely` 0.29 to `packages/db`, root devDependencies `kysely-codegen` 0.20, `@testing-library/react`, `@testing-library/dom`, `jsdom`; add `"@firebase/util": false` to `allowBuilds` (scoped review, research R1 #4); gitignore `.next/` and `apps/web/next-env.d.ts`; `pnpm install` updates the lockfile (`FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-049`) in `packages/db/package.json`, `package.json`, `pnpm-workspace.yaml`, `.gitignore`, `pnpm-lock.yaml`
- [X] T010 Add a `web` Vitest project (`apps/web/test/**/*.test.{ts,tsx}`, environment `jsdom`), keep `unit`/`integration` projects excluding it, and add root scripts `test:web`, `db:types`, `db:types:check`, `type-proofs` (`FR-PL-02`, `FR-PL-03`, `CC-02`) in `vitest.config.ts`, `package.json`
- [X] T011 [P] Write a failing ESLint fixture test: `fetch` in `apps/web/src/features/**` is reported by `no-restricted-globals`, `fetch` in `apps/web/src/lib/api/**` is not, and `.tsx` files get the type-aware rule set incl. `switch-exhaustiveness-check` (`FR-020`, `FR-030`) in `scripts/test/web-lint.test.mjs`
- [X] T012 [P] Write a failing architecture fixture test: files under `apps/web/.next/` are not scanned (a `node:fs` import there reports nothing) while the same import in `apps/web/src/` still violates `browser-safe` (`FR-PL-02`, `CC-09`, research R10) in `scripts/test/architecture-rules.test.mjs`
- [X] T013 Extend ESLint to `*.tsx`, restrict `fetch` outside `apps/web/src/lib/api/**`, ignore `packages/db/src/generated/**`, register the browser globals for `apps/web/src/**/*.{ts,tsx}`, and add `.next` to the checker's skipped build-output directories so T011/T012 pass (`FR-020`, `FR-030`, `CC-09`) in `eslint.config.mjs`, `scripts/architecture/utils.mjs`

**Checkpoint**: old apps gone, both new workspaces resolve, `pnpm test:architecture` green with 0 `D21` records.

---

## Phase 2: Foundational (Blocking Package Prerequisites)

**Purpose**: contracts, generated types and Kysely repositories, the backend skeleton (config, database, lifecycle, envelope,
test-app factory) and the frontend skeleton (CSP proxy, runtime config, typed API client). No user story can start before this.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

### Contracts (`packages/contracts`)

- [X] T014 [P] Write failing contract tests: `AppErrorCodeSchema` accepts the 4.5.1 codes incl. new `ServiceUnavailable`; `ErrorEnvelopeSchema` = `{ error: { code, message, details? }, request_id }`; `CreateNotebookBodySchema`/`RenameNotebookBodySchema` are strict (unknown field fails), trim, accept `"  Renamed 🔬 "` → `"Renamed 🔬"` and 100 × `é`, reject whitespace-only and 101 code points ("1–100 Unicode code points after trimming"); `LocalLoginBodySchema` trims the email and accepts 3–320 chars containing `@` only; `SignInMethodSchema` variants `local`/`password`/`oidc`/`saml` (`provider_id`, `firebase: { api_key, auth_domain, tenant_id? }`); `NotebookListResponseSchema`, `NotebookQuotaSchema`, `NotebookDeletionSchema` (`status: Pending | Running | Purged`); `ENDPOINTS` has exactly the methods/paths of [contracts/http-api.md](contracts/http-api.md); `assertNever` throws (`FR-PL-01`, `FR-PL-03`, `FR-WM-01`, `FR-WM-07`, `FR-016`) in `packages/contracts/test/api-contracts.test.ts`
- [X] T015 Implement `AppErrorCodeSchema` (same values as `AppErrorCode` + `ServiceUnavailable`, type derived from the schema) and `ErrorEnvelopeSchema` (`FR-016`, `FR-007`) in `packages/contracts/src/errors.ts`
- [X] T016 [P] Implement notebook request/response schemas reusing `NotebookDtoSchema` and `countCodePoints` (`FR-WM-01`, `FR-WM-07`) in `packages/contracts/src/notebooks.ts`
- [X] T017 [P] Implement `SignInMethodSchema`, `AuthConfigResponseSchema`, `LocalLoginBodySchema` (trimmed email, 3–320 chars, contains `@`), `LocalLoginResponseSchema` (`FR-WM-04`, `D6`, `D22`) in `packages/contracts/src/auth.ts`
- [X] T018 [P] Implement `HealthResponseSchema`/`ReadinessResponseSchema` and `assertNever` (`FR-PL-01`, `FR-030`) in `packages/contracts/src/health.ts`, `packages/contracts/src/assert-never.ts`
- [X] T019 Implement the `ENDPOINTS` manifest (`name → { method, path, public, params?, body?, response, successStatus }`) and helper types `EndpointName`, `EndpointResponse<N>`, `EndpointBody<N>`, then export the new modules (`FR-029`, `FR-PL-03`) in `packages/contracts/src/endpoints.ts`, `packages/contracts/src/index.ts`

### Generated types and Kysely repositories (`packages/db`)

- [X] T020 [P] Write failing tests for the generated-type tooling helpers: normalisation, comparison and unified-diff output; `--check` exits 1 with the diff when the committed file differs or is missing (`FR-031`, `FR-PL-03`) in `scripts/test/db-types.test.mjs`
- [X] T021 Implement `scripts/db-types.mjs` (`--write` / `--check`: scratch database on `TEST_DATABASE_URL`'s server, apply `packages/db/migrations`, `kysely-codegen --dialect postgres --exclude-pattern public.schema_migrations`, Prettier format, write or compare, drop the scratch database) and generate the committed file (`FR-027`, `FR-031`) in `scripts/db-types.mjs`, `packages/db/src/generated/db.ts`
- [X] T022 Implement `createDatabase(pool)` (Kysely `PostgresDialect` over the existing pool) and `type Database = Kysely<DB>` (`FR-027`) in `packages/db/src/kysely.ts`
- [X] T023 [P] Write failing repository integration tests on real PostgreSQL: `ensureUser` keys on `(issuer, subject)` and only updates a changed email; `createNotebook` default title `Untitled notebook`, idempotent replay returns the same notebook, replay after delete → `NotebookNotFound`; 5 concurrent creates at 98 notebooks end at exactly 100 (owner row lock); `listNotebooks` caller-only, `created_at DESC, id`, no `owner_id`; `renameNotebook` trims and advances `updated_at`; `deleteNotebook` writes `cleanup_operations` (`Pending`, prefix `notebooks/<id>/`) + `jobs` (`kind = 'cleanup'`, payload `{ deletion_id }`) and cascades in one transaction; `findNotebookOwner`; `readNotebookQuota` counts `Uploading`/`Processing`/`Ready`, not `Failed`; `getNotebookDeletion` (`FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-PL-03`) in `packages/db/test/notebook-repository.integration.test.ts`
- [X] T024 Repoint the Package 1.1 database tests and other call sites to the Kysely repository (names/paths only, `DEV-08`): DB-01..25, cascade tests, workspace-isolation eval, worker notebook-cleanup tests (`FR-WM-01`, `FR-WM-04`, `NFR-EVAL-04`) in `packages/db/test/workspace.integration.test.ts`, `packages/db/test/workspace-cascade.integration.test.ts`, `packages/evals/test/workspace-isolation.test.ts`, `apps/worker/test/notebook-cleanup*.test.ts`
- [X] T025 Implement typed mappers `toNotebookDto(row: Selectable<Notebooks>)`, `toNotebookDeletion`, `toNotebookQuota` (ISO timestamps via one `formatTimestamp`, `Int8` counts via `Number`), importing every contract type from `@everlast-lm/contracts` (`FR-028`, `FR-PL-03`) in `packages/db/src/workspace/notebook-mappers.ts`
- [X] T026 Implement `ensureUser` on Kysely and remove the `pg` version (`FR-WM-04`, `FR-027`) in `packages/db/src/workspace/user-repository.ts`, `packages/db/src/users.ts`
- [X] T027 Implement the Kysely notebook repository with adapter-owned transactions per [data-model.md](data-model.md#transactions-adapter-owned-cc-09) (create: owner `FOR UPDATE` → idempotency → count vs `notebookLimit` → insert; rename; delete: owner lock → notebook `FOR UPDATE` → `cleanup_operations` → `jobs` → `DELETE`; quota read; deletion read; `findNotebookOwner` returning `null` for malformed IDs without querying), remove the superseded `pg` create/list/get/rename/delete functions from `notebooks.ts` (keeping `requireOwnedNotebook`, `isUuid`, error classes for the other `pg` repositories), and export the new API explicitly so T023/T024 pass (`FR-WM-01`, `FR-WM-07`, `FR-027`, `CC-09`) in `packages/db/src/workspace/notebook-repository.ts`, `packages/db/src/notebooks.ts`, `packages/db/src/index.ts`

### Backend skeleton (`apps/api`)

- [X] T028 [P] Port the configuration part of API-13 and write failing config tests: `MAX_SOURCES_PER_NOTEBOOK` (alias `QUOTA_MAX_SOURCES_PER_NOTEBOOK`) 50 and 300 accepted, default 50, `"49"`, `"301"`, `"50.5"`, `"abc"` stop startup; `AUTH_MODE=local` refused with `NODE_ENV=production` or `K_SERVICE`; `identity-platform` requires a project ID and `IDENTITY_PLATFORM_API_KEY`; `CORS_ORIGIN` absolute and required in production; provider ID → sign-in kind (`password`, `saml.*`, else `oidc`) (`FR-WM-07`, `FR-013`, `FR-005`, `FR-PL-01`) in `apps/api/test/config.test.ts`
- [X] T029 [P] Port HTTP-LOG-01/02 and write failing envelope tests with `@nestjs/testing`: `AppError` → its status/code; unknown route (any method, with or without token) → `404 NotFound`; schema failure, malformed JSON and title rules → `422 ValidationFailed` with `details.issues[{ path, message }]`; body > 100 KB → `413 PayloadTooLarge`; unexpected error → `500 InternalError` "Internal server error" with no cause text, logged once as JSON with `request_id` and sanitized cause; `4xx` not logged as errors; every response carries `X-Request-Id` = envelope `request_id`; `GET /` answers `404` JSON, never HTML (`FR-007`, `FR-008`, `FR-011`, `NFR-SEC-01`, `SC-007`) in `apps/api/test/error-envelope.test.ts`
- [X] T030 [P] Write failing lifecycle tests: migrations complete before any provider uses the database; every `RESTART_SWEEPS` provider (test double) finishes before `listen`; `/readyz` is `503 ServiceUnavailable` until listening and after shutdown starts, `200 { status: "ready" }` in between; `/healthz` always `200`; shutdown closes the pool (`FR-014`, `D16`, `FR-PL-01`) in `apps/api/test/lifecycle.test.ts`
- [X] T031 Implement `loadApiConfig(env)` and `ConfigModule` (token `API_CONFIG`) so T028 passes (`FR-WM-07`, `FR-013`, `FR-PL-01`) in `apps/api/src/config/api-config.ts`, `apps/api/src/config/config.module.ts`
- [X] T032 Implement `DatabaseModule` (pool + `runMigrations` inside the async provider factory before the `Database` provider resolves; pool closed on shutdown) (`FR-014`, `FR-PL-03`) in `apps/api/src/database/database.module.ts`
- [X] T033 Implement `LifecycleModule` (`RESTART_SWEEPS` multi-token, sweeps in `onApplicationBootstrap`, readiness state flipped after `listen` and on shutdown) and `HealthModule` (`/healthz`, `/readyz`, both `@Public()`) so T030 passes (`FR-014`, `D16`) in `apps/api/src/lifecycle/lifecycle.module.ts`, `apps/api/src/lifecycle/lifecycle.service.ts`, `apps/api/src/health/health.module.ts`, `apps/api/src/health/health.controller.ts`
- [X] T034 Implement the transport common layer — request-ID middleware, `@Public()`, `@CurrentUser()`, global `ErrorEnvelopeFilter` (maps `AppError`, `HttpException`, Standard Schema validation failures, body-parser `entity.parse.failed`/`entity.too.large`, unknown errors) and the JSON logger — so T029 passes (`FR-007`, `FR-008`, `FR-011`, `NFR-SEC-01`) in `apps/api/src/common/`
- [X] T035 Implement `createApp(config, options)` (Express platform, JSON body limit 100 KB, global `StandardSchemaValidationPipe`, CORS for `CORS_ORIGIN` with headers `Authorization`, `Content-Type`, `Idempotency-Key` and exposed `X-Request-Id`, shutdown hooks), `AppModule` (composition root) and `main.ts` (listen, then mark ready) (`FR-001`, `FR-002`, `FR-005`, `FR-014`) in `apps/api/src/bootstrap.ts`, `apps/api/src/app.module.ts`, `apps/api/src/main.ts`
- [X] T036 Implement the harness entry `createTestApp({ databaseUrl, env, overrides, testRoutes })` (local auth, provider overrides; it never creates databases itself) and the test helper `startTestApi()` that creates a fresh test database via `@everlast-lm/db/testing` and passes its URL with `api.fetch(path, { as, method, json, headers })` matching the legacy harness (`FR-012`, `FR-050`, `DEV-08`) in `apps/api/src/testing/index.ts`, `apps/api/test/support.ts`

### Frontend skeleton (`apps/web`)

- [X] T037 [P] Write failing proxy tests: each response gets a fresh base64 nonce; the CSP contains `script-src 'self' 'nonce-<n>' 'strict-dynamic'`, `style-src 'self' 'nonce-<n>'`, `connect-src` with the `API_BASE_URL` origin, `object-src 'none'`, `frame-ancestors 'none'`, no `'unsafe-inline'`; the request carries `x-nonce` (`FR-022`) in `apps/web/test/proxy.test.ts`
- [X] T038 [P] Write failing API-client tests: `call(name, …)` builds the URL from the runtime base URL and the `ENDPOINTS` path, sends `Authorization: Bearer <token>`, returns the typed body; an error envelope becomes `ApiError { status, code, message, requestId }`; a network failure becomes `ApiUnavailableError`; no other module in `apps/web/src` calls `fetch` (covered by T011) (`FR-020`, `FR-025`, `FR-029`) in `apps/web/test/api-client.test.ts`
- [X] T039 [P] Write failing runtime-config tests: the root layout passes `process.env.API_BASE_URL` read at request time (two renders with different values yield different values) and rejects a non-absolute URL with a visible configuration error (`FR-019`) in `apps/web/test/runtime-config.test.tsx`
- [X] T040 Implement `proxy.ts` (nonce CSP, matcher excluding `_next/static`, `_next/image`, `favicon.ico`) so T037 passes (`FR-022`) in `apps/web/src/proxy.ts`
- [X] T041 Implement the typed API client and errors so T038 passes (`FR-020`, `FR-025`, `FR-029`) in `apps/web/src/lib/api/client.ts`, `apps/web/src/lib/api/errors.ts`
- [X] T042 Implement the root layout, client providers (runtime config, API client, toasts), `globals.css`, the CSS-module declaration file, typed formatters `formatCount(n: number)` and `formatDateTime(iso: string)`, and `/healthz` so T039 passes (`FR-017`, `FR-019`, `FR-030`) in `apps/web/src/app/layout.tsx`, `apps/web/src/app/providers.tsx`, `apps/web/src/app/globals.css`, `apps/web/src/types/css.d.ts`, `apps/web/src/lib/format/format.ts`, `apps/web/src/app/healthz/route.ts`

**Checkpoint**: `pnpm typecheck`, `pnpm test:unit`, `pnpm test:web`, contract and repository integration tests green; backend starts and answers `/readyz`.

---

## Phase 3: User Story 3 - A uniformly guarded, isolated backend API (Priority: P1) 🎯 MVP foundation

**Goal**: every route authenticated unless public; notebook routes owner-guarded before validation and storage; one envelope;
CORS for the frontend origin; embeddable-media and SSE rules proven via test-only routes (`FR-PL-01`, `FR-WM-04`, `NFR-SEC-02`).

**Independent Test**: `pnpm vitest run apps/api/test/{identity,auth.guard,notebook-ownership.guard,test-only-routes,module-coverage}.test.ts`.

### Tests for User Story 3 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T043 [P] [US3] Port AUTH-01..14 unchanged in behaviour (RS256 only, `kid` required, key cache by `max-age`, unknown `kid` → at most one shared refresh per 60 s, 60 s skew, `aud`/`iss` checks, `sub` 1–128, tenant, revocation cache, local issuer through the same path) (`FR-009`, `NFR-SEC-02`, `FR-WM-04`) in `apps/api/test/identity.test.ts`
- [X] T044 [P] [US3] Port the opt-in live identity test; it reports `UNAVAILABLE` (skipped with reason) without its fixture variables (`FR-WM-04`, `NFR-SEC-02`) in `apps/api/test/identity.integration.test.ts`
- [X] T045 [P] [US3] Write failing auth-guard tests: public routes (`/healthz`, `/readyz`, `/auth/config`, `/auth/local/login`) need no token; protected routes answer `401 Unauthenticated` envelopes for missing, malformed, forged and foreign-issuer tokens; two tokens with the same email but different subjects map to different users, and two tokens with the same subject but different emails map to the same user; `/auth/local/login` is `404` in `identity-platform` mode (`FR-003`, `FR-009`, `FR-013`, `D22`) in `apps/api/test/auth.guard.test.ts`
- [X] T046 [P] [US3] Write failing ownership-guard tests: malformed ID → `404 NotebookNotFound` without any repository call; unknown → `404`; foreign → `403 Forbidden`; an invalid body sent to a foreign notebook gets `403`, not `422` (`FR-010`, `FR-WM-04`, `SC-003`) in `apps/api/test/notebook-ownership.guard.test.ts`
- [X] T047 [P] [US3] Write failing test-only-route tests via `createTestApp({ testRoutes: true })`: media route sends `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, `Vary: Origin` and re-checks auth and ownership per request; raw upload to a foreign notebook → `403` with 0 body bytes read; an error after the first SSE event ends the stream with `event: error` + `data: { error, request_id }` and no JSON envelope; CORS preflight from `CORS_ORIGIN` is allowed, from another origin gets no `Access-Control-Allow-Origin` (`FR-005`, `FR-006`, `FR-010`, `FR-015`) in `apps/api/test/test-only-routes.test.ts`
- [X] T048 [P] [US3] Write a failing module-coverage test: every `apps/api/src/**/*.module.ts` class is compiled by `Test.createTestingModule` in at least one test (`SC-004`, `FR-002`) in `apps/api/test/module-coverage.test.ts`

### Implementation for User Story 3

- [X] T049 [US3] Port the token verifier, Google key source, revocation checker and local issuer into injectable providers (`TOKEN_VERIFIER`, `LOCAL_ISSUER`) so T043 passes (`FR-009`, `NFR-SEC-02`) in `apps/api/src/auth/identity.ts`, `apps/api/src/auth/local-identity.ts`
- [X] T050 [US3] Implement the global `AuthGuard` (`APP_GUARD`; skip `@Public()`; verify; `ensureUser`; attach `{ id, issuer, subject, email }`), `AuthController` (`GET /auth/config` from config, `POST /auth/local/login` only in local mode) and `AuthModule` so T045 passes (`FR-003`, `FR-009`, `FR-013`, `FR-026`) in `apps/api/src/auth/`
- [X] T051 [US3] Implement `NotebookOwnershipGuard` using `findNotebookOwner` so T046 passes (`FR-010`, `FR-WM-04`) in `apps/api/src/notebooks/notebook-ownership.guard.ts`
- [X] T052 [US3] Implement `applyEmbeddableMediaHeaders`, `SseResponder` (events, error event, no envelope after start) and the test-only module registered only by `createTestApp` so T047 passes (`FR-006`, `FR-015`) in `apps/api/src/common/media-headers.ts`, `apps/api/src/common/sse.ts`, `apps/api/src/testing/test-only.module.ts`
- [X] T053 [US3] Run `pnpm check:architecture` and confirm 0 production imports of `@everlast-lm/api` outside `apps/api` and no import of `src/testing` from `main.ts`/`app.module.ts` (`FR-012`, `SC-004`, `CC-09`) in `scripts/check-architecture.mjs`

**Checkpoint**: US3 tests green; protected routes unusable without a valid token.

---

## Phase 4: User Story 1 - Sign in and see only my notebooks (Priority: P1)

**Goal**: admin-created users sign in with the configured method and see only their own notebooks with the notebook counter
(`FR-WM-04`, `FR-PL-02`, `D22`).

**Independent Test**: ported API-01/02/17 pass; `pnpm test:web` sign-in and home tests pass; signing in locally shows an
empty home with `0 / 100 notebooks`.

### Tests for User Story 1 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T054 [P] [US1] Port API-01 (missing/forged/foreign-issuer tokens → `401`; unknown unauthenticated path → `404 NotFound`), API-02 (caller-only list, `notebooks_used`, `notebook_limit: 100`, no `owner_id`) and API-17 (local sign-in token works; `/healthz`, `/readyz`, `/auth/config` public; config body `{ method }`) (`FR-WM-04`, `FR-009`, `FR-041`) in `apps/api/test/notebooks.test.ts`
- [X] T055 [P] [US1] Port the password sign-in test and extend it: no element with test ID `signup`; `signin-message` names the administrator; the email is trimmed; `createUser` is never called; failed sign-in shows the v4.0 message; `local` and `oidc`/`saml` variants render their controls (`FR-026`, `D22`, `NFR-SEC-02`) in `apps/web/test/sign-in.test.tsx`
- [X] T056 [P] [US1] Write failing session tests: the token from the `AuthClient` port is attached by the API client; an expired token that cannot be refreshed returns the user to the sign-in screen; sign-out clears the session (`FR-024`, `FR-020`) in `apps/web/test/auth-session.test.tsx`
- [X] T057 [P] [US1] Write failing home tests: cards render titles and `formatDateTime(updated_at)`; `notebook-counter` shows `"<used> / <limit> notebooks"` via `formatCount`; backend unreachable → `error-state` with working `error-retry`; an error envelope shows its `message`, never raw JSON (`FR-041`, `FR-023`, `FR-025`, `FR-030`) in `apps/web/test/home-page.test.tsx`

### Implementation for User Story 1

- [X] T058 [US1] Implement `GET /api/notebooks` (`NotebooksController.list` typed by `EndpointResponse<"listNotebooks">`, `NotebooksService.list`) and `NotebooksModule` so T054 passes (`FR-WM-04`, `FR-029`, `FR-041`) in `apps/api/src/notebooks/notebooks.controller.ts`, `apps/api/src/notebooks/notebooks.service.ts`, `apps/api/src/notebooks/notebooks.module.ts`
- [X] T059 [US1] Implement the `AuthClient` port, the local adapter (token in `localStorage` per [plan.md implementation decision I2](plan.md#implementation-decisions-2026-12-10-speckit-implement), `POST /auth/local/login` through the API client) and the Firebase adapter (`signInWithEmailAndPassword`, `signInWithRedirect` with `OAuthProvider`/`SAMLAuthProvider`, tenant, `getIdToken()` refresh, sign-out on refresh failure) plus `AuthProvider` so T056 passes (`FR-024`, `FR-026`, `D6`) in `apps/web/src/lib/auth/`
- [X] T060 [US1] Implement the sign-in screen switching over `method.kind` with `assertNever` so T055 passes (`FR-026`, `FR-030`) in `apps/web/src/features/sign-in/sign-in-screen.tsx`
- [X] T061 [US1] Implement the notebook home (grid, `NotebookCard` with typed title/`formatDateTime`, `NotebookCounter` with `formatCount`), `ErrorState` with retry, `Toast` and the `/` route so T057 passes (`FR-041`, `FR-023`, `FR-025`, `FR-030`) in `apps/web/src/features/home/home-page.tsx`, `apps/web/src/features/home/notebook-card.tsx`, `apps/web/src/features/home/notebook-counter.tsx`, `apps/web/src/components/error-state.tsx`, `apps/web/src/components/toast.tsx`, `apps/web/src/app/page.tsx`

**Checkpoint**: US1 tests green; a signed-in user sees only their notebooks.

---

## Phase 5: User Story 2 - Create, open, rename and delete notebooks (Priority: P1)

**Goal**: full notebook lifecycle with idempotent create, title rules, deletion with cascade, and the Add sources dialog frame
after creation (`FR-WM-01`, `FR-WM-04`).

**Independent Test**: ported API-03, 04, 06, 07, 08, 09 and journeys WM-E01..E04, E06 pass against separately started services.

### Tests for User Story 2 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T062 [P] [US2] Port API-03 (201, UUID v4, `Untitled notebook`, unknown field → `422`), API-04 (`Idempotency-Key` replay → same notebook once), API-06 (foreign GET/PATCH/DELETE/quota → `403`; random UUID and `not-a-uuid` → `404`), API-07 (trim, `"  Renamed 🔬 "`, 100 × `é` OK; whitespace, 101 code points, extra field, `{}` → `422 ValidationFailed`), API-08 (`202 { deletion_id, status: "Pending" }`; reads, quota and repeat delete → `404 NotebookNotFound`), API-09 (`GET /api/notebook-deletions/{id}` owner-only, `403` other owner, `404 DeletionNotFound` unknown) (`FR-WM-01`, `FR-WM-04`, `FR-033`..`FR-039`) in `apps/api/test/notebooks.test.ts`
- [X] T063 [P] [US2] Write failing service tests with `@nestjs/testing` and repository overrides: outcome mapping to `AppError`s, `{ notebook, quota }` composition, idempotency key format (a UUID per [plan.md implementation decision I1](plan.md#implementation-decisions-2026-12-10-speckit-implement) → else `422`) (`FR-WM-01`, `FR-002`) in `apps/api/test/notebooks.service.test.ts`
- [X] T064 [P] [US2] Write failing workspace-header tests: Enter and blur save the trimmed title; empty/whitespace → toast "Title cannot be empty" and the saved title restored; 101 code points rejected without truncation; a network failure reverts and toasts "…previous title was restored"; `delete-notebook` asks via `confirm-dialog` (`FR-034`, `FR-035`, `FR-040`) in `apps/web/test/workspace-header.test.tsx`
- [X] T065 [P] [US2] Write failing home-action tests: `create-notebook` navigates to `/notebook/<id>` and sets the pending Add-sources flag; opening a card does not; card menu rename (`card-title-input`, Enter/blur) and delete with `confirm-dialog` (Cancel sends no request) (`FR-033`, `FR-034`, `FR-036`, `FR-037`) in `apps/web/test/home-actions.test.tsx`
- [X] T066 [P] [US2] Write failing workspace-page tests: Add sources frame (`add-sources-modal`, `close-add-sources`, title, placeholder, no upload control) opens only with the pending flag; a `404` shows `notebook-missing` "Notebook no longer exists" without cached content and returns home (`FR-033`, `FR-039`) in `apps/web/test/workspace-page.test.tsx`
- [X] T067 [US2] Port WM-E01..E04 and WM-E06 (10 warm samples, create → workspace with Add sources `<= 1.0 s` P95) to the two-server harness; drop the upload-text assertion of WM-E01 (4.5.2); add WM-NAV: a window marker set on `/` survives opening a card and returning home (no document reload), and a direct load and a refresh of `/notebook/<id>` show that notebook (`FR-WM-01`, `SC-002`, `FR-018`, `SC-005`) in `apps/web/test/e2e/workspace.spec.ts`

### Implementation for User Story 2

- [X] T068 [US2] Implement `POST`, `GET`, `PATCH`, `DELETE /api/notebooks/{notebookId}` and `GET /api/notebook-deletions/{deletionId}` with the ownership guard on `{notebookId}` routes, `Idempotency-Key` handling and typed returns so T062/T063 pass (`FR-033`..`FR-039`, `FR-029`) in `apps/api/src/notebooks/notebooks.controller.ts`, `apps/api/src/notebooks/deletions.controller.ts`, `apps/api/src/notebooks/notebooks.service.ts`
- [X] T069 [US2] Implement home actions (create with idempotency key, card menu rename/delete, `ConfirmDialog`) and the pending Add-sources flag so T065 passes (`FR-033`, `FR-034`, `FR-036`) in `apps/web/src/features/home/`, `apps/web/src/components/confirm-dialog.tsx`, `apps/web/src/lib/navigation/pending-add-sources.ts`
- [X] T070 [US2] Implement the workspace page, header (`home-link`, `notebook-title`, `delete-notebook`, `user-profile`) and `AddSourcesDialog` frame plus the `/notebook/[id]` route so T064/T066 pass (`FR-033`..`FR-040`, `FR-018`) in `apps/web/src/features/workspace/workspace-page.tsx`, `apps/web/src/features/workspace/workspace-header.tsx`, `apps/web/src/features/workspace/add-sources-dialog.tsx`, `apps/web/src/app/notebook/[id]/page.tsx`
- [X] T071 [US2] Rewrite the Playwright config to start the built backend (`AUTH_MODE=local`, `DATABASE_URL=$TEST_DATABASE_URL`, `CORS_ORIGIN`) and the built standalone frontend (`API_BASE_URL`) as two web servers, with a helper that copies `.next/static` into the standalone tree, so T067 passes (`FR-PL-01`, `FR-PL-02`, `SC-005`) in `playwright.config.ts`, `scripts/serve-web.mjs`

**Checkpoint**: US1–US3 green; notebook lifecycle works end to end in the browser.

---

## Phase 6: User Story 6 - Types break the build when not followed through (Priority: P1)

**Goal**: generated table types checked in CI and proofs P0–P12 checking the required consumers (`FR-PL-03`).

**Independent Test**: `pnpm type-proofs` prints P0 PASS and P1–P12 PASS with the expected files in `<= 300 s`;
`pnpm db:types:check` passes and fails after a schema edit.

### Tests for User Story 6 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T072 [P] [US6] Write failing tests for the proof evaluator: parse `tsc` diagnostics into file paths; a proof passes only when type-checking fails and every expected file has a diagnostic; P0 must pass or the run stops; a non-applying patch fails its proof; total time over 300 s fails (`FR-032`, `SC-006`) in `scripts/test/type-proofs.test.mjs`
- [X] T073 [P] [US6] Write failing type-level tests (`expectTypeOf`): every notebook/auth controller method returns `EndpointResponse<N>` for its manifest entry and the web client's `call(N)` resolves to the same type (`FR-029`) in `apps/api/test/endpoint-types.test.ts`

### Implementation for User Story 6

- [X] T074 [US6] Implement `scripts/type-proofs.mjs` (one throwaway worktree, `pnpm install --frozen-lockfile --offline`, real `pnpm typecheck`, reset between patches, summary table, worktree removed in `finally`) so T072 passes (`FR-032`) in `scripts/type-proofs.mjs`
- [X] T075 [US6] Write the five mutation patches per [contracts/type-proofs.md](contracts/type-proofs.md) and confirm each fails only where expected (`FR-032`, `SC-006`) in `scripts/type-proofs/P1-column-rename.patch`, `scripts/type-proofs/P2-contract-field-rename.patch`, `scripts/type-proofs/P3-scalar-change.patch`, `scripts/type-proofs/P4-union-variant.patch`, `scripts/type-proofs/P5-field-type-change.patch`
- [X] T076 [US6] Make T073 pass by typing controller returns and the client from `ENDPOINTS` (`FR-029`) in `apps/api/src/notebooks/notebooks.controller.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/web/src/lib/api/client.ts`
- [X] T077 [US6] Add CI: `pnpm db:types:check` step in the integration job and a `type-proofs` job (`timeout-minutes: 10`) on pull requests (`FR-031`, `FR-032`, `SC-009`) in `.github/workflows/ci.yml`

**Checkpoint**: proofs and drift check green locally.

### Compiler API migration (supersedes the patch mechanism in T072, T074 and T075)

- [X] T107 [US6] Exercise baseline failure, the time budget and disconnected consumers for P1–P12 in `scripts/test/type-proofs.test.mjs` (`FR-PL-03`, `FR-032`, `SC-006`, `CC-02`).
- [X] T108 [US6] Replace patch execution with direct compiler proofs in `scripts/type-proofs.mjs` and `scripts/type-proofs/`, preserving the CI command and expected files (`FR-PL-03`, `FR-032`, `SC-006`).
- [X] T109 [US6] Verify the real suite, regression fixtures, documentation links and harness boundaries on the final diff (`FR-PL-03`, `CC-09`).
- [X] T110 [US6] Reproduce and reject nested decoy reads and conditional default guards. Verify the revised checks against the reference mutations (`FR-PL-03`, `FR-030`, `FR-032`, `CC-02`, `CC-09`).
- [X] T111 [US6] Add compiling negative fixtures for masked column dependencies, prefiltered inputs, extra response keys and detached queries. Check the CI and release entry points first (`FR-PL-03`, `CC-02`).
- [X] T112 [US6] Enforce the named consumer dependencies in the Compiler API checks. Use the same CLI for CI, release dispatch and the local release adapter. Verify the final diff and preserve historical evidence (`FR-PL-03`, `FR-032`, `SC-006`, `CC-09`).

---

## Phase 7: User Story 5 - Base quotas (Priority: P2)

**Goal**: 100-notebook limit enforced atomically, configurable source limit, authoritative quota reporting (`FR-WM-07`).

**Independent Test**: ported API-05, 10, 13, 16 pass; the home disables "+ New notebook" at 100.

### Tests for User Story 5 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T078 [P] [US5] Port API-05 (`{ notebook, quota: { notebooks_used, notebook_limit: 100, sources_used: 0, source_limit: 50, max_source_bytes: 200000000, max_source_words: 500000 } }`), API-10 (seeded `Uploading`/`Processing` count, `Failed` does not), API-13 (an app started with 300 reports `source_limit: 300`) and API-16 (101st → `409 NotebookQuotaExceeded`), plus 5 parallel creates at 98 → exactly 100 (`FR-043`..`FR-045`) in `apps/api/test/notebooks.test.ts`
- [X] T079 [P] [US5] Write failing home-quota tests: at `100 / 100 notebooks` `create-notebook` is disabled; a `409` shows the envelope message in a toast (`FR-044`, `FR-025`) in `apps/web/test/home-quota.test.tsx`

### Implementation for User Story 5

- [X] T080 [US5] Implement `GET /api/notebooks/{notebookId}/quota`, the `NOTEBOOK_LIMITS` provider from config and the quota part of `GET /api/notebooks/{notebookId}` so T078 passes (`FR-043`..`FR-045`) in `apps/api/src/notebooks/`
- [X] T081 [US5] Disable "+ New notebook" at the limit in the home so T079 passes (`FR-044`) in `apps/web/src/features/home/home-page.tsx`

**Checkpoint**: quota behaviour matches the v1 card's base-quota scenarios.

---

## Phase 8: User Story 4 - Empty three-pane workspace shell (Priority: P2)

**Goal**: header plus Sources/Chat/Studio panels with empty states, independent collapse to rails `<= 200 ms`, stored
preference, width-based defaults and tabs below 1024 px (`FR-UI-01`).

**Independent Test**: layout unit tests and ported UI-E01..E03 shell journeys pass.

### Tests for User Story 4 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T082 [P] [US4] Write failing layout-state tests: defaults at 1023 px (tabs, Chat selected), 1024 and 1279 px (Studio collapsed), 1280 px (both open); stored `{ left_collapsed, right_collapsed }` overrides column defaults; invalid stored JSON → defaults; toggles are independent (`FR-048`) in `apps/web/test/layout-state.test.ts`
- [X] T083 [P] [US4] Write failing shell tests: `panel-sources`, `panel-chat`, `panel-studio` with empty states; `collapse-left`/`expand-left`, `collapse-right`/`expand-right` set `data-left-collapsed`/`data-right-collapsed` on `workspace`; the panel transition is declared `<= 200 ms`; `workspace-tabs` with `tab-sources`, `tab-chat`, `tab-studio` below 1024 px (`FR-047`, `FR-048`) in `apps/web/test/workspace-shell.test.tsx`
- [X] T084 [US4] Port UI-E01 (1440×900 shows the three panels), UI-E02 (collapse both, reload keeps the preference) and UI-E03 (defaults at 1440, 1100 and 800 px) without the source-count, chat-draft and citation parts (4.5.2) (`FR-UI-01`, `FR-048`) in `apps/web/test/e2e/layout.spec.ts`

### Implementation for User Story 4

- [X] T085 [US4] Implement the layout state (`localStorage` key `everlast.layout`, viewport breakpoints) so T082 passes (`FR-048`) in `apps/web/src/features/workspace/layout-state.ts`
- [X] T086 [US4] Implement the panels, rails, toggles, tabs and CSS (transition 150 ms) in the workspace page so T083/T084 pass (`FR-047`, `FR-048`) in `apps/web/src/features/workspace/workspace-shell.tsx`, `apps/web/src/features/workspace/workspace-shell.module.css`, `apps/web/src/features/workspace/workspace-page.tsx`

**Checkpoint**: shell complete; panels ready for 4.5.2 content.

---

## Phase 9: User Story 7 - Two separate services and a clean break from the legacy apps (Priority: P2)

**Goal**: separate backend and frontend images and processes, no private-benchmark tooling, CI running on the new layout
(`FR-PL-01`, `FR-PL-02`, `D26`, `D27`, `DEV-08`, `DEV-09`).

**Independent Test**: `node --test scripts/test/platform-cleanup.test.mjs` passes; `pnpm check:kpi-sanity` shows no
private-benchmark warning; both Docker images build locally.

### Tests for User Story 7 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T087 [P] [US7] Write failing cleanup tests: no file, export, script or contract schema named private-benchmark / private measurement / private bridge / private clock exists outside `infra/` (`packages/cloud` `./private-benchmark` export gone, `benchmark:private` gone, `scripts/private-benchmark.mjs` gone, `packages/evals/src/code-execution-collector.ts` gone); `scripts/architecture-policy.json` has 0 `D21` records; `apps/api/Dockerfile` copies no `apps/web` or `.next` output; `apps/api/package.json` exports only `./testing`; no workspace lists `@everlast-lm/api` as a production dependency; `apps/web/src` reads no environment variable other than `API_BASE_URL` and `NODE_ENV` (`FR-053`, `SC-007`, `SC-008`, `FR-012`, `FR-021`) in `scripts/test/platform-cleanup.test.mjs`

- [X] T100 [P] [US7] Write the standalone runtime-config test: when `apps/web/.next/standalone` exists, start two frontend processes from the same build with different `API_BASE_URL` values and assert each page carries its own backend URL and a nonce CSP; without a build it reports `UNAVAILABLE` (skip with reason); the CI e2e job runs it after building (`FR-019`, `FR-022`, `SC-005`) in `scripts/test/web-standalone.test.mjs`

### Implementation for User Story 7

- [X] T088 [US7] Remove the private-benchmark tooling: `packages/cloud/src/private-benchmark*.ts`, its test and `./private-benchmark` export; the private measurement/bridge/clock/qualification schemas in `package-v3-2.ts`/`package-v3-4.ts` and their tests; the code-execution collector and modules/tests used only by it in `packages/evals`; `scripts/private-benchmark.mjs` and `benchmark:private`; keep the infrastructure variables until 4.5.5 (`FR-053`, `D27`, `DEV-09`) in `packages/cloud/`, `packages/contracts/src/`, `packages/evals/`, `scripts/`, `package.json`
- [X] T089 [P] [US7] Write the backend image (multi-stage: install, `tsc -p apps/api/tsconfig.build.json`, runtime with `apps/api/dist`, `packages/*` sources and production `node_modules`, `CMD node apps/api/dist/main.js`) (`FR-001`, `SC-007`) in `apps/api/Dockerfile`
- [X] T090 [P] [US7] Write the frontend image (multi-stage `next build`, runtime copies `.next/standalone`, `.next/static`, `public`; `CMD node apps/web/server.js`; no backend code) (`FR-017`, `FR-021`) in `apps/web/Dockerfile`
- [X] T091 [US7] Make the root image worker-only and drop the `api` role and `WEB_DIST_DIR` from the start script (`FR-PL-01`, `D26`) in `Dockerfile`, `scripts/start.mjs`
- [X] T092 [US7] Rewrite local development to start the backend (watch build), the frontend (`next dev`) and the worker against the local database (`FR-PL-01`, `FR-PL-02`) in `scripts/dev.mjs`
- [X] T093 [US7] Update CI for the new layout: e2e job builds both apps and runs the two-server Playwright config; `deterministic-evals` runs the remaining `packages/evals` suites (`eval:deterministic` → Vitest on `packages/evals/test`); remove the judged job (returns in 4.5.5); keep `opentofu.yml` validation (`FR-052`, `SC-009`, `DEV-08`) in `.github/workflows/ci.yml`, `package.json`
- [X] T094 [US7] Repoint the live-identity reference of the cloud runner to the ported test path without porting the runner (4.5.5) (`FR-052`) in `scripts/test-cloud-dev.mjs`
- [X] T095 [US7] Build both images locally with Docker (no push) and record the result; confirm the API image has no `.next` directory and `GET /` on it answers `404` JSON (`SC-007`, `FR-001`) in `specs/016-platform-foundation/quickstart.md`

**Checkpoint**: separation and cleanup verified; `pnpm check:kpi-sanity` free of `D27` targets.

---

## Phase 10: Polish, Eval Gates & Cross-Cutting Concerns

- [X] T096 [P] Run the deterministic eval suites that remain (`pnpm eval:deterministic`, incl. `NFR-EVAL-04` notebook-level `workspace-isolation`) and record the chat suites (`NFR-EVAL-02`, `NFR-EVAL-04` chat leakage) as `UNAVAILABLE` until 4.5.2 (`NFR-EVAL-04`, `DEV-08`) in `packages/evals/test/`
- [X] T101 [P] Run the unchanged `C-02` suites (`packages/db/test/scoped-context*.integration.test.ts`, `multimodal-scope.integration.test.ts`, `scoped-guides.integration.test.ts`) and confirm they pass without edits (`FR-042`, `C-02`, `CC-03`, `FR-WM-04`) in `packages/db/test/`
- [X] T097 Run the full local verification: `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`, `pnpm test:web`, `pnpm test:integration`, `pnpm db:types:check`, `pnpm type-proofs`, `pnpm test:e2e`, `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, `pnpm check:kpi-sanity`, `node scripts/check-spec-integrity.mjs`; record PASS/FAIL/UNAVAILABLE (`SC-009`, `Gate v4.5`) in `specs/016-platform-foundation/quickstart.md`
- [X] T098 Verify flow-back (`CC-01`): every implementation discovery is reflected in `spec.md`, the 4.5.1 card (and 4.5.2/4.5.4 cards where scope moved), the SRS or a `Dn`; flag (do not invent) any needed new `DEV-xx`/`Dn` (`Gate v4.5`) in `specs/016-platform-foundation/spec.md`, `spec/requirements/v4.5/package_4_5_1_platform_foundation.md`
- [X] T099 Record CC-09 final-diff evidence: inventory rows vs. actual files, dependency directions, explicit exports, workflow owners, removed `D21` records, automated checker results separately from manual review (`CC-09`, `FR-PL-01`) in `specs/016-platform-foundation/plan.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none (first v4.5 package). T003 precedes T007/T008 (same paths).
- **Foundational (Phase 2)**: depends on Setup; blocks all stories. Contracts (T014–T019) before repositories (T020–T027) before backend skeleton (T028–T036); frontend skeleton (T037–T042) needs only contracts.
- **US3 (Phase 3)**: depends on Phase 2; blocks US1/US2/US5 backend work (guards).
- **US1 (Phase 4)** → **US2 (Phase 5)**: US2 extends the controller, home and workspace header introduced by US1.
- **US6 (Phase 6)**: needs the carriers from US1 (counter, card, sign-in switch) and Phase 2 (mappers).
- **US5 (Phase 7)**: needs US2 endpoints; **US4 (Phase 8)**: needs the US2 workspace page.
- **US7 (Phase 9)**: T088 independent after Setup; images/CI after US2 (two-server harness).
- **Polish (Phase 10)**: after all stories.
- Within each story: tests written and observed failing (`Red`) before implementation (`Green → Refactor`).
- **Flow-back on reality gaps**: resolve in `spec.md` and upstream (card / SRS / `Dn`) and rerun `/speckit-analyze` before completing implementation.

### Parallel Opportunities (`[P]`)

- Phase 2: T016–T018 after T015; T020 ∥ T023; T028 ∥ T029 ∥ T030; T037 ∥ T038 ∥ T039.
- US3: T043–T048 all parallel. US1: T054–T057 parallel. US2: T062–T066 parallel. US7: T087 ∥ T100; T089 ∥ T090.
- Task IDs T100/T101 were added by `/speckit-analyze` run 1 and sit in their execution position; IDs are unique, not renumbered.

## Implementation Strategy

MVP = Phases 1–5 (US3 → US1 → US2): a guarded backend, sign-in, and the notebook lifecycle in the browser on two separate
services. Then US6 (type gate), US5 (quotas), US4 (shell), US7 (images, CI, benchmark removal), Polish. Commit after each
task or small group, citing `[016-platform-foundation] T0xx`.

## Architecture Task Coverage (mandatory; CC-09)

- Characterize before extraction: ported tests (T024, T043, T054, T062, T078) pin authorization, idempotency, atomic quota and the delete outbox before the repository move (T027) and new controllers.
- Inventory mapping: each new module/port maps to a row of the plan's boundary inventory (T007, T019, T022–T027, T031–T036, T049–T052, T041, T059).
- Checker fixtures: T011/T012 add failing forbidden/allowed fixtures before T013 changes lint/checker configuration.
- Final verification: T053 (no production import of the backend), T087 (exports, records, images), T099 (final-diff evidence; checker results separate from manual review; missing checks `UNAVAILABLE`).
- Legacy exceptions: T004 removes the nine `D21` records with the code (T003); no allowlist is widened.
- Upstream refresh: T098 flows changes back and reruns analysis when architecture changes.

---

## Phase 11: Convergence

- [X] T102 Assert the Studio empty state "Notes and Studio tools will appear here" in `apps/web/test/workspace-shell.test.tsx` (failing first), then use that text in `apps/web/src/features/workspace/workspace-shell.tsx` per FR-047, US4/AC1 (contradicts)
- [X] T103 Add a workspace test: with the backend unreachable `/notebook/[id]` shows `error-state` and `error-retry` loads the notebook, in `apps/web/test/workspace-page.test.tsx` per US4/AC2, FR-023 (partial)
- [X] T104 Give the frontend process only its own environment (no `DATABASE_URL`, storage signing key or model settings) in `scripts/dev.mjs` and `scripts/serve-web.mjs` per FR-021 (contradicts)
- [X] T105 Add the `card-rename` and `card-delete` test IDs to the card menu items in `apps/web/src/features/home/notebook-card.tsx` and use them in `apps/web/test/home-actions.test.tsx` per contracts/web-ui.md, FR-034, FR-036 (partial)
- [X] T106 Update `README.md` (deterministic eval description, removed `eval:judged` / `eval-v3-scale.mjs` smoke commands, the two-app `pnpm dev`) per FR-052, FR-053 (partial)
