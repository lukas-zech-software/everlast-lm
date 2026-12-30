# Implementation Plan: Platform Foundation & Walking Skeleton (Package 4.5.1)

**Branch**: `016-platform-foundation` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)
**Package Source**: [`spec/requirements/v4.5/package_4_5_1_platform_foundation.md`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) (rebuild of [`spec/requirements/v1/package_1_1_workspace_foundation.md`](../../spec/requirements/v1/package_1_1_workspace_foundation.md) and the `FR-UI-01` shell)
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07` (base quotas), `FR-UI-01` (empty shell), `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01` (`D27` removal only) | **Release Gate**: `Gate v4.5` (#3 and #4 prepared)
**Input**: Feature specification from `specs/016-platform-foundation/spec.md`

## Summary

Package 4.5.1 replaces the v4.0 `apps/api` and `apps/web` with a NestJS backend and a Next.js frontend
(`D26`, `FR-PL-01`, `FR-PL-02`), adds the end-to-end type chain with generated table types and the P0–P5 CI proofs
(`FR-PL-03`), and rebuilds Package 1.1 on it: sign-in for admin-created accounts, notebook create / list / open /
rename / delete with cascade (`FR-WM-01`), owner isolation (`FR-WM-04`), the base quotas (`FR-WM-07`: 100 notebooks,
configurable 50–300 sources, reported per-source limits) and the empty three-column workspace with its full layout
behaviour (`FR-UI-01`). It removes the old apps, the nine `D21` cross-app records, the evals and journeys that imported
the old API (`DEV-08`), and the private-benchmark tooling (`D27`, `DEV-09`).

Technical approach (details in [research.md](research.md)): all five feasibility checks of design §10 passed with no
fallback except one scoped `allowBuilds` entry (`@firebase/util: false`). The backend keeps the legacy URL paths,
answers every error in one envelope, uses `422 ValidationFailed` for all validation failures, and verifies tokens with
the ported v4.0 verifier behind a global guard plus a notebook-ownership guard. Repositories for users, notebooks,
quota reads and deletions move to Kysely over generated types; the migration chain and the worker's cleanup consumer
stay unchanged. The frontend is a client-rendered App Router app with a typed API client, CSS Modules, a nonce CSP and
an auth port with local and Firebase adapters.

## Technical Context

**Language/Version**: TypeScript 7.0.2 (strict, ESM) on Node.js 26 (repository `engines`), pnpm 12 workspaces; `apps/api` compiled with `tsc` 7 (decorators), every other workspace type-stripped; ESLint/architecture checker on the pinned TypeScript 6.0.2 compiler API
**Primary Dependencies**: NestJS 12.6 (`@nestjs/common`, `core`, `platform-express`, `testing`), `reflect-metadata`, `rxjs`; Next.js 16.5 + React 19.3; Firebase Web SDK 13 (auth only); Zod 4 contracts (`packages/contracts`); Kysely 0.29 + `kysely-codegen` 0.20 (dev); `pg` 8. No ADK/`@google/genai` use in this package.
**Storage**: Existing single Cloud SQL PostgreSQL schema (migrations `0001`–`0014` unchanged, `D1`); tables touched: `users`, `notebooks`, `notebook_create_requests`, `sources` (count only), `cleanup_operations`, `jobs`
**Authentication & Residency**: Identity Platform ID tokens (generic OIDC/SAML or email/password, `D6`, `D22` admin-created accounts); local issuer only in dev/test; EU residency unchanged (no infrastructure change, `D3`) — region-map exception: None
**Testing**: Vitest 5 (`unit`, `integration` with real PostgreSQL via `TEST_DATABASE_URL`, new `web` project with jsdom + Testing Library), `@nestjs/testing`, Playwright (journeys against separately started built backend and frontend), `node --test` (scripts), type proofs P0–P12 (`scripts/type-proofs.mjs`), generated-type drift check (`scripts/db-types.mjs --check`)
**Execution Model**: Deterministic request/response services only (no LLM, no pipelines, no `LlmAgent`); the existing worker consumes the `cleanup` job unchanged
**Performance Goals**: create → workspace visible `<= 1.0 s` P95 over 10 warm local samples (WM-E06, `FR-WM-01`); local delete cascade `<= 2.0 s`; type-proof job `<= 5 min` wall clock in CI (`FR-PL-03`); layout collapse/expand `<= 200 ms` (`FR-UI-01`). All hobby-tier feasible (`D24`/`DEV-07`); `pnpm check:kpi-sanity` run in this phase.
**Constraints**: 100 notebooks per user; sources per notebook default 50, configurable 50–300 (invalid stops startup); per-source limits reported as 200,000,000 bytes / 500,000 words; titles 1–100 Unicode code points after trimming; Owner-only access (`v1`–`v5`); C-01..C-03 frozen
**Within-Release Prerequisites**: None — 4.5.1 is the first v4.5 package (`spec/requirements/README.md` v4.5 row); branches from `release/v4.5` and merges back (`D26`); Gate v4.0 PASS 2026-12-09

## Constitution Check (`CC-01`..`CC-09`)

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Every spec requirement (`FR-001`..`FR-053`), plan section, contract and the task list cite SRS IDs; clarifications flowed back to the 4.5.1/4.5.2/4.5.4 cards (commit `8b0429d`). Plan-time refinements (paths, `422 ValidationFailed`, error-code list, `SignInMethod` union, `ServiceUnavailable` code) are recorded in [research.md](research.md) and flowed back into spec `FR-008`/`FR-016` and the 4.5.1 card's scope clarifications before implementation. |
| `CC-02` | **II. Test-First** | PASS | PASS | The [legacy test port plan](#legacy-test-port-plan-cc-02-dev-08) ports seven `v4.0-legacy` files before the code they cover; every `FR-PL-*` rule, Gherkin scenario and numeric limit has a failing-test task before its implementation task (tasks.md). Runners missing until later packages (chat evals) are reported `UNAVAILABLE`. |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | No source reads in this package; `C-02` (`ScopedContextProvider`, `packages/db/src/scoped-context.ts`) is unchanged and its existing integration tests stay green (`FR-042`). |
| `CC-04` | **III. Citations & Leakage** | PASS (N/A) | PASS (N/A) | No answers or citations in this package. Leakage: non-owners get no notebook data (`SC-003`); errors and logs carry no content (`NFR-SEC-01`, envelope tests). Chat leakage scenarios moved to 4.5.2 (owner clarification). |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | All request/response/SSE/error schemas are Zod schemas in `packages/contracts` shared by backend and frontend via one endpoint manifest; `C-01..C-03` untouched; no agent loops. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | First package of v4.5; branch `016-platform-foundation` from `release/v4.5`, merge back only after review (`D26`); no 4.5.2+ scope (uploads, chat, media, charts moved explicitly by owner clarification and recorded on the 4.5.2/4.5.4 cards); `D5`/`D8`/`D10` untouched. |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Global auth guard + ownership guard (Owner-only); notebook quota enforced atomically under an owner row lock; local sign-in refused in production; no model calls (`NFR-SEC-01` N/A for endpoints); `europe-west4` unchanged; frontend holds no server credentials (`FR-021`). |
| `CC-08` | **Platform & Cost** | PASS | PASS | NestJS/Next.js are the constitution 3.0.0 platform; Kysely is the query builder named by `FR-PL-03`/design §7.4 (no new datastore); new web service scales to zero (deploy in 4.5.5, no infra change here); `pnpm check:kpi-sanity`: 0 failures (5 `CEREMONY_CREEP` warnings, all in files this package deletes under `D27`). |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS | PASS | Boundary inventory below; workflow owners recorded; no exception requested; the nine `D21` records are deleted, none added or widened; automated checks (`pnpm test:architecture`, `check:architecture`, `check:architecture-artifacts`) are available and run per task phase. |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-PL-01`, `FR-PL-03` | `packages/contracts/src/{errors,auth,notebooks,health,endpoints,assert-never}.ts` (4.5.1 package) | contract | `AppErrorCodeSchema`, `ErrorEnvelopeSchema`, `SignInMethodSchema`, notebook request/response schemas, `ENDPOINTS` manifest, `assertNever` via `@everlast-lm/contracts` | consumed by `apps/api`, `apps/web`, `packages/db`; depends on `zod` only (`contracts-only`) | n/a | `packages/contracts/test/api-contracts.test.ts` (strict schemas, title code points, envelope); `check:architecture` contracts-only = 0 |
| `FR-PL-03`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07` | `packages/db/src/kysely.ts`, `src/generated/db.ts`, `src/workspace/{user-repository,notebook-repository,notebook-mappers}.ts` | adapter (SQL, transactions, row locks, outbox insert) + typed mappers | `createDatabase(pool)`, `type Database`, `ensureUser`, `createNotebook`, `listNotebooks`, `getNotebook`, `renameNotebook`, `deleteNotebook`, `readNotebookQuota`, `getNotebookDeletion`, `findNotebookOwner` | consumed by `apps/api` (production), `apps/worker`/`packages/evals` tests; depends on `pg`, `kysely`, `@everlast-lm/contracts` | `apps/api/src/database/database.module.ts` | `packages/db/test/workspace.integration.test.ts` (DB-01..25 repointed), `workspace-cascade.integration.test.ts`, `notebook-repository.integration.test.ts`; P1/P5 proofs |
| `FR-PL-01` | `apps/api/src/main.ts`, `app.module.ts`, `bootstrap.ts`, `config/`, `database/`, `lifecycle/` | composition root, configuration, lifecycle | none (service); `./testing` → `dist/testing/index.js` | no production importer anywhere; harnesses only via `./testing` | `apps/api/src/app.module.ts` | `apps/api/test/lifecycle.test.ts` (migrate → sweeps → listen order, readiness), `config.test.ts` (API-13), `check:architecture` no-cross-app = 0 |
| `FR-PL-01`, `NFR-SEC-01` | `apps/api/src/common/` (`error-envelope.filter.ts`, `request-id.middleware.ts`, `public.decorator.ts`, `current-user.decorator.ts`, `media-headers.ts`, `sse.ts`) | transport cross-cutting | `ErrorEnvelopeFilter`, `Public`, `CurrentUser`, `applyEmbeddableMediaHeaders`, `SseResponder` | used by `apps/api` modules only | `app.module.ts` (`APP_FILTER`) | `error-envelope.test.ts` (HTTP-LOG-01/02 port, 401/403/404/422/409/413/500 envelopes, no content in logs), `test-only-routes.test.ts` (media headers, SSE error event) |
| `FR-PL-01`, `FR-WM-04`, `NFR-SEC-02`, `D22` | `apps/api/src/auth/` (`auth.module.ts`, `auth.guard.ts`, `identity.ts`, `local-identity.ts`, `auth.controller.ts`) | transport guard + identity adapter | `TOKEN_VERIFIER` token, `AuthGuard` (`APP_GUARD`), `GET /auth/config`, `POST /auth/local/login` | depends on `@everlast-lm/db` (`ensureUser`), contracts, `google-auth-library` (revocation) | `auth.module.ts` | `identity.test.ts` (AUTH-01..14 port), `auth.guard.test.ts`, `identity.integration.test.ts` (opt-in, `UNAVAILABLE` without fixtures) |
| `FR-WM-01`, `FR-WM-04`, `FR-WM-07` | `apps/api/src/notebooks/` (`notebooks.module.ts`, `notebooks.controller.ts`, `deletions.controller.ts`, `notebooks.service.ts`, `notebook-ownership.guard.ts`) | transport (controllers, guard) + service | `NotebooksService`, `NotebookOwnershipGuard`, `NOTEBOOK_LIMITS` token | depends on `@everlast-lm/db`, contracts, `config` | `notebooks.module.ts` | `notebooks.test.ts` (API-01..10, 13, 16, 17 port), `notebook-ownership.guard.test.ts`, `notebooks.service.test.ts` |
| `FR-PL-01` | `apps/api/src/health/` | transport | `GET /healthz`, `GET /readyz` | `lifecycle` readiness state | `health.module.ts` | `lifecycle.test.ts` (`/healthz`, `/readyz` states) |
| `FR-PL-01` (test-only) | `apps/api/src/testing/` (`index.ts`, `test-only.module.ts`) | harness entry | `createTestApp(options)`, `TestApp` | harnesses only (`apps/api/test`, later evals/E2E); never imported by `main.ts` | `testing/index.ts` | `test-only-routes.test.ts`; `check:architecture` no-production-harness-import = 0 |
| `FR-PL-02`, `FR-WM-01`, `FR-UI-01` | `apps/web/src/` (`proxy.ts`, `app/`, `lib/api/`, `lib/auth/`, `lib/format/`, `features/{sign-in,home,workspace}/`, `components/`) | frontend transport client, views | `src/lib/api/client.ts` (`createApiClient`), `AuthClient` port | production workspace dependency `@everlast-lm/contracts` only (`browser-safe`); `fetch` only in `src/lib/api/**` (ESLint) | `app/layout.tsx` + `app/providers.tsx` | `apps/web/test/*.test.tsx` (web project), `apps/web/test/e2e/*.spec.ts` (WM-E01..E04, E06; UI-E01..E03 shell), P2–P5 proofs, `check:architecture` browser-safe = 0 |
| `FR-PL-03` | `scripts/db-types.mjs`, `scripts/type-proofs.mjs`, `scripts/type-proofs/*.mjs` | build/CI tooling | CLI only | dev tooling reads the workspace and runs the TypeScript compiler | `.github/workflows/ci.yml` (`integration-tests`, `type-proofs`) | `scripts/test/type-proofs.test.mjs`, `scripts/test/db-types.test.mjs` |

- **Workflow ownership**:
  - *Authorization*: `AuthGuard` (global, every non-`@Public()` route) verifies the token and provisions the user;
    `NotebookOwnershipGuard` (every route with `:notebookId`) answers `404` for malformed/missing and `403` for
    foreign notebooks before pipes, body handling or any storage; repositories still filter by `owner_id` in every
    statement (defence in depth, `FR-WM-04`). Deletion status: service checks the deletion's owner (`403`/`404`).
  - *Transactions and quota*: `packages/db/src/workspace/notebook-repository.ts` owns every transaction: create
    (owner row `FOR UPDATE` → idempotency lookup → count → insert, so concurrent creates cannot pass 100), rename
    (single `UPDATE … RETURNING`), delete (owner lock → notebook `FOR UPDATE` → `cleanup_operations` insert →
    `jobs` outbox insert → `DELETE notebooks`, one transaction; FK cascades remove relational children).
  - *Dispatch*: unchanged outbox; the existing worker drains `cleanup` jobs (`apps/worker`), payload `{ deletion_id }`.
  - *Cancellation / publication*: none in this package.
  - *Recovery (`D16`)*: `LifecycleService.onApplicationBootstrap` runs every provider bound to `RESTART_SWEEPS`
    before `listen`; 4.5.1 registers none (chat/studio sweeps return with their packages); readiness turns true only
    after `listen` and false on shutdown.
  - `C-02`, `C-03`, `D13` unaffected; `D16` preserved (one instance, sweeps before listen).
- **Simple CRUD rationale**: `NotebooksController` → `NotebooksService` → repository. The service is thin but real:
  it applies configured limits, maps repository outcomes (`NotebookNotFound`, quota) to `AppError`s and composes the
  `{ notebook, quota }` read; controllers own only HTTP concerns (status codes, `Idempotency-Key` header, schemas).
  `HealthController` reads lifecycle state directly (no service layer needed). `AuthController` delegates to the
  identity adapter.
- **Dependency review**: inspected `packages/evals/package.json` (drops `@everlast-lm/api`), `scripts/start.mjs`,
  `scripts/dev.mjs`, `scripts/build-web.mjs` (deleted), `scripts/eval-v3-{context,mindmap-viewer,scale,code-execution}.mjs`,
  `scripts/test-cloud-dev.mjs`, `scripts/architecture-policy.json`, `scripts/architecture/rules/browser-safe.mjs`
  (rule kept; `@everlast-lm/web` name kept), `Dockerfile`, `.github/workflows/ci.yml`, `vitest.config.ts`,
  `playwright.config.ts`, root `tsconfig.json` references. New manifest edges: `apps/api` → `contracts`, `db`;
  `apps/web` → `contracts` (production), no devDependency on another app; `packages/db` → `kysely`. No path aliases, no
  dynamic imports, no wildcard package exports; `apps/api` exports only `./testing`. Re-check on the final diff in
  convergence.
- **Legacy exceptions**: none requested. The nine `D21` `no-cross-app` records (`apps/api` → `apps/worker`,
  task `specs/004` `T035`) are deleted with the old code; `T035` is closed as resolved by `D26`.
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`
  exist and are run per phase; manual review evidence (the inventory above) is recorded separately in convergence.

## CC-09 review of the Compiler API proofs (T107–T112)

T111–T112 cover the same `FR-PL-03` development boundary. The release adapter in `scripts/release-orchestrator/project.mjs` delegates to the existing CLI with fixed arguments, the normal workspace lock and bounded runtime. The CI job runs for each CI event and remains a dependency of the judged release job. Check actual row reads, direct formatter and switch inputs, precise progress defaults and generated query targets against compiling negative fixtures. Keep deployable applications, database generation, release authorization and approved exceptions unchanged.

Manual review of T111–T112 confirmed the CLI and CI job ID are unchanged. The local adapter ran the same command successfully. The checked workflow requires its result before judged evaluation. All 14 consumer targets are retained. The strengthened rules rejected all 28 comparison variants, including pre-switch filters. No production changes or exceptions were needed.

For T110, verify the component's own input and require the default clause to guard the switched value directly. Regression fixtures must reject unused nested consumers and partial switches hidden by a fallback (`FR-030`, `FR-032`).

The [runner](../../scripts/type-proofs.mjs) owns P0 and the 300-second limit. Its helpers read database, API and web
sources using the existing development compiler dependency. The CI command, production imports, exports, runtime
workflow owners and architecture exceptions are unchanged. The [regression tests](../../scripts/test/type-proofs.test.mjs)
exercise separate consumer fixtures that still compile after losing a dependency, including both sides of P5 and P12. The final review
matched all 14 consumer checks to the original P1–P12 targets. The [comparison](../../scripts/type-proofs-comparison.md) records where earlier verdicts diverged. The architecture tests passed and the boundary and
artifact checks reported zero findings (`FR-PL-03`, `FR-032`, `SC-006`).

## CC-09 Final-Diff Evidence (2026-12-10, T099)

Checked on the final diff `release/v4.5...016-platform-foundation` (478 files, +13,648 / −73,029; the old `apps/api` and
`apps/web` removed). Automated results and manual review are recorded separately.

**Automated checkers** (run on the final commit):

| Checker | Result |
| :- | :- |
| `pnpm test:architecture` | PASS, 72 tests (incl. the new walker test for `next-env.d.ts`) |
| `pnpm check:architecture` | PASS, 0 findings, 0 legacy exceptions; also with `--base-ref release/v4.5` |
| `pnpm check:architecture-artifacts` | PASS, 0 findings; also with `--base-ref release/v4.5` |
| ESLint `no-restricted-globals` (`fetch` outside `src/lib/api/**`) | PASS (`pnpm lint`, `scripts/test/web-lint.test.mjs`) |
| `scripts/test/platform-cleanup.test.mjs` | PASS, 7 tests (no retired tooling, no `D21` records, backend image without frontend output, `./testing` the only backend export with no production importer, frontend env limited to `API_BASE_URL`/`NODE_ENV`) |

**Manual review** (inventory above against the actual files):

- *Inventory vs. files*: every listed module exists. Deviations, all inside the listed owners: `apps/api/src/common/`
  holds `request-context.ts` (the `X-Request-Id` middleware, first in the chain; replaces the planned `request-id.middleware.ts`),
  `error-envelope.ts` (status/code mapping used by the filter) and `json-body.ts` (the `body-parser` JSON limit, Nest's
  own parser disabled in `bootstrap.ts`); the filter is registered with `app.useGlobalFilters` in `bootstrap.ts` instead
  of `APP_FILTER`, so body-parser failures before routing get the same envelope. `apps/web/src` adds
  `lib/{config,errors,navigation,text}/`, `components/{toast,error-state,confirm-dialog}` and
  `app/runtime-config-boundary.tsx`, all view or client helpers.
- *Dependency directions*: `apps/api` → `@everlast-lm/contracts`, `@everlast-lm/db` and `@everlast-lm/cloud/log`
  (structured failure logging only; the inventory omitted this pre-existing package edge), dev → `testkit`; no
  `apps/worker`, `@everlast-lm/notes` or other application import (both edges removed). `apps/web` → `@everlast-lm/contracts`
  only (plus `next`, `react`, `firebase`); `fetch` only in `src/lib/api/client.ts`; `process.env` only in `proxy.ts`
  and `app/layout.tsx` (`API_BASE_URL`, `NODE_ENV`). `packages/evals` dropped `@everlast-lm/api`; its existing
  `@everlast-lm/worker` edge (test harness package, unchanged from `release/v4.5`) is not new. No path aliases, no
  dynamic imports in either application.
- *Explicit exports*: `apps/api` exports only `./testing` (`dist/testing/index.js`); `packages/cloud` lost
  `./private-benchmark`; `packages/db` exports `.` and `./testing`; no wildcard exports.
- *Workflow owners*: as stated above. Controllers own HTTP (status, `Idempotency-Key`, schemas, `EndpointResponse<N>`
  return types); `NotebooksService` owns limits, idempotency-key validation and outcome mapping; the repository owns
  every transaction, row lock and the cleanup outbox insert; `AuthGuard`/`NotebookOwnershipGuard` own authorization
  before body handling. `D16` (one instance, sweeps before `listen`) and `C-02` unchanged; the four `C-02` suites pass
  with only their notebook setup calls repointed (T101).
- *Removed `D21` records*: the nine `no-cross-app` records are gone from `scripts/architecture-policy.json` (0 `D21`
  entries remain); `specs/004` `T035` is resolved by `D26`.
- *Exceptions*: none requested or added. Result: no new violation; CC-09 evidence complete.
- *Recheck after convergence (T102–T106)*: the final diff `release/v4.5...016-platform-foundation` has 481 files
  (+13,860 / −73,035). Convergence changed only views and tests in `apps/web`, the README and scripts; the one new
  edge is script-to-script (`scripts/dev.mjs` imports `frontendEnv` from `scripts/serve-web.mjs`). No application or
  package manifest, export or import edge changed. All checkers above re-ran green on the final commit (72 / 0 / 0
  findings, also against `release/v4.5`).
- *Recheck for `fix/custom-domain-cors` (2026-12-19; `FR-005`, `FR-PL-02`, `FR-SI-01`)*: updated
  `apps/api/src/config/api-config.ts`, `apps/api/src/bootstrap.ts`,
  `apps/api/src/connections/{oauth-state,connections.controller,connections.service}.ts` (comma-separated multi-origin
  `CORS_ORIGIN` and validated Drive OAuth `returnOrigin`), `apps/web/src/features/sources/drive-picker.ts` (dynamic
  `setOrigin(window.location.origin)`), unit/OpenTofu tests, and `infra/` `additional_web_origins`. Manual review:
  no new package/module dependency edges, no new exports, no new `process.env` reads in `apps/web/src`, no exceptions
  requested. Automated checkers: `pnpm test:architecture` (PASS, 72 tests), `pnpm check:architecture` (PASS,
  0 findings), `pnpm check:architecture-artifacts` (PASS, 0 findings), `node scripts/check-spec-integrity.mjs` (PASS),
  `pnpm check:kpi-sanity` (PASS, 0 findings).

## Legacy Test Port Plan (CC-02, DEV-08)

Ported before the code they cover. Allowed changes: paths, field names, status codes, error codes (`DEV-08`), plus the
harness swap (`startTestApi()` → `createTestApp()` from `apps/api/src/testing`). Every change is listed in the ported
file's header comment.

| Legacy file (`v4.0-legacy`) | New file | Scenarios | Known changes |
| :- | :- | :- | :- |
| `apps/api/test/workspace.test.ts` | `apps/api/test/notebooks.test.ts` (integration) | API-01..10, 13, 16, 17 (API-14 → 4.5.2) | API-01 unknown unauthenticated path `401` → `404 NotFound` (card `FR-PL-01`); API-07 invalid title code `InvalidTitle` → `ValidationFailed`; API-17 auth-config body `{ mode, identity_platform }` → `{ method }` (R5); API-13 asserts via `loadApiConfig` |
| `apps/api/test/identity.test.ts` | `apps/api/test/identity.test.ts` (unit) | AUTH-01..14 | import paths only |
| `apps/api/test/identity.integration.test.ts` | `apps/api/test/identity.integration.test.ts` | opt-in live identity check | import paths; `UNAVAILABLE` without fixtures |
| `apps/api/test/http-send-error.test.ts` | `apps/api/test/error-envelope.test.ts` (unit) | HTTP-LOG-01/02 | the subject becomes the global exception filter |
| `apps/web/test/workspace.spec.ts` | `apps/web/test/e2e/workspace.spec.ts` | WM-E01..E04, E06 (WM-E05 and the upload-text assertion → 4.5.2) | harness: separately started backend + frontend |
| `apps/web/test/layout.spec.ts` | `apps/web/test/e2e/layout.spec.ts` | UI-E01..E03 shell parts (source count, chat draft, UI-E04/E05 → 4.5.2) | — |
| `apps/web/test/password-signin.test.ts` | `apps/web/test/sign-in.test.tsx` (web project) | no sign-up, administrator hint, trimmed email, never `createUser` | rendered with Testing Library instead of the legacy DOM helper |

The Package 1.1 database tests (`packages/db/test/workspace.integration.test.ts` DB-01..25,
`workspace-cascade.integration.test.ts`), `packages/evals/test/workspace-isolation.test.ts` and
`apps/worker/test/notebook-cleanup*.test.ts` stay in place; only call sites change where the repository moves to
Kysely (field names/paths only).

## Analyze Decisions (2026-12-10, `/speckit-analyze` run 1)

Taken with the recommended option under the owner's standing authorisation; none adds a `DEV-xx`/`Dn`, changes the
constitution, requests an architecture exception or recalibrates a KPI.

1. **`FR-WM-07` split is not a package move (Constitution V).** SRS §5.3 assigns 4.5.1 only the "Basis-Quoten aus
   `FR-WM-07`"; the 200 MB / 500,000-word limits and slot reservation are enforced on upload, which SRS §5.3 assigns to
   4.5.2 through `FR-SI-01` subset A (its card lists them as input constraints). The owner clarification (spec FR-046)
   and both cards record the split; the feature still ships in release v4.5 before Gate v4.5. No `Dn` required.
2. **v3 eval scripts removed entirely** (`eval-v3-scale.mjs`, `eval-v3-code-execution.mjs`, `eval-v3-context.mjs`,
   `eval-v3-mindmap-viewer.mjs`), not only their private-benchmark parts: all four import the removed apps
   (`FR-052`, `DEV-08`); the local scale eval returns in 4.5.4 (`D27`, `DEV-09`); Principle III's `release/v4.5`
   exception covers the gap.
3. **Judged release job and `eval:judged` removed until 4.5.2/4.5.5**: the judged CLI depends on the old API's chat model
   (`FR-052`; Principle III `release/v4.5` exception; Gate v4.5 live evaluation in 4.5.5).
4. **Harness boundary**: `createTestApp` receives a `databaseUrl`; test databases are created only in harness code
   (`apps/api/test/support.ts`) (`CC-09`, `D25`).
5. **Coverage additions**: WM-NAV journey (`FR-018`), standalone two-process runtime-config test T100 (`FR-019`,
   `SC-005`), unchanged `C-02` suites T101 (`FR-042`), plus boundary values and identity cases in T014/T045/T082/T087.

## Implementation Decisions (2026-12-10, `/speckit-implement`)

Recorded under the same authorisation and limits as the analyze decisions above.

- **I1 — `Idempotency-Key` stays a UUID** (`FR-WM-01`, `DEV-08`, data-model "no migration"): the contract draft said
  "1–128 visible ASCII", but `notebook_create_requests.idempotency_key` is a `UUID` column and v4.0 accepted UUIDs
  only. Keeping the v4.0 rule avoids a migration; a malformed key is `422 ValidationFailed`.
  [contracts/http-api.md](contracts/http-api.md) and `IdempotencyKeySchema` were aligned.
- **I2 — the local sign-in token lives in `localStorage`** (`FR-013`, `FR-024`, `FR-039`, `DEV-08`): T059 said
  `sessionStorage`, but the ported `WM-E04` opens the notebook in a second tab of the same browser, which must be
  signed in; v4.0 kept the local token in `localStorage` and the Firebase adapter persists across tabs as well. The
  local adapter is development/test only; the token still expires (`expires_in`) and sign-out clears it.
- **I3 — CSP `frame-src` is the default Identity Platform auth domain** (`FR-021`, `FR-022`): the frontend reads
  only `API_BASE_URL` and `NODE_ENV` ([contracts/web-ui.md](contracts/web-ui.md) environment list), so the proxy
  cannot know a configured auth domain before the page asks `GET /auth/config`. `frame-src` is fixed to
  `'self' https://*.firebaseapp.com`, which covers the backend default `<project>.firebaseapp.com`; a custom
  `IDENTITY_PLATFORM_AUTH_DOMAIN` (none is configured in `infra/`) would need this list extended.
- **I4 — compiler proofs** (`FR-032`, `SC-006`, `CC-09`): Force a full baseline once, then inspect the database, web and API consumers under their own compiler settings. Compare field origins, formatter types, exhaustive branches and typed query arguments in the [proof catalogue](../../scripts/type-proofs.md). Only the development harness loads the compiler. CI runs positive and negative fixtures and the real suite.
- **I5 — endpoint type tests per application** (`FR-028`, `CC-09`): `apps/api/test/endpoint-types.test.ts` checks the
  controllers' `EndpointResponse<N>` return types and `apps/web/test/endpoint-types.test.ts` the client; one shared
  test would import across applications (`no-cross-app`).
- **I6 — removed tests that drove removed tooling** (`FR-053`, `D27`, `DEV-09`): `CE-PERF-12..14` spawned the deleted
  `scripts/eval-v3-code-execution.mjs`; the v3 scale capture/import modules and their runner test were private
  evidence plumbing. Removed; the aggregation rules (`CE-PERF-01..11`), `v3-scale-client.ts` and
  `v3-scale-fixture.ts` stay.
- **I7 — images and CI** (`FR-001`, `FR-017`, `FR-052`, `D26`): the root `Dockerfile` is worker-only and
  `scripts/start.mjs` exits `64` for `SERVICE_ROLE=api`; `infra/modules/compute` still starts the API from the root
  image with `SERVICE_ROLE=api`, so the 4.5.5 cut-over must switch the `api` service to the `apps/api/Dockerfile`
  image (flowed to the [4.5.5 card](../../spec/requirements/v4.5/package_4_5_5_active_learning_cutover.md)). CI's
  judged job and the `release_gate` dispatch input are removed (the judged CLI went with the old apps) and return with
  the ported live runner in 4.5.5; `eval:deterministic` runs `vitest run packages/evals/test`.
  `scripts/test-cloud-dev.mjs` reports its judged, scale and code-execution steps as `UNAVAILABLE` until then.
- **I8 — generated files stay out of checks and the tree** (`CC-09`): the architecture walker skips the generated,
  gitignored `apps/web/next-env.d.ts` (it only imports `.next` types); `next.config.ts` sets `agentRules: false` and
  `experimental.agentUpgrade: false` so `next dev` does not write an `apps/web/AGENTS.md` beside the repository's
  agent instructions.

No decision changes behaviour against v4.0 or a binding rule; no new `DEV-xx` or `Dn` is needed.

## Phase 1 Design Artifacts

- [data-model.md](data-model.md) — entities, generated-type mapping, state transitions, transactions.
- [contracts/http-api.md](contracts/http-api.md) — endpoints, envelope, error codes, headers, guards.
- [contracts/web-ui.md](contracts/web-ui.md) — routes, test IDs, layout contract, auth port, CSP.
- [contracts/type-proofs.md](contracts/type-proofs.md) — P0–P12 checks and the generated-type check.
- [quickstart.md](quickstart.md) — local validation run.

## Project Structure

### Documentation (this feature)

```text
specs/016-platform-foundation/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-api.md
│   ├── web-ui.md
│   └── type-proofs.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── contracts/src/       # + errors.ts (AppErrorCodeSchema, ErrorEnvelopeSchema), auth.ts, notebooks.ts, health.ts,
│                        #   endpoints.ts, assert-never.ts; − private-benchmark schemas (package-v3-2/v3-4)
├── db/src/              # + kysely.ts, generated/db.ts, workspace/{user-repository,notebook-repository,notebook-mappers}.ts;
│                        #   notebooks.ts keeps legacy pg helpers (requireOwnedNotebook, isUuid) for other repositories
├── cloud/src/           # − private-benchmark*.ts and the ./private-benchmark export
└── evals/               # − old-API evals (cli, runner, deterministic-models, source-guide-gate + 6 tests), − code-execution collector

apps/
├── api/                 # NEW NestJS service: src/{main,bootstrap,app.module}.ts, config/, database/, lifecycle/, common/,
│                        #   auth/, health/, notebooks/, testing/; test/; Dockerfile; tsconfig(.build).json
├── web/                 # NEW Next.js app: src/{proxy.ts, app/, lib/{api,auth,format}/, features/{sign-in,home,workspace}/,
│                        #   components/}; test/ (unit *.test.tsx, e2e/*.spec.ts); Dockerfile; next.config.ts
├── worker/              # unchanged code; tests repointed where they call the moved notebook repository
└── render/              # unchanged

scripts/                 # + db-types.mjs, type-proofs.mjs, type-proofs/*.mjs; ~ dev.mjs, start.mjs, architecture/utils.mjs,
                         #   architecture-policy.json (−9 records); − build-web.mjs, private-benchmark.mjs, eval-v3-context.mjs,
                         #   eval-v3-mindmap-viewer.mjs
.github/workflows/ci.yml # type-proofs on all CI events, required by the judged release job
Dockerfile               # worker-only image
```

**Structure & File Ownership Decision**: This package owns `apps/api/**`, `apps/web/**`,
`packages/db/src/{kysely.ts,generated/,workspace/}`, the new contract modules, the type-proof and db-type scripts and
the removals listed above. Shared files touched and serialized for later v4.5 packages: `packages/contracts/src/index.ts`
and `errors.ts`, `packages/db/src/index.ts` and `notebooks.ts`, `vitest.config.ts`, `playwright.config.ts`,
`eslint.config.mjs`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml`, root `package.json`/`tsconfig.json`. No
migration is added. 4.5.2 starts from this branch's merge into `release/v4.5`.

## Complexity Tracking

| Gate / Decision | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `D26` / `CC-08`: decorators enabled only in `apps/api` (`experimentalDecorators`, `emitDecoratorMetadata`, `erasableSyntaxOnly: false`) | NestJS dependency injection and route metadata need them; `D26` makes `apps/api` the only `tsc`-compiled workspace | Plain type stripping cannot run legacy decorators; repository-wide decorators would break the type-stripped workspaces |
| Two notebook-access styles in `packages/db` during 4.5.1–4.5.4 (Kysely workspace repository + legacy `pg` helper `requireOwnedNotebook` used by eight other repositories) | `FR-PL-03` applies to repositories this package writes; the other repositories belong to 4.5.2–4.5.5 | Rewriting all `pg` repositories now pulls 4.5.2+ scope into 4.5.1 (`CC-06`) |
