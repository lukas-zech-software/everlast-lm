# Research: Platform Foundation & Walking Skeleton (Package 4.5.1)

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-10
**SRS IDs**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-UI-01`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01` (`D27`), `Gate v4.5`

All Technical Context unknowns are resolved below. Spikes ran in a scratch workspace outside the repository
(no cloud calls); their sources are not committed.

## R1. Feasibility checks of design §10 (`FR-049`)

| # | Check | Result | Evidence | Fallback taken |
| :- | :- | :- | :- | :- |
| 1 | TypeScript 7 (`tsgo` 7.0.2) emits the decorator metadata NestJS needs | **PASS** | A NestJS 12.6.3 module compiled with `tsc` 7.0.2 (`experimentalDecorators`, `emitDecoratorMetadata`, `rewriteRelativeImportExtensions`) emitted `design:paramtypes` for a class-typed constructor parameter; the compiled app started on Express and answered `GET`/`POST` routes with constructor injection working. | None: `apps/api` compiles with TypeScript 7. |
| 2 | Vitest handles NestJS parameter decorators | **PASS** | A `@nestjs/testing` test under Vitest 5.1.0 (default Vite 8/oxc transform) resolved a controller whose service was injected by class type and replaced it through `overrideProvider(...).useValue(...)`. | None: no explicit `@Inject()` tokens needed for classes (ports still use tokens by design). |
| 3 | `next build` works under TypeScript 7 | **PASS** | Next.js 16.5.1 (Turbopack) ran its own type-check with TypeScript 7.0.2 (it reported real errors, then passed after fixing them), built the App Router skeleton with a dynamic `/notebook/[id]` route and `proxy.ts`, and produced `output: "standalone"`. Two processes started from the same build with different `API_BASE_URL` values each served their own value; every page response carried a fresh `Content-Security-Policy` nonce that also appeared on the framework `<script>` tags. | None: `typescript.ignoreBuildErrors` is not used. `next build` adjusts `tsconfig.json` on first run, so `apps/web/tsconfig.json` is committed with Next's mandatory values already set. |
| 4 | Install scripts blocked by `allowBuilds` | **PASS with scoped review** | NestJS 12, Next.js 16.5.1, React 19.3, Kysely 0.29 and `kysely-codegen` 0.20 installed with no ignored build scripts. The Firebase Web SDK 13.x reported `ERR_PNPM_IGNORED_BUILDS` for `protobufjs` (already declined in `pnpm-workspace.yaml`) and `@firebase/util`. Its `postinstall` only bakes an optional `FIREBASE_WEBAPP_CONFIG` environment value into auto-init defaults; the app passes its Firebase config explicitly from `GET /auth/config`. | Scoped review: add `"@firebase/util": false` to `allowBuilds` (declined, not needed). No other entry changes. |
| 5 | Legacy-test porting approach | **PASS** | The seven legacy files in scope exist at tag `v4.0-legacy` (`apps/api/test/workspace.test.ts` 320 lines, `identity.test.ts` 208, `identity.integration.test.ts` 125, `http-send-error.test.ts` 42; `apps/web/test/workspace.spec.ts` 162, `layout.spec.ts` 116, `password-signin.test.ts` 41). They are read with `git show v4.0-legacy:<path>` and ported file by file (see the port table in [plan.md](plan.md#legacy-test-port-plan-cc-02-dev-08)). The legacy harness `startTestApi()` maps onto the new backend's test-app factory with the same `api.fetch(path, { as, json })` helper. | None. |

`kysely-codegen` was also checked against the full migrated chain `0001`–`0014` on the local pgvector container: it
introspected all 33 tables (pgvector columns become `string`, which no 4.5.1 repository reads) in under 0.1 s.

## R2. Backend framework wiring (`FR-PL-01`, `D26`)

- **Decision**: NestJS 12.6.x on `@nestjs/platform-express`; ESM (`"type": "module"`); `apps/api` has its own
  `tsconfig.json` with `experimentalDecorators`, `emitDecoratorMetadata` and `erasableSyntaxOnly: false`, and is
  the only workspace emitted with `tsc` (`dist/`). Validation uses the framework's built-in Standard Schema support
  (`@Body({ schema })`, `@Param(..., { schema })`, `@Query({ schema })`) with one global
  `StandardSchemaValidationPipe` whose failures the global exception filter maps to the envelope.
- **Rationale**: NestJS 12 ships Standard Schema validation, so the Zod contracts are used directly with no DTO
  classes; the spike proved it under TypeScript 7 and Vitest. Decorators stay inside `apps/api`; every other workspace
  keeps plain type stripping.
- **Alternatives considered**: class-validator DTOs (duplicates the Zod contracts); compiling with the pinned
  TypeScript 6 (not needed, R1 #1).

## R3. Validation status and the 4.5.1 error-code list (spec `FR-008`, `FR-016`; design §9)

- **Decision**: every validation failure (body, query, route parameter, malformed JSON, the title rules of
  `FR-WM-01`) answers **`422` with code `ValidationFailed`** and `details.issues: [{ path, message }]`.
  The single error-code enum stays `AppErrorCode` in `packages/contracts/src/errors.ts`, now also published as the
  Zod enum `AppErrorCodeSchema` that types the envelope. Codes the 4.5.1 backend emits:

  | Code | Status | When (SRS) |
  | :- | :- | :- |
  | `Unauthenticated` | 401 | Missing, forged, expired, revoked or foreign-issuer token on a protected route (`FR-PL-01`, `FR-WM-04`) |
  | `Forbidden` | 403 | Notebook or deletion exists but belongs to another user (`FR-WM-04`) |
  | `NotFound` | 404 | Unknown route, any method (`FR-PL-01`) |
  | `NotebookNotFound` | 404 | Notebook missing, deleted or malformed ID (`FR-WM-01`, `FR-WM-04`) |
  | `DeletionNotFound` | 404 | Deletion ID unknown or malformed (`FR-WM-01`) |
  | `ValidationFailed` | 422 | Any schema failure, incl. title rules and malformed JSON (`FR-PL-01`, `FR-WM-01`) |
  | `NotebookQuotaExceeded` | 409 | 101st notebook (`FR-WM-07`) |
  | `PayloadTooLarge` | 413 | JSON body above the parser limit (`FR-PL-01`) |
  | `ServiceUnavailable` | 503 | `GET /readyz` while starting or draining (`FR-PL-01`, `D16`) |
  | `InternalError` | 500 | Anything unexpected; sanitized (`FR-PL-01`, `NFR-SEC-01`) |

  `ServiceUnavailable` is the only new value; the other codes already exist. Values used only by later packages stay
  in the enum (they are the extension point named in `FR-016`). `InvalidTitle` is no longer emitted by the HTTP API.
- **Rationale**: `422` is what the legacy suite already asserts (API-03, API-07), so the ported tests keep their status
  codes; one code for all schema failures matches design §7.2 ("validation failures share one status and code");
  behaviour-bearing codes (`NotebookQuotaExceeded`, `NotebookNotFound`) stay distinct. A single enum avoids a second,
  drifting list.
- **Alternatives considered**: `400 Bad Request` (NestJS default; would change every ported validation assertion for
  no user value); a new API-only enum beside `AppErrorCode` (two lists that drift).

## R4. URL paths (design §9)

- **Decision**: keep the legacy paths. Public: `GET /healthz`, `GET /readyz`, `GET /auth/config`,
  `POST /auth/local/login` (registered only in local mode). Protected, under `/api`: `GET|POST /api/notebooks`,
  `GET|PATCH|DELETE /api/notebooks/{notebookId}`, `GET /api/notebooks/{notebookId}/quota`,
  `GET /api/notebook-deletions/{deletionId}`. Full contract: [contracts/http-api.md](contracts/http-api.md).
- **Rationale**: the ported tests then change in no path; the `/api` prefix also keeps a clean split between probes and
  the product API on the backend origin.
- **Alternatives considered**: dropping `/api` (allowed by `DEV-08`, but every ported test would change for no user value).

## R5. Sign-in methods and the auth-config shape (`FR-WM-04`, `NFR-SEC-02`, `D6`, `D22`)

- **Decision**: `GET /auth/config` returns `{ method: SignInMethod }`, a union discriminated by `kind`:
  `local` (dev/test only), `password` (Identity Platform email/password), `oidc` and `saml` (each with `provider_id`);
  the Identity Platform variants carry the public Firebase web config (`api_key`, `auth_domain`, optional
  `tenant_id`). The sign-in screen switches over `kind` with `assertNever`. The backend chooses the variant from
  `AUTH_MODE` and `IDENTITY_PLATFORM_PROVIDER_ID` exactly as v4.0 did (default `oidc.corporate`; `password` →
  `password`; a `saml.` prefix → `saml`; any other ID → `oidc`), and the frontend keeps the v4.0 redirect flow
  (`signInWithRedirect`) for OIDC/SAML. Environment names and defaults are the v4.0 ones; the only tightening is
  that `identity-platform` mode now requires `IDENTITY_PLATFORM_API_KEY` at startup (v4.0 started without it and
  then could not sign anyone in), a configuration check rather than a card behaviour.
- **Rationale**: one exhaustive union is a natural carrier for proof P4 (a new variant must fail at the view's
  `assertNever`), and it replaces the legacy `{ mode, identity_platform? }` pair whose consistency was not
  type-checked. Field-name change allowed by `DEV-08`.
- **Alternatives considered**: keeping `{ mode, identity_platform }` (no exhaustive switch to prove).

## R6. Token verification (`FR-PL-01`, `FR-WM-04`, `NFR-SEC-02`)

- **Decision**: port the legacy `identity.ts` verifier unchanged in behaviour into `apps/api/src/auth/`:
  RS256 only, `kid` required, Google secure-token keys cached by `max-age`, unknown `kid` → at most one shared refresh
  per 60 s, `exp`/`iat`/`auth_time` with 60 s skew, `aud` = project, `iss` =
  `https://securetoken.google.com/<project>`, `sub` 1–128 chars, optional tenant, optional revocation check
  (`accounts:lookup`, 30 s cache). Local mode keeps the per-process RSA issuer
  (`https://local.everlast.invalid`, audience `everlast-local`) verified through the same path, and refuses to start
  when `NODE_ENV=production` or `K_SERVICE` is set. Identity maps to `users (issuer, subject)`; email is stored but
  never used for identity.
- **Rationale**: behaviour parity (AUTH-01..14 port 1:1); only its framework wiring changes (an injectable
  `TokenVerifier` behind the global guard).
- **Alternatives considered**: Firebase Admin SDK (new dependency, would re-test everything AUTH-01..14 already covers).

## R7. Database access and generated types (`FR-PL-03`, design §7.4/§7.5)

- **Decision**: Kysely 0.29 with `PostgresDialect` over the existing `pg` pool; table types generated by
  `kysely-codegen` 0.20 from a freshly migrated database into `packages/db/src/generated/db.ts`, formatted with the
  repository's Prettier config so the committed file is stable. `scripts/db-types.mjs` creates a scratch database
  on `TEST_DATABASE_URL`'s server, applies the migration chain, generates, formats and either writes (`--write`) or
  compares (`--check`, prints a unified diff and exits non-zero). CI runs `--check` in the integration job, which
  already has PostgreSQL.
  The notebook, user, quota-read and deletion-status repositories move to Kysely (`packages/db/src/workspace/`);
  every other `pg` repository stays until the package that rebuilds it (4.5.2–4.5.5), with the shared helpers
  `requireOwnedNotebook`/`isUuid` unchanged. The migration chain is unchanged in 4.5.1 (design §7.5): no table this
  package owns needs a new column.
- **Rationale**: the default named by the card; the spike proved codegen on the full schema; keeping the migration
  chain lets the worker run unchanged (the delete flow still writes `cleanup_operations` + a `cleanup` job).
- **Alternatives considered**: hand-written row interfaces (the drift the card forbids); Drizzle/Prisma (not the
  card's default; Prisma adds a generator binary and its own migration system).

## R8. Type-safety proofs P0–P5 (`FR-PL-03`)

**Historical decision.** The [Compiler API contract](contracts/type-proofs.md) supersedes this worktree procedure. The [comparison](../../scripts/type-proofs-comparison.md) records the observed differences.

- **Decision**: `scripts/type-proofs.mjs` creates one throwaway `git worktree` at `HEAD` in the OS temp directory,
  runs `pnpm install --frozen-lockfile --offline` there (store is warm after the job's install), runs the real
  `pnpm typecheck` unmutated (P0 must pass, else the job stops), then for each committed patch
  `scripts/type-proofs/P<n>-*.patch`: `git apply`, `pnpm typecheck`, assert non-zero exit **and** at least one
  diagnostic in every expected file, `git checkout -- . && git clean -fd`; finally removes the worktree and prints a
  table (proof, expected files, files that failed, verdict, seconds). It fails when total wall clock exceeds 300 s.
  Carriers ([contracts/type-proofs.md](contracts/type-proofs.md)):

  | Proof | Mutation | Expected failing file(s) |
  | :- | :- | :- |
  | P1 | rename `notebooks.title` → `name` in generated types | `packages/db/src/workspace/notebook-mappers.ts` |
  | P2 | rename `NotebookDto.title` → `name` in contracts | `apps/web/src/features/home/notebook-card.tsx` |
  | P3 | `notebooks_used: number` → `string` in the list contract | `apps/web/src/features/home/notebook-counter.tsx` (typed `formatCount`) |
  | P4 | add `{ kind: "passkey" }` to `SignInMethod` | `apps/web/src/features/sign-in/sign-in-screen.tsx` (`assertNever`) |
  | P5 | `NotebookDto.updated_at: string` → `number` | `packages/db/src/workspace/notebook-mappers.ts` **and** `apps/web/src/features/home/notebook-card.tsx` (typed `formatDateTime`) |

  A new CI job `type-proofs` runs it on every pull request (`timeout-minutes: 10` guards the runner; the script itself
  enforces the 5-minute budget).
- **Rationale**: matches the card (real type-check, throwaway worktree, no overlay `tsconfig`); one worktree reused
  with a reset between patches keeps the job well inside budget (TypeScript 7 type-checks the repo in seconds).
- **Alternatives considered**: a fresh worktree per patch (6 installs, slower, no extra isolation); overlay
  `tsconfig`s (forbidden by the card).

## R9. Frontend stack details (`FR-PL-02`, `FR-UI-01`; design §9)

- **Decision**: Next.js 16.5 App Router, React 19.3. Pages are client components (`"use client"`) under a thin
  server layout that reads `API_BASE_URL` from the environment per request and the CSP nonce from `proxy.ts`.
  No data-fetching or state library: a typed API client (`src/lib/api/`) plus small hooks; CSS Modules and one
  `globals.css` (no inline `style` attributes, so the strict CSP needs no `'unsafe-inline'`). Firebase Auth via the
  npm SDK behind an `AuthClient` port with a local adapter (dev/test) and a Firebase adapter. A pending
  "open Add sources" flag set in memory by the create action makes the dialog frame open only after creation
  (`FR-033`), never on direct loads. Layout preference in `localStorage`. Unit tests: Vitest + Testing Library +
  jsdom in a `web` Vitest project; journeys: Playwright against separately started built backend and frontend.
  `next.config.ts` sets `output: "standalone"`, `transpilePackages: ["@everlast-lm/contracts"]` and
  `outputFileTracingRoot` at the repository root.
- **Rationale**: smallest dependency set that meets the card; CSS Modules avoid CSP exceptions; the auth port keeps
  Firebase out of unit tests (no cloud calls).
- **Alternatives considered**: static export (rejected by `D26`); TanStack Query/Zustand (not needed for CRUD of one
  resource); Tailwind (extra build step, inline-style pressure).

## R10. Architecture checker and lint adjustments (`CC-09`, `D25`)

- **Decision**: add `.next` to the checker's skipped build-output directories (beside `dist`, `build`, `.tsbuild`);
  extend the TypeScript ESLint block to `*.tsx`; add a `no-restricted-globals` rule for `fetch` in
  `apps/web/src/**` except `apps/web/src/lib/api/**` (`FR-020`); ignore the generated `packages/db/src/generated/`
  in ESLint (Prettier formats it at generation time). No rule is weakened, no record is added or widened; the nine
  `D21` records are deleted.
- **Rationale**: `.next` is generated output like `dist`; scanning it would report framework internals, not source.
- **Alternatives considered**: `distDir: "build"` (works, but fights Next.js tooling conventions).

## R11. Removals (`FR-051`..`FR-053`, `D26`, `D27`, `DEV-08`, `DEV-09`)

- **Decision**: remove `apps/api` and `apps/web` (v4.0 code) and recreate both packages; remove the evals that import
  the old API (`packages/evals` `cli.ts`, `runner.ts`, `deterministic-models.ts`, `source-guide-gate.ts` and the six
  eval tests that load them, plus their exports), the judged CI job and `eval:judged` script (return with 4.5.2/4.5.5),
  the old Playwright journeys, `scripts/build-web.mjs`, the old-API parts of `scripts/start.mjs`/`scripts/dev.mjs`,
  `scripts/eval-v3-context.mjs`, `scripts/eval-v3-mindmap-viewer.mjs`, `scripts/eval-v3-scale.mjs` and
  `scripts/eval-v3-code-execution.mjs` (all four import the old apps; the last two also hold the private-benchmark parts
  named by `FR-053`; the local 100k-token scale eval returns in 4.5.4 per `D27`); the private-benchmark tooling of `FR-053`; and the `apps/api/src/...` entries of the Vitest unit list.
  `pnpm eval:deterministic` runs the remaining deterministic eval suites of `packages/evals` with Vitest; the chat
  evals that needed the old API are reported `UNAVAILABLE` until 4.5.2. `scripts/test-cloud-dev.mjs` stays (ported in
  4.5.5) with its reference to the removed identity integration test repointed to the ported file. The root
  `Dockerfile` becomes the worker-only image; new `apps/api/Dockerfile` and `apps/web/Dockerfile` build the two new
  services. `infra/` is untouched (deploy is 4.5.5).
- **Rationale**: the card's package duties; nothing of the old apps may survive as a library (`D26`).
- **Alternatives considered**: keeping the old API as a library for the evals (violates `D26`/`FR-012`).
