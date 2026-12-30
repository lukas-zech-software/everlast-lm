# Implementation Plan: eslint-plugin-unicorn 81.0.2 default-parameter conformance

**Branch**: `dependabot/npm_and_yarn/eslint-plugin-unicorn-81.0.2` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)
**Package Source**: none (Dependabot PR #289 maintenance update)
**SRS IDs in Scope**: `C-01`, `C-02`, `C-03` | **Release Gate**: none (`Gate v4.6` behavior unchanged)
**Input**: [spec.md](spec.md)

## Summary

Upgrade `eslint-plugin-unicorn` from `^80.0.0` to `^81.0.2` (keeping `origin/main`'s `typescript` `^7.1.2` and current lockfile resolutions) and satisfy the six `unicorn/prefer-default-parameters` findings using default parameter values while keeping module boundaries, exports, and runtime semantics unchanged.

## Technical Context

TypeScript/JavaScript monorepo on Node.js 26 with pnpm 12 and ESLint 10.17.0. Dev-dependency update only (`eslint-plugin-unicorn`); no runtime dependency, schema, or infrastructure changes.

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Status | Evidence |
| :-- | :-- | :-- |
| `CC-01` | PASS | Spec, plan, and tasks cite `C-01`, `C-02`, `C-03`, and `CC-01`..`CC-09` |
| `CC-02` | PASS | Existing regression tests characterize unchanged behavior; no new runtime behavior added |
| `CC-03` | PASS | Deterministic evals run unchanged in CI |
| `CC-04` | PASS | Ingestion and publication logic unchanged |
| `CC-05` | PASS | Shared contracts and deterministic behavior unchanged |
| `CC-06` | PASS | Scoped to Dependabot PR #289 branch |
| `CC-07` | PASS | Security, isolation, and secret-scanning checks unchanged |
| `CC-08` | PASS | Dev-only lint plugin upgrade; zero runtime cost change |
| `CC-09` | PASS | See Architecture Boundary Evidence below |

## Architecture Boundary Evidence (mandatory; CC-09)

Owner of every row: project owner.

| SRS / contract | Module path | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `C-01` | `apps/web/src/lib/auth/session.tsx` | Browser auth session state | `SessionProvider` (unchanged) | unchanged | unchanged | CI `E2E Tests (Playwright)` and `Unit & Contract Tests` |
| `C-01` | `apps/worker/test/support.ts` | Test harness helper | `createWorkerHarness` (unchanged) | worker tests only (unchanged) | unchanged | CI `Integration Tests (PostgreSQL + pgvector)` |
| `C-02` | `packages/cloud/src/ocr.ts` | Cloud OCR adapter helper | `layoutParserPages` (unchanged) | unchanged | unchanged | `packages/cloud/test/ocr.test.ts` |
| `C-03` | `packages/telemetry/src/filter.ts` | Telemetry span filter adapter | `AllowlistSpanExporter` (unchanged) | unchanged | unchanged | `packages/telemetry/test/filter.test.ts` |
| `C-03` | `packages/telemetry/src/genai.ts` | Telemetry Gemini usage extractor | `geminiUsage` (unchanged) | unchanged | unchanged | `packages/telemetry/test/usage.test.ts` |
| `C-03` | `business-intelligence/scripts/bi-report.mjs` | BI reporting script | CLI script (unchanged) | unchanged | unchanged | `scripts/test/bi-report.test.mjs` |

- **Workflow ownership**: unchanged across all six files; only fallback syntax (`??` -> default parameter) changed.
- **Simple CRUD rationale**: none.
- **Dependency review**: no new workspace/package import edges; dev-only `eslint-plugin-unicorn` bumped from `^80.0.0` to `^81.0.2`.
- **Legacy exceptions**: none added or modified.
- **Check availability**: `pnpm lint` (including `check:specs`, `test:architecture`, `check:architecture`, `check:architecture-artifacts`, Prettier, ESLint, and `tsc -b --noEmit`) verified locally; full CI matrix runs on PR #289.

## Complexity Tracking

None.
