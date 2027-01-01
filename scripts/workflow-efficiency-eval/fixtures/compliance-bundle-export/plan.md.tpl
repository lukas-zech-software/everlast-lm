# Implementation Plan: Scoped Notebook Compliance Bundle Export and Cloud Archive (4.5.9)

**Branch**: `023-compliance-bundle-export` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)
**Package Source**: [package_4_5_9_compliance_bundle_export.md](../../spec/requirements/v4.5/package_4_5_9_compliance_bundle_export.md)
**SRS IDs in Scope**: `FR-WM-09`, `FR-WM-04`, `FR-SI-03`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `C-02`, `NFR-EVAL-04`, `NFR-SEC-01`

## Summary

Deliver an end-to-end scoped compliance bundle export slice across `packages/contracts`, `packages/db`, `apps/api`, `apps/web`, and `infra/` OpenTofu modules. The backend validates explicit `Ready` source IDs via `parseScopedBody` and `C-02` `captureScopeSnapshot` / `verifyScopeSnapshot`, aggregates metadata via a SQL adapter in `packages/db`, and exposes `POST /api/notebooks/:notebookId/compliance-bundle` (`ENDPOINTS.exportComplianceBundle`). The Next.js frontend provides `ComplianceExportButton` using the shared typed `ApiClient`. OpenTofu adds an opt-in (`enable_compliance_archive = false` by default) hardened `europe-west4` GCS compliance archive bucket, least-privilege `roles/storage.objectCreator` IAM and Cloud Run environment wiring for `everlast-api`, and mocked-provider `.tftest.hcl` verification.

## Technical Context

**Language/Version**: TypeScript (strict, ESM) on Node.js 26, pnpm workspaces; OpenTofu HCL (`infra/`)
**Primary Dependencies**: NestJS (`apps/api`), Next.js App Router (`apps/web`), Zod (`@everlast-lm/contracts`), `pg` (`@everlast-lm/db`) — no new npm dependencies or GCP APIs added
**Storage**: Existing PostgreSQL `notebooks`, `sources`, and `chunks` tables (no migration needed); opt-in GCS bucket `${project_id}-everlast-${environment}-compliance-archive` in `EUROPE-WEST4`
**Authentication & Residency**: Identity Platform / local test auth (`NotebookOwnershipGuard`, Owner-only); EU residency `europe-west4` (`D3`)
**Testing**: Vitest (`packages/contracts`, `apps/api/test`, `apps/web/test`), offline OpenTofu `tofu fmt`, `tofu validate`, and `tofu test` (`mock_provider "google"`)
**Execution Model**: Deterministic synchronous query and JSON serialization (no LLM/ADK agent loop)
**Performance Goals** (`D24` / `DEV-07`): Local unit/integration/OpenTofu verification `<= 2 min` wall-clock with `$0` cloud cost
**Constraints**: Zero raw SQL outside `packages/db` (`ARCH-06`), zero raw `fetch` in `apps/web/src` outside `src/lib/api/` (`FR-020`), `min_instance_count = 0` preserved on Cloud Run (`CC-08`)
**Within-Release Prerequisites**: Packages `4.5.1`–`4.5.5` (merged on `main`)

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research | Post-Design | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | Traceability | PASS | PASS | Every requirement, schema, route, UI control, and OpenTofu resource traces to `FR-WM-09`, `FR-WM-04`, `FR-SI-03`, `C-02`, `NFR-EVAL-04`, and `NFR-SEC-01`. |
| `CC-02` | Test-First | PASS | PASS | `tasks.md` orders failing contract, API, web, and OpenTofu `.tftest.hcl` test tasks (`### Tests`) before `### Implementation` in each user story phase. |
| `CC-03` | Scope & Snapshot | PASS | PASS | Uses `parseScopedBody` (`400 EmptyScope`) + `captureScopeSnapshot` and `verifyScopeSnapshot` (`403 InvalidScope`, `409 SourceNotReady`) with zero fallback to all sources. |
| `CC-04` | Citations & Leakage | PASS | PASS | Deterministic metadata export omits all chunk text (`NFR-SEC-01`) and excludes deselected sources (`NFR-EVAL-04` leakage = `0`). |
| `CC-05` | Contracts & Pipelines | PASS | PASS | Canonical Zod schemas and `ENDPOINTS.exportComplianceBundle` live once in `packages/contracts`; deterministic pipeline without `LlmAgent`. |
| `CC-06` | Release & Order | PASS | PASS | Optional `v4.5` canary package building cleanly on merged `4.5.1`–`4.5.8` baseline without touching deferred `v5`/`v6` items. |
| `CC-07` | Security & Residency | PASS | PASS | `NotebookOwnershipGuard` enforces Owner isolation; GCS archive bucket enforces `EUROPE-WEST4`, `public_access_prevention = "enforced"`, `uniform_bucket_level_access = true`, `soft_delete_policy = 0`, and `roles/storage.objectCreator` for `api_service_account_email` only. |
| `CC-08` | Platform & Cost | PASS | PASS | `enable_compliance_archive` defaults to `false` (zero extra resources); Cloud Run keeps `min_instance_count = 0`; offline `tofu test` incurs `$0` cost (`D24`). |
| `CC-09` | Boundaries & Evidence | PASS | PASS | Full boundary inventory recorded below; SQL stays in `packages/db`, transport in `NotebooksController`, workflow in `NotebooksService`, typed client in `apps/web`. |

