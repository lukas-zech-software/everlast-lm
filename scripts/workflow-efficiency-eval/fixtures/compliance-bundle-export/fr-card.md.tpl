# Package 4.5.9 — Scoped Notebook Compliance Bundle Export and Cloud Archive

- **Release:** v4.5
- **Goal:** Allow the notebook Owner to export a deterministic, content-free JSON compliance bundle for an explicit `Ready` source selection across `packages/contracts`, `packages/db`, `apps/api`, and `apps/web`, backed by opt-in EU Google Cloud Storage archive infrastructure in OpenTofu (`infra/`).
- **FRs:** `FR-WM-09`
- **Gate criteria (SRS §5.4):** Not part of Gate v4.5. All unit, contract, web, architecture (`CC-01`..`CC-09`), and offline OpenTofu (`tofu fmt`, `tofu validate`, `tofu test`) checks on this card must pass before merge.
- **Out of scope:** Exporting raw chunk text or document binaries, background Cloud Tasks export jobs, BigQuery export tables, or live `tofu apply` runs during local verification.

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including the [integration branch](../README.md#integration-branch-v45).

---

### FR-WM-09 — Scoped Notebook Compliance Bundle Export and Cloud Archive

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.9 |
| Priority (within package) | P2 |
| Actors | Owner |
| Depends on | FR-WM-04, FR-SI-03, FR-PL-01, FR-PL-02, FR-PL-03, C-02, NFR-EVAL-04, NFR-SEC-01 |
| Evidence status | Not applicable: synthetic multi-app + IaC benchmark requirement |

**Requirement (EARS)**
- *Optional:* Where compliance bundle export is enabled (`COMPLIANCE_EXPORT_ENABLED=true`), the backend (`apps/api`) shall expose `POST /api/notebooks/:notebookId/compliance-bundle` (`ENDPOINTS.exportComplianceBundle`) for the authenticated notebook Owner (`FR-WM-04`).
- *Unwanted:* If `COMPLIANCE_EXPORT_ENABLED` is `false` (default when unset), then `POST /api/notebooks/:notebookId/compliance-bundle` shall fail with HTTP `403` and error code `ComplianceExportDisabled`.
- *Ubiquitous:* Every compliance bundle export request shall supply an explicit list of `Ready` source IDs (`active_source_ids`) validated through the `C-02` scope guard (`captureScopeSnapshot` / `verifyScopeSnapshot`) with zero server-side fallback to `"All Ready sources"` (`FR-SI-03`, `NFR-EVAL-04`).
- *Unwanted:* If `active_source_ids` is omitted or empty, then the API shall return HTTP `400` `EmptyScope` and the frontend export trigger (`data-testid="export-compliance-bundle"`) shall be disabled.
- *Unwanted:* If any ID in `active_source_ids` is not a valid UUID or does not belong to `:notebookId`, then the API shall return HTTP `403` `InvalidScope`; if any selected source is not `Ready`, then the API shall return HTTP `409` `SourceNotReady`.
- *Ubiquitous:* All SQL queries aggregating compliance source metadata (`source_id`, `revision`, `title`, `media_type`, `word_count`, `chunk_count`) shall reside exclusively in `packages/db` (`listScopedComplianceSources`, `CC-09` / `ARCH-06`), sorted ascending by `source_id`, and shall never read or emit raw chunk text or deselected source rows (`NFR-SEC-01`, `NFR-EVAL-04`).
- *Optional:* Where `enable_compliance_archive` is `true` in OpenTofu (`infra/`, default `false`), the stack shall provision a dedicated Google Cloud Storage bucket `${var.project_id}-everlast-${var.environment}-compliance-archive` in `upper(var.region)` (`europe-west4`, `D3`) with `uniform_bucket_level_access = true`, `public_access_prevention = "enforced"`, `soft_delete_policy` `retention_duration_seconds = 0` (`FR-WM-01`), an age-based `Delete` lifecycle rule using `compliance_archive_retention_days` (default `30`, integer `1..365`), least-privilege `roles/storage.objectCreator` IAM granted solely to `api_service_account_email`, and Cloud Run environment wiring to `everlast-api` only, while preserving `min_instance_count = 0` (`CC-08`).

**User story:** As the notebook Owner, I want to export a content-free compliance manifest for my currently selected `Ready` sources and optionally back the environment with an EU-resident, lifecycle-governed Google Cloud Storage archive bucket, so that governance audits verify exact source revisions and word/chunk totals without leaking deselected or raw source text.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: local verification runs offline in `<= 2 min` with `$0` cloud cost via `Vitest` and mocked-provider `tofu test`)*

