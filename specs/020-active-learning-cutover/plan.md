# Implementation Plan: Active Learning, Visuals & Cut-over (4.5.5)

**Branch**: `020-active-learning-cutover` | **Date**: 2026-12-13 | **Spec**: [spec.md](spec.md)
**Package Source**: `spec/requirements/v4.5/package_4_5_5_active_learning_cutover.md`
**SRS IDs in Scope**: `FR-ST-12..17`, `FR-PL-01..03`, `NFR-SEC-01/02`, `NFR-EVAL-01..04`, `NFR-PERF-01`, `C-01..C-03` | **Release Gate**: `Gate v4.5`

## Summary

Expose the five existing Studio generators (`@everlast-lm/studio`) through the NestJS API and the Next.js app, add grading, explain, learning-progress and export workflows (`FR-ST-12..17`), squash the migrations, define the split `dev` deployment (`FR-PL-01/02`, `D26`), drop retired benchmark settings (`D27`) and restore the judged CI job and live runner (`Gate v4.5`). No new dependency, table or contract change to `C-01..C-03`.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node.js 26, pnpm workspaces
**Primary Dependencies**: NestJS, Next.js (App Router), Zod (`@everlast-lm/contracts`), Kysely/pg — all present; none added
**Storage**: Cloud SQL PostgreSQL + Cloud Storage (`europe-west4`); existing `studio_artifacts`, `jobs`, `learning_progress`
**Authentication & Residency**: Identity Platform (`D6`); EU only (`D3`, `D23`)
**Testing**: Vitest (unit, web, integration, deterministic evals), Playwright, `node --test`, `tofu test`
**Execution Model**: deterministic pipelines for all generators; "Explain" is one grounded chat turn through the existing chat service
**Performance Goals** (card targets, `D24`): flashcards <= 15.0 s, overview <= 30.0 s, deck <= 25.0 s, infographic <= 20.0 s, choice grading <= 50 ms, semantic grading <= 1.5 s
**Constraints**: limits in [spec.md](spec.md#edge-cases-mandatory); Owner-only; `D16` single API instance
**Within-Release Prerequisites**: packages 4.5.1–4.5.4 (merged)

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research | Post-Design | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | Traceability | PASS | PASS | spec, contracts and tasks cite SRS IDs; duties flow from the package card |
| `CC-02` | Test-First | PASS | PASS | every story in tasks.md starts with ported `v4.0-legacy` tests |
| `CC-03` | Scope & Snapshot | PASS | PASS | `captureScopeSnapshot` on create/retry/explain; snapshot re-verified before grade, progress write, explain, export |
| `CC-04` | Citations & Leakage | PASS | PASS | existing payload validators in the runner; explain goes through the verified chat turn |
| `CC-05` | Contracts & Pipelines | PASS | PASS | schemas stay in `packages/contracts`; existing `C-03` registry |
| `CC-06` | Release & Order | PASS | PASS | last v4.5 package; `v4.0-legacy` behaviour only |
| `CC-07` | Security & Residency | PASS | PASS | `NotebookOwnershipGuard`; artifact owner check; Vertex EU via ADC; delegated token IAM split |
| `CC-08` | Platform & Cost | PASS | PASS | web service `min_instances = 0`; no new fixed-cost resource; `pnpm check:kpi-sanity` |
| `CC-09` | Boundaries & Evidence | PASS | PASS | table below; no new policy exception |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-ST-12..17`, `C-03` | `packages/contracts/src/studio.ts`, `endpoints.ts` | contract | request/response schemas, endpoint registry | API, web | — | `packages/contracts/test/` |
| `FR-ST-12..17`, `C-03` | `apps/api/src/studio/studio.controller.ts`, `learning.controller.ts` | transport | HTTP routes | services | `studio.module.ts` | `apps/api/test/studio-*.test.ts` |
| `FR-ST-13..15` | `apps/api/src/studio/learning.service.ts`, `quiz-grader.ts`, `explain.ts` | workflow | `LearningService` | `@everlast-lm/db`, contracts, `ChatService` | `studio.module.ts` | `studio-active-learning.test.ts`, `studio-quiz-grader.test.ts` |
| `FR-ST-16/17` | `apps/api/src/studio/visual-export.service.ts`, `slide-export.ts`, `infographic-export.ts`, `ooxml-zip.ts` | workflow / serialisation | `VisualExportService` | db, contracts | `studio.module.ts` | `studio-visuals.test.ts`, export tests |
| `C-03`, `NFR-SEC-01` | `apps/api/src/cloud/tokens.ts`, `cloud.module.ts` | adapter wiring | `LEARNING_STUDIO_MODELS`, `QUIZ_GRADER` | `@everlast-lm/studio`, `@everlast-lm/cloud` | `CloudModule` | `cloud-module.test.ts` |
| `FR-SI-01`, `FR-PL-01` | `apps/api/src/cloud/job-notifier.ts` | adapter | `createJobNotifierFromEnv` behind `JOB_NOTIFIER` | `google-auth-library` | `CloudModule` | `job-notifier.test.ts` |
| `FR-ST-15` | `packages/db/src/learning-progress.ts` (unchanged) | adapter | `LearningProgressRepository` | API | `studio.module.ts` | `packages/db/test/studio-active-learning.integration.test.ts` |
| `FR-ST-12..17`, `FR-PL-02` | `apps/web/src/features/studio/*` | view | React components | contracts, typed API client | `studio-panel.tsx` | `apps/web/test/`, Playwright |
| `DEV-08` | `packages/db/migrations/0001_baseline.sql` | schema | `runMigrations` | API, worker, CLI | `migrate.ts` | integration suite, `db:types:check` |

- **Workflow ownership**: create/retry/cancel stay in `StudioService`; grade, progress and explain in `LearningService`; export in `VisualExportService`; `learning_progress` transactions in the db adapter; jobs keep the outbox + inline runner (`D16`).
- **Simple CRUD rationale**: progress read/reset call the repository after the ownership and snapshot check; no extra workflow.
- **Dependency review**: API -> contracts, db, studio, cloud (existing edges); web -> contracts only. No app-to-app imports.
- **Legacy exceptions**: none.
- **Check availability**: `pnpm check:architecture`, `test:architecture`, `check:architecture-artifacts` are automated.

## Project Structure

```text
packages/contracts/src/{studio,endpoints,index}.ts        # request union + 6 endpoints
packages/db/migrations/0001_baseline.sql                  # replaces 0001..0017
apps/api/src/{cloud,studio}/                              # models, controllers, services, exports
apps/web/src/features/studio/                             # tiles, setup dialog, five viewers
infra/{modules,stacks,environments}/                      # api image, web service, Drive secret, D27 cleanup
.github/workflows/ci.yml  scripts/test-cloud-dev.mjs      # judged job, live runner
docs/deploy-v4.5-cutover.md                               # runbook
```

Design artifacts: [research.md](research.md), [data-model.md](data-model.md), [contracts/http-api.md](contracts/http-api.md), [contracts/web-ui.md](contracts/web-ui.md), [quickstart.md](quickstart.md).

## Complexity Tracking

No violations.