## Architecture Boundary Evidence (mandatory; CC-09)

| SRS / contract | Module path | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-WM-09`, `FR-PL-03`, `C-02` | `packages/contracts/src/errors.ts`, `packages/contracts/src/notebooks.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/src/index.ts` | Shared contract & endpoint manifest | `AppErrorCodeSchema` (`ComplianceExportDisabled`), `ExportComplianceBundleBodySchema`, `ComplianceBundleSourceItemSchema`, `ComplianceBundleSchema`, `ComplianceBundleResponseSchema`, `ENDPOINTS.exportComplianceBundle` | `@everlast-lm/db`, `@everlast-lm/api`, `@everlast-lm/web` | — | `packages/contracts/test/compliance-bundle.test.ts` |
| `FR-WM-09`, `C-02`, `NFR-EVAL-04` | `packages/db/src/compliance-bundle.ts`, `packages/db/src/index.ts` | Persistence adapter (SQL ownership `ARCH-06`) | `listScopedComplianceSources`, `ScopedComplianceSourceRow` | `@everlast-lm/api` (`NotebooksService`) | `apps/api/src/database/database.module.ts` | `apps/api/test/compliance-bundle.test.ts` |
| `FR-WM-09`, `FR-PL-01` | `apps/api/src/config/api-config.ts` | Runtime configuration parsing | `ApiConfig` (`complianceExportEnabled`, `complianceArchiveBucket`, `complianceArchiveRetentionDays`), `loadApiConfig` | `AppModule`, `NotebooksService` | `apps/api/src/app.module.ts` | `apps/api/test/config.test.ts`, `apps/api/test/compliance-bundle.test.ts` |
| `FR-WM-09`, `FR-WM-04`, `FR-SI-03` | `apps/api/src/notebooks/notebooks.controller.ts`, `apps/api/src/notebooks/notebooks.service.ts` | HTTP transport & application workflow | `NotebooksController.exportComplianceBundle`, `NotebooksService.exportComplianceBundle` | `@everlast-lm/contracts`, `@everlast-lm/db`, `NotebookOwnershipGuard`, `parseScopedBody` | `apps/api/src/notebooks/notebooks.module.ts` | `apps/api/test/compliance-bundle.test.ts` |
| `FR-WM-09`, `FR-PL-02`, `FR-PL-03` | `apps/web/src/features/sources/compliance-export-button.tsx`, `apps/web/src/features/sources/sources-panel.tsx` | Browser UI component | `ComplianceExportButton` | `@everlast-lm/contracts`, `useSignedInSession` (`src/lib/api/client.ts`), `useToast` | `apps/web/src/features/workspace/workspace-page.tsx` | `apps/web/test/compliance-export-button.test.tsx` |
| `FR-WM-09`, `NFR-SEC-01`, `CC-07`, `CC-08` | `infra/modules/storage_secrets/*.tf`, `infra/modules/compute/*.tf`, `infra/stacks/v1_foundation/*.tf`, `infra/environments/{dev,staging,prod}/*.tf` | Infrastructure as Code (OpenTofu) | `enable_compliance_archive`, `compliance_archive_retention_days`, `output.compliance_archive` | OpenTofu environment roots (`dev`, `staging`, `prod`) | `infra/environments/dev/main.tf` | `infra/environments/dev/tests/compliance_archive_wiring.tftest.hcl` |

- **Workflow ownership**: `NotebooksController` owns HTTP status/decorator wiring and `NotebookOwnershipGuard`; `NotebooksService.exportComplianceBundle` coordinates feature-flag gating (`403 ComplianceExportDisabled`), `parseScopedBody` (`400 EmptyScope`), transactional `captureScopeSnapshot` + `verifyScopeSnapshot`, and DTO assembly; `packages/db/src/compliance-bundle.ts` owns all SQL reads over `sources` and `chunks`.
- **Dependency review**: `packages/contracts` depends only on `zod`; `packages/db` depends on `@everlast-lm/contracts` and `pg`; `apps/api` consumes `@everlast-lm/contracts` and `@everlast-lm/db` public exports; `apps/web` consumes `@everlast-lm/contracts` and `src/lib/api/client.ts` (zero raw `fetch`, zero cross-app imports).
- **Legacy exceptions**: None.
- **Check availability**: `pnpm check:specs`, `pnpm check:kpi-sanity`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, `pnpm typecheck`, `pnpm lint`, `Vitest`, and `tofu test` are all automated and available locally.

## Project Structure

```text
packages/contracts/src/{errors,notebooks,endpoints,index}.ts
packages/contracts/test/compliance-bundle.test.ts
packages/db/src/{compliance-bundle,index}.ts
apps/api/src/config/api-config.ts
apps/api/src/notebooks/{notebooks.controller,notebooks.service}.ts
apps/api/test/compliance-bundle.test.ts
apps/web/src/features/sources/{compliance-export-button,sources-panel}.tsx
apps/web/test/compliance-export-button.test.tsx
infra/modules/storage_secrets/{variables,main,outputs}.tf
infra/modules/compute/{variables,main,outputs}.tf
infra/stacks/v1_foundation/{variables,main,outputs}.tf
infra/environments/{dev,staging,prod}/{variables,main,outputs}.tf
infra/environments/dev/tests/compliance_archive_wiring.tftest.hcl
```

## Complexity Tracking

No violations.