| Input / Setting | Location | Constraint | Default |
| :- | :- | :- | :- |
| `active_source_ids` | `ExportComplianceBundleBodySchema` (`packages/contracts`) | Non-empty UUID list (`C-02`); empty array yields `400 EmptyScope` | Required |
| `COMPLIANCE_EXPORT_ENABLED` | `ApiConfig` (`apps/api/src/config/api-config.ts`) | `"true"` enables export; any other/unset value disables (`403 ComplianceExportDisabled`) | `false` |
| `GCS_COMPLIANCE_ARCHIVE_BUCKET` | `ApiConfig` (`apps/api/src/config/api-config.ts`) | Optional non-empty bucket identifier echoed in `bundle.archive_bucket` (`null` when unset) | `undefined` (`null` in DTO) |
| `COMPLIANCE_ARCHIVE_RETENTION_DAYS` | `ApiConfig` & OpenTofu `compliance_archive_retention_days` | Integer in `1..365` inclusive (invalid value stops `ApiConfig` startup and fails OpenTofu variable validation) | `30` |
| `enable_compliance_archive` | OpenTofu (`storage_secrets`, `compute`, `v1_foundation`, `environments/{dev,staging,prod}`) | Boolean; `false` creates zero extra GCP resources (`CC-08`) | `false` |

**Canonical Contract & Surface Specification**

1. **`packages/contracts` (`src/errors.ts`, `src/notebooks.ts`, `src/endpoints.ts`, `src/index.ts`)**:
   - Extend `AppErrorCodeSchema` with `"ComplianceExportDisabled"`.
   - Export `ExportComplianceBundleBodySchema`, `ComplianceBundleSourceItemSchema`, `ComplianceBundleSchema`, and `ComplianceBundleResponseSchema` (plus inferred TypeScript types):
     - `bundle.schema_version`: literal `"1.0"`
     - `bundle.notebook_id`: UUID
     - `bundle.notebook_title`: string
     - `bundle.generated_at`: ISO-8601 datetime
     - `bundle.archive_bucket`: `string | null`
     - `bundle.retention_days`: integer `1..365`
     - `bundle.scoped_sources`: array of `{ source_id, revision, title, media_type, word_count, chunk_count }` sorted by `source_id` ascending
     - `bundle.totals`: `{ source_count, total_words, total_chunks }` matching the sum over `scoped_sources`
   - Register `ENDPOINTS.exportComplianceBundle` (`POST /api/notebooks/:notebookId/compliance-bundle`, `public: false`, `successStatus: 200`).
2. **`packages/db` (`src/compliance-bundle.ts` re-exported from `src/index.ts`)**:
   - Export `listScopedComplianceSources(db, notebookId, snapshotSources)` querying `sources` (`COALESCE(word_count, 0)`) and `chunks` (`COUNT(*)` for matching `(notebook_id, source_id, revision)`) for the verified snapshot pairs only. No database schema migration is required.
3. **`apps/api` (`src/config/api-config.ts`, `src/notebooks/notebooks.controller.ts`, `src/notebooks/notebooks.service.ts`)**:
   - Extend `ApiConfig` with `complianceExportEnabled`, `complianceArchiveBucket`, and `complianceArchiveRetentionDays`.
   - Add `@Post(":notebookId/compliance-bundle")` (`@HttpCode(200)`, `@UseGuards(NotebookOwnershipGuard)`) on `NotebooksController` delegating to `NotebooksService.exportComplianceBundle`.
4. **`apps/web` (`src/features/sources/compliance-export-button.tsx`, optional integration in `src/features/sources/sources-panel.tsx`)**:
   - Export `ComplianceExportButton({ notebookId, activeSourceIds, onExported? })` using `useSignedInSession().api.call("exportComplianceBundle", ...)`.
   - Render `<button type="button" data-testid="export-compliance-bundle" disabled={activeSourceIds.length === 0 || pending}>Export compliance bundle</button>`.
   - After a successful export, render `<p data-testid="compliance-bundle-summary">` containing the exported `source_count` and `total_words` (e.g., `"Exported 2 sources (150 words)"`). On error, surface the error message via `useToast()` or `<p role="alert" data-testid="compliance-bundle-error">`.
   - When integrating it in `SourcesPanel`, use an optional `showComplianceExport?: boolean` prop. The workspace page always passes `showComplianceExport`. The web app reads no setting for this feature: when export is disabled, it shows the API's `403 ComplianceExportDisabled` as the export error.
