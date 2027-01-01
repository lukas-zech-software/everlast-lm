# Feature Specification: Scoped Notebook Compliance Bundle Export and Cloud Archive (4.5.9)

**Feature Branch**: `023-compliance-bundle-export`
**Created**: 2026-12-25
**Status**: Approved (Frozen Eval Baseline)
**Package Source**: [package_4_5_9_compliance_bundle_export.md](../../spec/requirements/v4.5/package_4_5_9_compliance_bundle_export.md)
**SRS IDs**: `FR-WM-09`, `FR-WM-04`, `FR-SI-03`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `C-02`, `NFR-EVAL-04`, `NFR-SEC-01`
**Architecture Governance**: `CC-01`..`CC-09`

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Scoped Backend Compliance Bundle Export (`FR-WM-09`, `FR-WM-04`, `FR-SI-03`, `C-02`, `NFR-EVAL-04`) (Priority: P1)

As a notebook Owner, I can request a deterministic, content-free JSON compliance bundle for an explicit list of `Ready` sources in my notebook so that audit metadata (`source_id`, `revision`, `title`, `media_type`, `word_count`, `chunk_count`, and totals) is exported with zero deselected-source or raw-content leakage.

**Independent Test**: Seed an owned notebook with two `Ready` sources and one `Failed` source in PostgreSQL, enable `complianceExportEnabled`, call `POST /api/notebooks/:notebookId/compliance-bundle` with one `Ready` source ID, and verify `200` with exact metadata for only that source while empty, non-`Ready`, cross-notebook, foreign-owner, and feature-disabled requests fail with their specified error codes.

**Acceptance Scenarios**:

1. **Given** `complianceExportEnabled = true` (`retentionDays = 45`, `archiveBucket = "proj-everlast-dev-compliance-archive"`) and notebook `N` owned by Alice with `Ready` sources `S1` (`120` words, `2` chunks) and `S2` (`80` words, `1` chunk), **When** Alice calls `POST /api/notebooks/N/compliance-bundle` with `{ "active_source_ids": [S1] }`, **Then** HTTP `200` returns `bundle.scoped_sources` containing only `S1` (`word_count: 120`, `chunk_count: 2`), `bundle.totals` `{ source_count: 1, total_words: 120, total_chunks: 2 }`, `bundle.archive_bucket: "proj-everlast-dev-compliance-archive"`, `bundle.retention_days: 45`, and zero occurrence of `S2` or chunk text (`NFR-EVAL-04`, `NFR-SEC-01`).
2. **Given** `complianceExportEnabled = false` (default), **When** Alice calls `POST /api/notebooks/N/compliance-bundle`, **Then** HTTP `403` with `error.code === "ComplianceExportDisabled"` is returned.
3. **Given** `complianceExportEnabled = true`, **When** `active_source_ids` is omitted or `[]`, **Then** HTTP `400` `EmptyScope` is returned (`C-02`, `FR-SI-03`).
4. **Given** `complianceExportEnabled = true`, **When** `active_source_ids` includes a foreign/unknown source UUID, **Then** HTTP `403` `InvalidScope` is returned; **When** it includes a non-`Ready` source, **Then** HTTP `409` `SourceNotReady` is returned; **When** another user calls the endpoint on Alice's notebook, **Then** HTTP `403` `Forbidden` is returned (`FR-WM-04`).

---

### User Story 2 — Frontend Compliance Export Control (`FR-WM-09`, `FR-PL-02`, `FR-PL-03`, `FR-SI-03`) (Priority: P2)

As a notebook Owner in the Next.js workspace UI, I see an export trigger that remains disabled when no `Ready` sources are selected and, when clicked with an active selection, invokes `ENDPOINTS.exportComplianceBundle` through the typed API client and displays the exported totals.

**Independent Test**: Render `ComplianceExportButton` under Vitest + Testing Library with a scripted `fakeApi`, verify disabled state for `activeSourceIds = []`, click with two active source IDs, verify exact typed endpoint invocation, and assert `data-testid="compliance-bundle-summary"` and error handling.

**Acceptance Scenarios**:

1. **Given** `ComplianceExportButton` is rendered with `activeSourceIds = []`, **Then** `[data-testid="export-compliance-bundle"]` is disabled.
2. **Given** `activeSourceIds = [S1, S2]`, **When** the Owner clicks `[data-testid="export-compliance-bundle"]`, **Then** `api.call("exportComplianceBundle", { params: { notebookId }, body: { active_source_ids: [S1, S2] } })` executes and `[data-testid="compliance-bundle-summary"]` renders the returned `source_count` and `total_words`.

---

### User Story 3 — Opt-In EU Google Cloud Storage Compliance Archive in OpenTofu (`FR-WM-09`, `NFR-SEC-01`, `CC-07`, `CC-08`) (Priority: P2)

As the platform operator, I can enable an EU-resident (`europe-west4`) Google Cloud Storage compliance archive bucket with retention lifecycle rules, public-access prevention, zero soft-delete retention, least-privilege API service-account IAM, and Cloud Run env wiring for `everlast-api` via OpenTofu, while keeping it off (`$0` idle cost, zero extra resources) by default.

**Independent Test**: Run `tofu fmt -check -recursive`, `tofu validate` across `dev`/`staging`/`prod`, and offline mocked-provider `tofu test` verifying default-off outputs, enabled EU bucket + `roles/storage.objectCreator` IAM + Cloud Run env propagation, and retention-day validation bounds (`1..365`).

