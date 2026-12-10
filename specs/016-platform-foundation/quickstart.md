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
   `AUTH_MODE=local DATABASE_URL=$TEST_DATABASE_URL CORS_ORIGIN=http://127.0.0.1:4318 PORT=4317 node apps/api/dist/main.js`
   → `GET http://127.0.0.1:4317/readyz` answers `200`; `GET /` answers `404` JSON (no HTML).
2. `pnpm --filter @everlast-lm/web build` then start the frontend from its standalone output with
   `API_BASE_URL=http://127.0.0.1:4317 PORT=4318` → every page response has a nonce CSP header.
3. `pnpm test:e2e` (starts both itself) → WM-E01..E04, WM-E06 (create → workspace `<= 1.0 s` P95 over 10 samples) and
   UI-E01..E03 shell journeys pass.
4. Restart only the frontend with a different `API_BASE_URL`: the page uses the new backend without a rebuild.

## Images (optional, local Docker only)

`docker build -f apps/api/Dockerfile .` and `docker build -f apps/web/Dockerfile .` succeed; the API image contains
no `.next` or frontend build output. Nothing is pushed or deployed (deploy is 4.5.5).