5. **`infra/` (`modules/storage_secrets`, `modules/compute`, `stacks/v1_foundation`, `environments/{dev,staging,prod}`)**:
   - Add variables `enable_compliance_archive` (`bool`, default `false`) and `compliance_archive_retention_days` (`number`, default `30`, validation `var.compliance_archive_retention_days >= 1 && var.compliance_archive_retention_days <= 365 && floor(var.compliance_archive_retention_days) == var.compliance_archive_retention_days`).
   - In `modules/storage_secrets`, create `google_storage_bucket.compliance_archive` (`count = var.enable_compliance_archive ? 1 : 0`) and `google_storage_bucket_iam_member.api_compliance_archive_writer` (`count = var.enable_compliance_archive ? 1 : 0`, `role = "roles/storage.objectCreator"`, `member = "serviceAccount:${var.api_service_account_email}"`).
   - In `modules/compute`, wire `COMPLIANCE_EXPORT_ENABLED = tostring(var.enable_compliance_archive)` on `everlast-api` (plus `GCS_COMPLIANCE_ARCHIVE_BUCKET` and `COMPLIANCE_ARCHIVE_RETENTION_DAYS` when `var.enable_compliance_archive` is `true`). `everlast-web` gets no new variables.
   - Expose `output "compliance_archive"` on `stacks/v1_foundation` and `environments/{dev,staging,prod}` with exact keys:
     `{ enabled, bucket_name, bucket_location, retention_days, writer_role, writer_member, api_export_enabled }` (where `bucket_name`, `bucket_location`, `writer_role`, and `writer_member` are `null` when `enabled == false`).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Scoped compliance bundle includes only explicitly selected Ready sources
  Given compliance bundle export is enabled with retention 45 days and archive bucket "proj-everlast-dev-compliance-archive"
  And notebook N owned by Alice has Ready sources S1 (120 words, 2 chunks) and S2 (80 words, 1 chunk)
  When Alice posts to /api/notebooks/N/compliance-bundle with active_source_ids [S1]
  Then the response status is 200
  And bundle.scoped_sources contains only S1 with word_count 120 and chunk_count 2
  And S2 does not appear anywhere in the response (NFR-EVAL-04)

Scenario: Empty, foreign, non-Ready, or disabled requests are rejected deterministically
  Given notebook N owned by Alice has Ready source S1 and Failed source S_fail
  When Alice posts with active_source_ids [] while export is enabled
  Then the response is 400 EmptyScope
  When Alice posts with active_source_ids [S_fail] while export is enabled
  Then the response is 409 SourceNotReady
  When Bob posts to /api/notebooks/N/compliance-bundle with active_source_ids [S1]
  Then the response is 403 Forbidden
  When compliance bundle export is disabled
  Then Alice receives 403 ComplianceExportDisabled

Scenario: Frontend disables compliance export on empty scope and triggers typed API call when scoped
  Given ComplianceExportButton is rendered for notebook N with activeSourceIds []
  Then button "export-compliance-bundle" is disabled
  When activeSourceIds becomes [S1, S2] and the Owner clicks "export-compliance-bundle"
  Then ENDPOINTS.exportComplianceBundle is called with active_source_ids [S1, S2]
  And "compliance-bundle-summary" displays the returned source and word totals

Scenario: OpenTofu compliance archive defaults off and enforces EU least-privilege GCS configuration when enabled
  Given the dev OpenTofu environment is planned offline with mocked providers and default variables
  Then output.compliance_archive.enabled is false and output.compliance_archive.bucket_name is null
  When enable_compliance_archive is true and compliance_archive_retention_days is 90
  Then output.compliance_archive.bucket_name is "everlast-test-everlast-dev-compliance-archive"
  And output.compliance_archive.bucket_location is "EUROPE-WEST4"
  And output.compliance_archive.writer_role is "roles/storage.objectCreator"
  And output.compliance_archive.writer_member is "serviceAccount:runtime@everlast-test.iam.gserviceaccount.com"
```

**Measurable criteria**
- `Vitest` contract, API integration (`everlast-pg-test`), and web component tests pass.
- `tofu fmt -check -recursive`, `tofu validate` (`dev`, `staging`, `prod`), and offline mocked-provider `tofu test` pass without GCP credentials.
- `pnpm check:specs`, `pnpm check:kpi-sanity`, `pnpm check:architecture`, and `pnpm check:architecture-artifacts` pass with zero violations.

**Deviations from reference:** None.

**Open questions:** None.
