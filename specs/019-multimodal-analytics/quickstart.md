# Quickstart & Verification Guide: Multimodal Ingestion & Analytics (Package 4.5.4)

**Feature**: `specs/019-multimodal-analytics` | **Worktree**: `.worktrees/019-multimodal-analytics` | **Branch**: `019-multimodal-analytics`

## 1. Prerequisites & Database Setup

```bash
cd /Users/luke/Projects/claude/everlast/everlast-lm/.worktrees/019-multimodal-analytics
pnpm install
pnpm db:test:up
export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast
pnpm db:migrate
pnpm db:types:check
```

## 2. Static & Architecture Gates

```bash
pnpm check:specs
node scripts/check-kpi-sanity.mjs --include-specs
pnpm test:architecture
pnpm check:architecture
node scripts/check-architecture-artifacts.mjs --base-ref origin/release/v4.5
pnpm typecheck
pnpm lint
```

## 3. Unit, Contract, Web & PostgreSQL Integration Suites

```bash
pnpm test:contract
pnpm test:scripts
pnpm test:unit
pnpm test:web
TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast pnpm test:integration
```

## 4. Deterministic Evals (Including 100k Scale Eval) & Two-Server Playwright E2E

```bash
TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast pnpm eval:deterministic
pnpm --filter @everlast-lm/api build
TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast pnpm test:e2e
```

## 5. Type-Propagation Proofs (`P0`–`P11`, `<= 300 s`)

Commit all changes on `019-multimodal-analytics` first (proofs run against `HEAD` in a throwaway worktree), then run:

```bash
pnpm type-proofs
```