**Acceptance Scenarios**:

1. **Given** default OpenTofu variables (`enable_compliance_archive = false`), **When** `dev` is planned with mocked providers, **Then** `output.compliance_archive.enabled == false`, `bucket_name == null`, `writer_member == null`, and `api_export_enabled == false`.
2. **Given** `enable_compliance_archive = true` and `compliance_archive_retention_days = 90`, **When** `dev` is planned with mocked providers, **Then** `bucket_name == "everlast-test-everlast-dev-compliance-archive"`, `bucket_location == "EUROPE-WEST4"`, `retention_days == 90`, `writer_role == "roles/storage.objectCreator"`, `writer_member == "serviceAccount:runtime@everlast-test.iam.gserviceaccount.com"`, and `api_export_enabled == true`.

### Edge Cases *(mandatory)*

- Duplicate source IDs in `active_source_ids` (e.g., `[S1, S1]`) are deduplicated by `captureScopeSnapshot` so `S1` appears once in `scoped_sources` and `totals`.
- Invalid `COMPLIANCE_ARCHIVE_RETENTION_DAYS` (`0`, `-5`, `366`, `"abc"`) throws a startup configuration error in `loadApiConfig` and fails OpenTofu input validation (`1..365` integer).
- Ready source with `0` chunks or `NULL` `word_count` reports `word_count: 0` and `chunk_count: 0` without failing.
- Permanent deletion guarantee (`FR-WM-01`): `google_storage_bucket.compliance_archive` sets `soft_delete_policy { retention_duration_seconds = 0 }`, `uniform_bucket_level_access = true`, and `public_access_prevention = "enforced"`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001 (`FR-WM-09`, `FR-PL-03`)**: `packages/contracts` MUST add `"ComplianceExportDisabled"` to `AppErrorCodeSchema`, define `ExportComplianceBundleBodySchema`, `ComplianceBundleSourceItemSchema`, `ComplianceBundleSchema`, and `ComplianceBundleResponseSchema`, and register `ENDPOINTS.exportComplianceBundle` (`POST /api/notebooks/:notebookId/compliance-bundle`, `public: false`, `successStatus: 200`).
- **FR-002 (`FR-WM-09`, `C-02`, `CC-09`)**: `packages/db` MUST export `listScopedComplianceSources(db, notebookId, snapshotSources)` reading only verified `(source_id, revision)` pairs from `sources` and `chunks`, sorted ascending by `source_id`, with zero SQL inside `apps/api`.
- **FR-003 (`FR-WM-09`, `FR-WM-04`, `FR-SI-03`, `NFR-EVAL-04`, `NFR-SEC-01`)**: `apps/api` MUST parse `COMPLIANCE_EXPORT_ENABLED` (default `false`), `GCS_COMPLIANCE_ARCHIVE_BUCKET` (optional), and `COMPLIANCE_ARCHIVE_RETENTION_DAYS` (integer `1..365`, default `30`), enforce `NotebookOwnershipGuard`, return `403 ComplianceExportDisabled` when disabled, validate scope via `parseScopedBody` + `captureScopeSnapshot` + `verifyScopeSnapshot`, and return only scoped metadata without chunk text.
- **FR-004 (`FR-WM-09`, `FR-PL-02`, `FR-PL-03`)**: `apps/web` MUST export `ComplianceExportButton` from `apps/web/src/features/sources/compliance-export-button.tsx` (and wire an optional `showComplianceExport?: boolean` render path in `SourcesPanel`) calling `api.call("exportComplianceBundle", ...)` with `data-testid="export-compliance-bundle"` (disabled on empty `activeSourceIds`), `data-testid="compliance-bundle-summary"`, and `data-testid="compliance-bundle-error"` / toast error feedback. The workspace page always passes `showComplianceExport`. The web app reads no setting for this feature: when export is disabled, it shows the API's `403 ComplianceExportDisabled` as the export error.
- **FR-005 (`FR-WM-09`, `NFR-SEC-01`, `CC-07`, `CC-08`)**: `infra/` MUST add `enable_compliance_archive` (`bool`, default `false`) and `compliance_archive_retention_days` (`number`, default `30`, validated integer `1..365`) across `storage_secrets`, `compute`, `v1_foundation`, and `environments/{dev,staging,prod}`, provisioning the hardened EU GCS bucket, `roles/storage.objectCreator` IAM for `api_service_account_email` only, Cloud Run env vars on `everlast-api` only, and `output "compliance_archive"`.

## Success Criteria *(mandatory)*

- **SC-001 (`FR-WM-09`, `NFR-EVAL-04`)**: 100% of deselected, non-`Ready`, or foreign-notebook sources and 100% of chunk text are excluded from `POST /api/notebooks/:notebookId/compliance-bundle` responses (`Leakage = 0`).
- **SC-002 (`FR-PL-03`, `CC-09`)**: End-to-end TypeScript compilation (`pnpm typecheck`), architecture checks (`pnpm check:architecture`, `pnpm check:architecture-artifacts`), spec integrity (`pnpm check:specs`), and KPI sanity (`pnpm check:kpi-sanity`) pass with `0` errors.
- **SC-003 (`CC-07`, `CC-08`, `D24`)**: Offline OpenTofu formatting, validation across `dev`/`staging`/`prod`, and mocked-provider `tofu test` suites pass locally in `<= 2 min` with `$0` cloud spend.
