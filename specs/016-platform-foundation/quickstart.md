# Quickstart: Validate Package 4.5.1 Locally

**SRS IDs**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-UI-01` | **Plan**: [plan.md](plan.md)

No cloud access is needed; everything runs against the local PostgreSQL container.

## Prerequisites

- Node.js and pnpm versions from the root `package.json`; Docker for PostgreSQL + pgvector.
- `pnpm install --frozen-lockfile`
- `pnpm db:test:up` and export the printed `TEST_DATABASE_URL`.
- Playwright Chromium for journeys: `pnpm exec playwright install chromium`.

## Static and unit checks

| Command | Expected |
| :- | :- |
| `pnpm lint` | spec integrity, architecture fixtures and checks, Prettier, ESLint, `tsc -b --noEmit` all pass |
| `pnpm typecheck` | passes (P0) |
| `pnpm test:unit` | backend unit tests (`@nestjs/testing`), contract tests, ported AUTH-01..14 and HTTP-LOG-01/02 pass |
| `pnpm test:web` | frontend tests (sign-in, home, workspace shell, layout state, API client, proxy CSP) pass |
| `pnpm test:architecture && pnpm check:architecture && pnpm check:architecture-artifacts` | pass; no `D21` records remain |
| `pnpm check:kpi-sanity` | 0 failures, 0 private-benchmark warnings |
| `node scripts/check-spec-integrity.mjs` | pass |

## Database-backed checks

| Command | Expected |
| :- | :- |
| `pnpm test:integration` | ported API-01..10, 13, 16, 17 against real PostgreSQL; DB-01..25 and cascade tests pass |
| `pnpm db:types:check` | committed `packages/db/src/generated/db.ts` equals a fresh generation |
| `pnpm type-proofs` | P0 pass; P1–P5 fail in the expected files; total `<= 300 s` |

## Separate services and journeys

1. `pnpm --filter @everlast-lm/api build` then start the backend:
   `AUTH_MODE=local DATABASE_URL=$TEST_DATABASE_URL CORS_ORIGIN=http://127.0.0.1:4317 PORT=4318 node apps/api/dist/main.js`
   → `GET http://127.0.0.1:4318/readyz` answers `200`; `GET /` answers `404` JSON (no HTML).
2. `pnpm --filter @everlast-lm/web build` then `API_BASE_URL=http://127.0.0.1:4318 node scripts/serve-web.mjs` (copies
   `.next/static` into the standalone tree and serves on :4317) → every page response has a nonce CSP header.
3. `pnpm test:e2e` (builds and starts both itself; `E2E_SKIP_BUILD=1` reuses existing builds; the backend gets a fresh
   database that is dropped on shutdown) → WM-E01..E04, WM-E06 (create → workspace `<= 1.0 s` P95 over 10 samples),
   WM-NAV and UI-E01..E03 shell journeys pass.
4. `node --test scripts/test/web-standalone.test.mjs`: two frontend processes from one build with different
   `API_BASE_URL` values each use their own backend URL (no rebuild).
5. `pnpm dev -- --offline` starts the backend (:8080, watch build), the frontend (:3000, `next dev`) and the worker (:8081).

## Images (optional, local Docker only)

`docker build -f apps/api/Dockerfile .`, `docker build -f apps/web/Dockerfile .` and `docker build .` (worker) succeed;
the API image contains no `.next` or frontend build output. Nothing is pushed or deployed (deploy is 4.5.5).

**Recorded 2026-12-10 (T095, Docker Desktop 29.10.1, local only, nothing pushed):**

| Image | Result |
| :- | :- |
| `everlast-api:4.5.1-local` (`apps/api/Dockerfile`) | build PASS; `/app/apps` holds only `api`; no `.next` anywhere in the image; with a fresh local database `GET /` → `404 {"error":{"code":"NotFound",…},"request_id":…}`, `GET /readyz` → `200 {"status":"ready"}` |
| `everlast-web:4.5.1-local` (`apps/web/Dockerfile`) | build PASS; `/app/apps` holds only `web`, no `packages/`; `GET /healthz` → `200`; `GET /` → `200` with a nonce CSP whose `connect-src` is the runtime `API_BASE_URL`, which the page carries |
| `everlast-worker:4.5.1-local` (root `Dockerfile`) | build PASS; `/app/apps` holds only `worker`; the worker module loads; `SERVICE_ROLE=api` exits `64` pointing to the separate images |

## Verification record (T097, re-run after convergence T102–T106, 2026-12-10, local)

Run on branch `016-platform-foundation` against the local PostgreSQL container; no cloud calls (`SC-009`, `Gate v4.5`).

| Check | Result |
| :- | :- |
| `pnpm lint` | PASS (spec integrity, architecture fixtures and checks, Prettier, ESLint, `tsc -b --noEmit`) |
| `pnpm typecheck --force` | PASS |
| `pnpm test:unit` | PASS, 34 files / 151 tests |
| `pnpm test:web` | PASS, 13 files / 57 tests |
| `pnpm test:scripts` | PASS, 26 tests (incl. the standalone runtime-config test with a built frontend) |
| `pnpm test:integration` | PASS, 97 files / 760 tests (2 files skipped: live cloud suites without credentials) |
| `pnpm eval:deterministic` | PASS, 16 files / 75 tests; chat suites (`NFR-EVAL-02`, chat leakage of `NFR-EVAL-04`) UNAVAILABLE until 4.5.2 |
| `pnpm db:types:check` | PASS |
| `pnpm type-proofs` | PASS, P0–P5 in 86.9 s (`<= 300 s`) |
| `pnpm test:e2e` | PASS, 15/15 on two servers; WM-E06 P95 161 ms over 10 samples (`<= 1.0 s`) |
| `pnpm test:architecture` | PASS, 72 tests |
| `pnpm check:architecture` | PASS, 0 findings, 0 legacy exceptions (also with `--base-ref release/v4.5`) |
| `pnpm check:architecture-artifacts` | PASS, 0 findings (also with `--base-ref release/v4.5`) |
| `pnpm check:kpi-sanity` | PASS, 0 failures, 0 warnings (805 files) |
| `node scripts/check-spec-integrity.mjs` | PASS |
| Unchanged `C-02` suites (T101) | PASS, 4 files / 22 tests |
| Live cloud runner (`scripts/test-cloud-dev.mjs`) | UNAVAILABLE by scope: no cloud calls in 4.5.1; steps 1, 2 and 4 report UNAVAILABLE until 4.5.5 |
