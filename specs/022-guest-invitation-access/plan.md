# Implementation Plan: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Branch**: `guest_invitation_system_spec` (Feature Directory: `specs/022-guest-invitation-access`) | **Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)
**Package Source**: `spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md`
**SRS IDs in Scope**: `FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-04`, `FR-GA-05`, `FR-GA-06`; cross-cutting `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-GC-01`, `FR-SI-01`, `FR-UI-01`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01`, `NFR-OBS-02`, `NFR-OBS-04`, `C-01..C-03` (frozen, unchanged) | **Release Gate**: `v4.5` optional post-cut-over add-on (not part of `Gate v4.5`; preserves Gates v1.0–v4.5)
**Input**: Feature specification from `specs/022-guest-invitation-access/spec.md`

## Summary

Deliver time-limited, admin-provisioned guest demo access (`FR-GA-01`–`FR-GA-06`) on the existing v4.5 NestJS/Next.js/Cloud Run/PostgreSQL stack with zero new Cloud Run services, zero new datastores, and zero new GCP APIs (`D32`):

1. **Lazy DB Boot & Cost-Guarded On-Demand Wake-Up (`FR-GA-04`)**: `apps/api` gains a lazy `DatabaseLifecycle` mode (`GUEST_ACCESS_ENABLED=true`) so it boots and responds in ~1 s even while Cloud SQL is `NEVER`. `POST /guest/wake` validates one-time activation code hashes against private GCS pre-wake manifests (`guest-gate/invitations/<sha256>.json`) or signed `everlast_gst_v1.*` session tokens (HMAC-SHA256 + `exp` + absence of `guest-gate/revoked/<uid>.json`) BEFORE calling `sqladmin.googleapis.com` (`SqlInstanceController` port, single-flight idempotent). Invalid/expired/revoked callers trigger 0 DB starts.
2. **Automatic 30-Minute Idle Auto-Pause (`FR-GA-04`, Q3 → A)**: Delayed Cloud Tasks (`POST /internal/idle-check`, Google OIDC verified against `tasks_invoker`) check GCS activity watermarks and active jobs after `GUEST_IDLE_PAUSE_MINUTES` (default `30`), lock expired guests, close the PG pool cleanly, and patch Cloud SQL to `activationPolicy = NEVER` (zero periodic polling while paused). Active returning guests within 24 h seamlessly re-wake via `POST /guest/wake`.
3. **Guest Identity, Persisted Disclaimer & Permanent Lockout (`FR-GA-01..03`)**: Additive migration `0002_guest_access.sql` extends `users` (`account_type`, `guest_status`, `guest_expires_at`, `disclaimer_accepted`, `disclaimer_accepted_at`, `disclaimer_version`) and adds `guest_invitations`, `guest_sessions`, `guest_quota_ledgers`, and `guest_quota_reservations`. `AuthGuard` verifies `everlast_gst_v1.*` tokens, enforces expiry/lockout (`401 GuestSessionExpired`), `DisclaimerRequired` (`403`), and `GuestAccountRestricted` (`403` on account preferences). `packages/db/src/scope-guard.ts` enforces active guest status on every `C-02` read and worker publication fence. Expired guests are permanently locked while keeping all created notebooks intact.
4. **Atomic Per-Guest LLM & Workspace Quotas (`FR-GA-05`, Q1 → A)**: A single `GuestQuotaGate` contract port backed by `SELECT ... FOR UPDATE` transactions in `packages/db` enforces per-request bounds (2,000 trimmed Unicode code points prompt, 2,048 max output tokens) and cumulative account caps (30 AI requests, 200,000 total tokens, 3 notebooks, 5 sources/notebook ≤ 10 MB / 50,000 words) across every API and worker AI caller, while preserving read-only access after exhaustion.
5. **Restricted Guest UI, Countdown & Contact Notices (`FR-GA-06`)**: `apps/web` adds `/invite/[code]` (stripping code from URL history immediately), wake progress screen, mandatory Welcome & Disclaimer screen, persistent `<GuestCountdownBadge />`, `<GuestQuotaBanner />`, `<GuestExpiredScreen />`, hides `<SettingsMenu />` and profile/email/Sign-out controls for guests, and shows the runtime-configured owner `mailto:` contact email on all 5 guest lifecycle screens.
6. **Owner CLI & Telemetry Masking (`FR-GA-01`, `FR-GA-03`, `DEV-10`/`D29`)**: `scripts/guest-admin.mjs` provisions/lists/revokes guests (syncing DB + GCS manifests); `packages/telemetry/src/content-mode.ts` masks raw invitation codes and `everlast_gst_v1.*` tokens in both `redacted` and `dev` `full` modes.

Research findings: [research.md](research.md) (R1–R8). Architecture decision: [`D32`](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21).

## Technical Context

**Language/Version**: TypeScript 7 (strict mode, ESM; `tsc` for `apps/api`, `next build` for `apps/web`, Node.js 26 type stripping for workspace packages and `apps/worker`; `D26`).
**Primary Dependencies**: Existing NestJS 12 (`apps/api`), Next.js App Router (`apps/web`), Zod (`@everlast-lm/contracts`), `pg` + Kysely (`@everlast-lm/db`), `@google/adk` + `@google/genai`, `google-auth-library` (ADC for `sqladmin` + OIDC verification for Cloud Tasks), `@everlast-lm/telemetry`. **Zero new third-party runtime dependencies required.**
**Storage**: Single Cloud SQL for PostgreSQL 16 instance (`europe-west4`, `D1`/`D4`) with additive migration `packages/db/migrations/0002_guest_access.sql`, plus private `guest-gate/` JSON objects in the existing `europe-west4` GCS workspace bucket (`D32`), plus one Secret Manager secret `guest-session-secret` (`europe-west4`).
**Authentication & Residency**: Existing Identity Platform OIDC/SAML/password for owner accounts (`D6`, `D22`) plus HMAC-SHA256-signed `everlast_gst_v1.*` bearer tokens for pre-provisioned guest accounts (`D32`, no public signup). Strict `europe-west4` residency (`D3`); Gemini inference in EU multi-region `eu` (`D23`). `DEV-10`/`D29` amended 2026-12-21 to permit `full` technical telemetry on `dev` for disclaimer-acknowledged demo guests while keeping `staging`/`prod` strictly `redacted`.
**Testing**: Vitest (unit, contract, PostgreSQL integration, worker integration, `unit-full` telemetry masking tests), Playwright (E2E desktop + mobile guest lifecycle), Node test runner (standalone CLI process against PostgreSQL and local object storage), OpenTofu `tofu test` (`infra/modules/*`). All automated suites run locally at `$0` cloud cost (`D24`).
**Execution Model**: All guest access, wake-up, idle auto-pause, disclaimer, and quota reservation paths are **deterministic workflows** behind explicit ports; grounded chat stays an ADK `LlmAgent` loop (bounded by guest `maxOutputTokens` and `GuestQuotaGate`).
**Performance Goals**: Wake-up latency from `Paused` Cloud SQL (~60–180 s, timeout 300 s, poll interval 4 s) is explicitly excluded from warm `NFR-PERF-01` P95 latency (`D17`/`DEV-05`). Warm chat TTFT ≤ 10.0 s P95 (`D24`/`DEV-07`) and all existing Gate v1.0–v4.5 thresholds remain unchanged. `pnpm check:kpi-sanity -- --include-specs`: 0 failures.
**Constraints**: Default guest caps (owner-configurable): 24 h session (1–168 h), 7-day invite TTL, 30-min idle auto-pause, 30 AI requests, 200,000 total tokens, 2,048 max output tokens/call, 2,000 trimmed Unicode code points prompt, 3 notebooks, 5 sources/notebook, 10,000,000 bytes (10 MB) and 50,000 extracted words per source. Owner accounts retain existing `FR-WM-07` limits unchanged.
**Within-Release Prerequisites**: Completed v4.5 platform (`4.5.1`–`4.5.7`, `FR-PL-01..03`, `NFR-OBS-01..05`) on `main`; `C-01..C-03` frozen and unchanged.

## Constitution Check (`CC-01`..`CC-09`)

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Scope addition recorded in SRS §3.6 & §5.3 (`FR-GA-01..06`, Package 4.5.8), FR card `package_4_5_8_guest_invitation_access.md`, `DEV-10`/`D29` amendment (2026-12-21), and `D32` in `docs/solution-architecture.md`. Every design artifact cites `FR-GA-01..06` and cross-cutting SRS IDs. |
| `CC-02` | **II. Test-First** | PASS | PASS | Tasks will sequence failing unit, contract, DB concurrency, API integration, worker, Playwright E2E, and OpenTofu `tftest` specs before implementation for every FR, Gherkin scenario, and numeric limit (`SC-001`–`SC-007`). |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | `C-02` `requireOwnedNotebook` / `verifyScopeSnapshot` in `packages/db/src/scope-guard.ts` adds active-guest verification, preserving explicit `Ready` source IDs and `(source_id, revision)` snapshots while fencing expired/locked guests from reads and publication. |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | Pre-publication citation validation (`D13`, `NFR-EVAL-02/03`) and zero cross-source/cross-notebook leakage (`NFR-EVAL-04`) are unchanged for guest sessions; telemetry masking (`R5`) blocks leakage of raw activation codes and session tokens. |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | `C-01..C-03` schemas remain untouched. Guest DTOs, error codes, and the `GuestQuotaGate` port live once in `packages/contracts`. All new guest/wake/quota logic is deterministic; no new `LlmAgent`. |
| `CC-06` | **V. Release & Package Order** | PASS | PASS | Builds on merged v4.5 (`main`), does not gate or alter `v5.0` or `v6.0`, and excludes all deferred items (`D5`/`DEV-03`, `D8`/`DEV-02`, `D10`). |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Enforces server-side auth, lockout, disclaimer (`403 DisclaimerRequired`), account restriction (`403 GuestAccountRestricted`), atomic quota reservation, OIDC-verified `/internal/idle-check`, enterprise no-training endpoints (`NFR-SEC-01`), `europe-west4` residency (`D3`/`D23`), and least-privilege IAM (`cloudsql.instances.get/update` only). |
| `CC-08` | **Platform & Cost** | PASS | PASS | Zero new Cloud Run services, zero new datastores, zero new GCP APIs, zero new npm runtime dependencies, `$0` idle cost via Cloud Run scale-to-zero + 30-min Cloud Tasks idle auto-pause + GCS pre-wake manifests (`D32`), `$0` local test suites (`D24`), 0 KPI sanity failures. |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS (initial) | PASS (design) | Complete boundary inventory below. `@everlast-lm/web` stays strictly `browser-safe` (`@everlast-lm/contracts` only); no cross-app imports; no shared→app edges; SQL stays in `packages/db`; multi-step workflows stay in services behind explicit ports. Automated checkers (`pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`) are available and will run at tasks/implement/converge. |

## Architecture Boundary Evidence (mandatory; CC-09)

Follow `docs/agent-architecture-guardrails.md`. Owner of every row: project owner (single developer).

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-GA-01..06`, `FR-PL-03` | `packages/contracts/src/guest.ts`, `errors.ts`, `endpoints.ts`, `studio.ts`, `index.ts` | Contract: guest DTOs, error codes, `"GuestQuotaExceeded"` Studio failure code, endpoint manifest entries, `GuestQuotaGate` & `GuestWorkspaceLimits` port interfaces | Explicit exports re-exported from `@everlast-lm/contracts` `.` | Consumers: `packages/{db,cloud,studio}`, `apps/{api,worker,web}`. Depends only on `zod` | — | `packages/contracts/test/guest.test.ts`; `pnpm type-proofs` (13/13) |
| `FR-GA-01..03`, `FR-GA-05`, `C-02` | `packages/db/migrations/0002_guest_access.sql`, `packages/db/src/generated/db.ts`, `packages/db/src/guest/{invitation,session,quota}-repository.ts`, `packages/db/src/notebooks.ts`, `scope-guard.ts`, `testing.ts` | Adapter (persistence): SQL schema, atomic redemption, lockout, disclaimer persistence, `SELECT ... FOR UPDATE` quota reservation/settlement/release, `C-02` active-guest check | Explicit repository functions exported from `@everlast-lm/db` `.`; test seed helpers from `./testing` | Consumers: `apps/api`, `apps/worker`, `apps/guest-admin`. Depends on `@everlast-lm/contracts`, `pg`, `kysely` | `apps/api/src/guest/guest.module.ts`, `apps/worker/src/server.ts` | `packages/db/test/guest-access.integration.test.ts`, `packages/db/test/workspace.integration.test.ts`, `pnpm db:types:check` |
| `FR-GA-04`, `FR-GA-05`, `D32` | `packages/cloud/src/sql-lifecycle.ts`, `packages/cloud/src/guest-gate-storage.ts`, `packages/cloud/src/ai-usage-context.ts`, `packages/cloud/src/{structured-generation,topic-emoji,embeddings}.ts` | Adapter (cloud): `SqlInstanceController` port + `CloudSqlAdminController` (`sqladmin.googleapis.com`), GCS `guest-gate/` pre-wake manifest/tombstone/activity store, `AsyncLocalStorage` `runWithGuestAiContext`/`capMaxOutputTokens`/`reportTokenUsage` across LLM & embedding adapters | Explicit exports from `@everlast-lm/cloud` `.` | Consumers: `apps/api`, `apps/worker`, `packages/studio`, `apps/guest-admin`. Depends on `@everlast-lm/contracts`, `@everlast-lm/telemetry`, `google-auth-library` | `apps/api/src/guest/guest.module.ts`, `apps/api/src/cloud/cloud.module.ts` | `packages/cloud/test/sql-lifecycle.test.ts`, `packages/cloud/test/guest-gate-storage.test.ts` |
| `FR-GA-01`, `FR-GA-03`, `NFR-SEC-01`, `NFR-OBS-02`, `DEV-10` | `packages/telemetry/src/content-mode.ts`, `packages/telemetry/src/gcp-services.ts`, `telemetry/registry/everlast.yaml`, `packages/telemetry/src/generated/enums.ts` | Adapter (observability): mask `everlast_gst_v1.*` tokens, `/invite/<code>` URL paths, and `activation_code`/`invite_code`/`guest_token` keys in both `redacted` and `full` modes; classify `sqladmin.googleapis.com` (`sqladmin` / `get_instance`, `patch_instance`) via Weaver registry | Existing `maskCredentials` / `maskCredentialText` / `classifyGoogleRequest` exports from `@everlast-lm/telemetry` `.` | Existing server consumers; no new workspace edge | Existing SDK preload | `packages/telemetry/test/{content-mode,gcp-services,generated,host-coverage}.test.ts`, `packages/telemetry/test/guest-masking.full.test.ts`, `pnpm telemetry:check && pnpm telemetry:diff main` |
| `FR-GA-05`, `C-03` | `packages/studio/src/runner.ts`, `packages/studio/src/durable-runner.ts`, `packages/studio/src/reports/vertex-model.ts` | Workflow/adapter: accept optional `GuestQuotaGate` port, reserve/settle guest AI calls per Studio attempt via `runWithGuestAiContext`, enforce `maxOutputTokens`, fail job on `GuestQuotaExceeded` | Existing `createDurableStudioRunner` options extended with optional `guestQuota?: GuestQuotaGate` | Consumers: `apps/api`, `apps/worker`. Depends on `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@everlast-lm/telemetry` | `apps/api/src/studio/studio.module.ts`, `apps/worker/src/server.ts` | `packages/studio/test/runner-guest-quota.integration.test.ts` |
| `FR-GA-01..06`, `D16`, `D32` | `apps/api/src/database/{database-lifecycle,database.module}.ts`, `apps/api/src/guest/{tokens,guest.module,guest.controller,guest.service,guest-token,wake.service,idle-check.controller,idle-check.service,idle-oidc.guard,guest-quota.service}.ts`, `apps/api/src/auth/{auth.guard,auth.module}.ts`, `apps/api/src/common/{guest-decorators,current-user.decorator,error-envelope,active-generations}.ts` | Transport + workflow: lazy DB connect/suspend + D16 sweeps, pre-wake code/token gate, idempotent Cloud SQL wake, OIDC-guarded 30-min idle auto-pause, atomic redemption, disclaimer enforcement, dual `AuthGuard` (`GUEST_AUTH_HOOKS`, `GUEST_RUNTIME_DEPS`), `GuestQuotaGate` wiring | Module-local NestJS providers wired in `AppModule`; `AppOverrides` extended with optional `sqlController`, `idleTaskScheduler`, `idleOidcVerifier`, `guestNow` for tests | Depends on `@everlast-lm/{contracts,db,cloud,telemetry}`. No app→app imports | `apps/api/src/app.module.ts`, `apps/api/src/guest/guest.module.ts` | `apps/api/test/guest/{guest-onboarding,guest-wake-idle,guest-quotas,guest-expiry-lockout,guest-isolation}.integration.test.ts`, `apps/api/test/guest-token-config.test.ts`, `apps/api/test/endpoint-types.test.ts` |
| `FR-GA-05`, `FR-WM-07`, `FR-GC-01` | `apps/api/src/{notebooks,sources,chat,chat-control,source-guides,studio,notes,preferences}/*.service.ts`, `apps/api/src/chat/{chat.dependencies,model,execution/compute-turn}.ts`, `apps/api/src/notes/notes.module.ts`, `packages/notes/src/note-sources.ts` | Workflow: resolve per-user workspace limits for guests (notebooks, sources, note-to-source conversion), enforce prompt length + `GuestQuotaGate` pre-checks before embeddings & LLM calls (interactive vs. background skip) + `maxOutputTokens` (including code correction), mark `GET/PATCH /api/preferences` `@OwnerOnly()` | Existing services + optional `guestQuota?: GuestQuotaGate` on `createPostgresNoteSources`; inject `GUEST_QUOTA_GATE` token | Module-local services only; `packages/notes` depends only on `@everlast-lm/{contracts,db,cloud}`; controllers stay thin transport | `apps/api/src/app.module.ts`, `apps/api/src/notes/notes.module.ts` | `apps/api/test/guest/guest-quotas.integration.test.ts`, `apps/api/test/notes-{assistant,convert}.test.ts`, `apps/api/test/studio-drilldown.test.ts` |
| `FR-GA-02`, `FR-GA-05` | `apps/worker/src/guest-quota.ts`, `apps/worker/src/server.ts`, `apps/worker/src/ingestion/pipeline.ts` | Workflow: wire DB-backed `GuestQuotaGate` into ingestion (guest byte/word caps + OCR/embedding quota) and durable Studio runner; update GCS activity watermark on job completion | Existing `WorkerDeps` extended with optional `guestQuota` / `activityTracker` | Depends on `@everlast-lm/{contracts,db,cloud,studio,telemetry}`. No app→app imports | `apps/worker/src/server.ts` | `apps/worker/test/guest-worker.integration.test.ts` |
| `FR-GA-01`, `FR-GA-03`, `FR-GA-04`, `FR-GA-06`, `FR-021` | `apps/web/src/app/invite/[[...code]]/page.tsx`, `apps/web/src/features/guest/{guest-wake-screen,guest-disclaimer-screen,guest-countdown-badge,guest-quota-banner,guest-expired-screen,guest-invalid-screen,invite-flow,invite-page-client,guest.module.css}`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/lib/api/{client,errors}.ts`, `apps/web/src/components/app-gate.tsx`, `apps/web/src/features/{workspace/workspace-header,home/home-page,chat/chat-panel,studio/studio-panel}.tsx` | Browser UI: URL code stripping, wake polling screen, mandatory disclaimer gate, countdown badge, quota banner/error handler (HTTP + SSE), hidden settings/profile, contact email resolved via `GET /guest/config` over `API_BASE_URL` (preserving `FR-021`) | Browser-safe React components and hooks | Depends **ONLY** on `@everlast-lm/contracts` (`browser-safe` rule enforced) | `apps/web/src/app/providers.tsx`, `apps/web/src/app/runtime-config-boundary.tsx` | `apps/web/test/guest-{onboarding,wake,quota,countdown,surface}.test.tsx`, `apps/web/test/owner-wake.test.tsx`, `apps/web/test/e2e/guest-invitation.spec.ts` (desktop + mobile Playwright journeys) |
| `FR-GA-01`, `FR-GA-02`, `FR-GA-05` | `apps/guest-admin/src/{main,cli}.ts`, `scripts/guest-admin.mjs` | Local CLI entry points, argument parsing, output and exit status | Existing CLI commands ([contract](contracts/guest-cli.md)) | Local owner process; CLI parser depends on Node and canonical contracts | `apps/guest-admin/src/guest-admin.module.ts` | `apps/guest-admin/test/guest-admin.test.mjs` checks output, status and process exit |
| `FR-GA-01`, `FR-GA-02`, `FR-GA-05` | `apps/guest-admin/src/{guest-admin.service,guest-admin.module}.ts` | Owner workflow and Nest standalone composition; reuse PostgreSQL and GCS adapters | Module-local guest repository and manifest ports; no workspace exports | Composition uses public `@everlast-lm/{db,cloud}` entry points; no API imports | `apps/guest-admin/src/guest-admin.module.ts` | Process integration tests cover compensation, revocation retries, and quota overrides |
| `FR-GA-04`, `FR-GA-06`, `D32` | `infra/modules/{compute,iam_identity,storage_secrets,database}/*`, `infra/stacks/v1_foundation/*`, `infra/environments/*` | IaC: `guest_access_enabled`, `guest_contact_email`, `guest_idle_pause_minutes`, `sql_lifecycle` custom IAM role, `guest-session-secret`, Cloud SQL `ignore_changes` on `activation_policy` | OpenTofu module variables/outputs (`contracts/infrastructure.md`) | `infra/stacks/v1_foundation` wires modules | `infra/environments/*/main.tf` | `infra/modules/*/tests/guest_access.tftest.hcl` |

- **Standalone CLI scope (FR-GA-01/02/05)**: The CLI runs only on the owner machine with the existing PostgreSQL credentials and keyless ADC. It has no Nest HTTP adapter, API restart sweeps, or Cloud Run build input. The workflow service coordinates DB writes and GCS synchronization; the database adapter owns transactions and the composition root owns pool cleanup. The CLI port keeps the existing command and output contract. It checks the schema through the read-only `getPendingMigrations` export of `@everlast-lm/db` (`packages/db/src/migrate.ts`) and exits with an error when migrations are pending; it never applies them.

- **Workflow ownership**:
  - *Authorization & gates*: `AuthGuard` owns dual token verification (`IdentityVerifier` vs. `GuestSessionVerifier`), expiry/lockout transition, `@AllowBeforeDisclaimer()` check, and `@OwnerOnly()` check. `packages/db/src/scope-guard.ts` owns `C-02` active-guest re-verification on reads and publication fences.
  - *Transactions & quotas*: `packages/db/src/guest/` owns all SQL transactions (atomic single-use redemption, permanent lockout, atomic `SELECT ... FOR UPDATE` quota reservation/settlement/release, and `D16` startup orphan-reservation release sweep). Services (`ChatService`, `NotebooksService`, `SourcesService`, `SourceGuidesService`, `OverviewService`, `FollowUpsService`, `StudioService`, worker ingestion/Studio) own deciding interactive vs. background mode and reconciling model usage through `GuestQuotaGate`.
  - *Wake-up & idle pause*: `WakeService` owns pre-wake validation (GCS manifest / HMAC + revocation tombstone) and idempotent `SqlInstanceController` invocation; `IdleCheckService` owns OIDC-authenticated idle evaluation, DB pool suspension, and Cloud SQL pause; `DatabaseLifecycle` owns lazy pool open + `runMigrations` + `D16` restart sweeps before serving workspace traffic.
  - *Readiness (`T055`, FR-018, 2026-12-30)*: `DatabaseLifecycle.tryReady()` decides whether the database can be used, because the state that Cloud SQL reports comes minutes too early. `packages/db/src/transaction.ts` owns the probe query (`isDatabaseSettled`) and the classification of connection errors (`isDatabaseUnavailable`), both exported by name. `WakeService` only maps "not yet" to `202` and schedules one idle check per start. No new port, dependency edge, route or exception.
- **Wake-up explanation (`T056`, FR-018, FR-GA-04, CC-09)**: `apps/web/src/features/guest/guest-wake-screen.tsx` owns the wait-screen copy below the existing estimate. The existing `GuestWakeScreen` component, used by `AppGate`, renders it only for the default wake message. No new imports, ports, exports, backend workflow, or transaction changes. Regression coverage: `apps/web/test/guest-wake.test.tsx` checks the explanation and its absence with custom messages; `apps/web/test/owner-wake.test.tsx` checks the shared owner workflow. Final diff review (manual PASS, 2026-12-31): no import or dependency changes, no change to workflow or transaction ownership. Automated PASS: 15 wake tests, 76 architecture fixture tests, zero architecture or artifact findings, spec integrity and KPI sanity.
- **Simple CRUD rationale**: `GET /guest/config` is a pure configuration read returning `{ enabled, contact_email }` from `ApiConfig` without touching persistence. All other endpoints coordinate multi-step workflows via services.
- **Dependency review**: No new workspace packages, no new workspace dependency edges between existing packages, no app→app edges, no shared→app edges, no cycles (`packages/contracts` depends only on `zod`; `apps/web` depends only on `@everlast-lm/contracts` and remains 100 % `browser-safe`). New ports (`GuestQuotaGate`, `SqlInstanceController`, `GuestGateStorage`, `IdleTaskScheduler`) use explicit public exports.
- **Legacy exceptions**: None used or added.
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, `node scripts/check-spec-integrity.mjs`, and `pnpm check:kpi-sanity` are all available and executed on the final implementation diff:
  - `pnpm test:architecture`: **72/72 PASS**
  - `pnpm check:architecture`: **0 findings; 0 exact legacy exceptions**
  - `pnpm check:architecture-artifacts`: **0 findings**
  - `node scripts/check-spec-integrity.mjs`: **PASS** (369 Markdown files, 70/70 SRS IDs, 66 Spec Kit artifacts)
  - `pnpm check:kpi-sanity`: **PASS** (1,644 files scanned, 0 failures, 0 warnings)
- **Post-implementation `CC-09` diff recheck (2026-12-21)**:
  - Verified every new/modified file across `packages/{contracts,db,cloud,studio,telemetry}`, `apps/{api,worker,web}`, `scripts/guest-admin.mjs`, `telemetry/registry/everlast.yaml`, and `infra/`:
    - Zero new npm packages (`pnpm-lock.yaml` untouched), zero new workspace packages, zero app→app edges, zero shared→app edges, zero cycles.
    - `@everlast-lm/web` remains strictly `browser-safe` (imports only `@everlast-lm/contracts`) and preserves `FR-021` (`apps/web/src/app/layout.tsx` reads only `API_BASE_URL` and `NODE_ENV`; guest config/contact email loads dynamically via `GET /guest/config`).
    - SQL and `SELECT ... FOR UPDATE` transactions remain strictly inside `packages/db/src/guest/{invitation,session,quota}-repository.ts` and `packages/db/src/notebooks.ts`.
    - Controllers (`GuestController`, `IdleCheckController`) own only HTTP transport/status mapping; multi-step workflows live in `GuestService`, `WakeService`, `IdleCheckService`, and `GuestQuotaService` behind explicit DI tokens (`GUEST_QUOTA_GATE`, `GUEST_RUNTIME_DEPS`, `GUEST_AUTH_HOOKS`, `SQL_CONTROLLER`, `IDLE_TASK_SCHEDULER`, `IDLE_OIDC_VERIFIER`).
    - Outbound `sqladmin.googleapis.com` requests are classified cleanly in the Weaver telemetry registry (`gcp.client.service = "sqladmin"`, `everlast.gcp.operation = "get_instance" | "patch_instance"`), verified via `pnpm telemetry:check` and `pnpm telemetry:diff main`.
    - Convergence audit (`T046`–`T048`) closed remaining pre-embedding quota checks (`GroundedTurnService`, `NotesAssistantService`), code-correction `runWithGuestAiContext` wrapping (`compute-turn.ts`), note-to-source guest quota & source/byte/word caps (`packages/notes/src/note-sources.ts`, `NoteSourceService`, `NotesModule`), and remaining-time display on `<GuestDisclaimerScreen />` (`FR-011`).
    - Detailed gate execution results recorded in [validation.md](validation.md).

## Flow-Back (`CC-01`)

Plan-stage decisions recorded upstream in this stage:
- [`docs/solution-architecture.md`](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21): Added `D32` recording lazy DB boot in `everlast-api`, GCS `guest-gate/` pre-wake manifests & revocation tombstones, Cloud Tasks delayed OIDC idle auto-pause (zero new GCP APIs), HMAC-SHA256 cross-origin guest session tokens, PostgreSQL `users` + `guest_quota_ledgers` atomic locking, and the standalone app in `apps/guest-admin`.
- [`spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md) and [`specs/022-guest-invitation-access/spec.md`](spec.md): Q1–Q3 already flowed back prior to planning; no limit or contract regression introduced by Phase 1 design.

## Project Structure

### Documentation (this feature)

```text
specs/022-guest-invitation-access/
├── spec.md                       # Feature specification (/speckit-specify + clarifications)
├── plan.md                       # This file (/speckit-plan)
├── research.md                   # Phase 0 architecture & codebase research (R1–R8)
├── data-model.md                 # Phase 1 PostgreSQL migration + GCS pre-wake + token model
├── quickstart.md                 # Phase 1 local $0 validation & manual dev smoke guide
├── contracts/
│   ├── http-api.md               # Public/guest/internal HTTP contracts, errors, GuestQuotaGate port
│   ├── guest-cli.md              # Owner CLI (scripts/guest-admin.mjs) contract
│   └── infrastructure.md         # OpenTofu variables, IAM, Secret Manager, DB drift guard
├── checklists/
│   └── requirements.md           # Specification quality checklist (16/16 PASS)
└── tasks.md                      # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root — `pnpm` TypeScript monorepo)

```text
packages/
├── contracts/src/
│   ├── guest.ts                  # NEW: Guest DTOs, GuestQuotaGate port, GuestWorkspaceLimits
│   ├── errors.ts                 # EXTEND: 7 guest AppErrorCode entries
│   ├── endpoints.ts              # EXTEND: /guest/* endpoint definitions
│   └── index.ts                  # EXTEND: re-export guest.ts
├── db/
│   ├── migrations/
│   │   └── 0002_guest_access.sql # NEW: users guest columns + 4 guest tables
│   └── src/
│       ├── guest/                # NEW: invitation, session, quota repositories + sweep
│       ├── notebooks.ts          # EXTEND: active-guest check in requireOwnedNotebook
│       ├── scope-guard.ts        # VERIFY: inherits active-guest check via requireOwnedNotebook
│       └── testing.ts            # EXTEND: test-only guest seed helpers
├── cloud/src/
│   ├── sql-lifecycle.ts          # NEW: SqlInstanceController port + CloudSqlAdminController
│   ├── guest-gate-storage.ts     # NEW: GCS guest-gate/ manifest, tombstone & watermark adapter
│   ├── structured-generation.ts  # EXTEND: optional maxOutputTokens ceiling
│   └── topic-emoji.ts            # EXTEND: optional maxOutputTokens ceiling
├── studio/src/
│   ├── runner.ts                 # EXTEND: optional GuestQuotaGate reserve/settle/release
│   └── reports/vertex-model.ts   # EXTEND: optional maxOutputTokens ceiling
└── telemetry/src/
    └── content-mode.ts           # EXTEND: mask everlast_gst_v1.* tokens & /invite/<code> paths

apps/
├── api/src/
│   ├── database/                 # EXTEND: DatabaseLifecycle (lazy connect/migrate/suspend)
│   ├── config/api-config.ts      # EXTEND: guestAccessEnabled, guestContactEmail, guestIdlePauseMinutes, guestSessionSecret
│   ├── auth/auth.guard.ts        # EXTEND: dual owner + guest verification, DisclaimerRequired, GuestAccountRestricted
│   ├── common/                   # EXTEND: @AllowBeforeDisclaimer(), @OwnerOnly(), AuthenticatedUser.accountType
│   ├── guest/                    # NEW: GuestModule, GuestController, GuestService, WakeService, IdleCheckController/Service/Guard, GuestQuotaService, GuestTokenService
│   ├── notebooks/                # EXTEND: per-guest notebookLimit / sourceLimit resolution
│   ├── sources/                  # EXTEND: per-guest sourceLimit / maxBytes / maxWords resolution
│   ├── chat/                     # EXTEND: guest prompt-length check, GuestQuotaGate, maxOutputTokens
│   ├── chat-control/             # EXTEND: background GuestQuotaGate on overview & follow-ups
│   ├── source-guides/            # EXTEND: background/interactive GuestQuotaGate on guides & topic icons
│   ├── studio/                   # EXTEND: GuestQuotaGate on Studio job creation, suggestions, quiz grading
│   └── preferences/              # EXTEND: @OwnerOnly() on GET/PATCH /api/preferences
├── worker/src/
│   ├── server.ts                 # EXTEND: wire GuestQuotaGate + GCS activity watermark
│   ├── ingestion/{pipeline,sync}.ts # EXTEND: guest byte/word limits & OCR/embedding quota
│   └── studio/handler.ts         # EXTEND: pass GuestQuotaGate to durable Studio runner
├── guest-admin/                 # Local NestJS context, owner commands and process integration tests
└── web/src/
    ├── app/invite/[[...code]]/   # NEW: /invite and /invite/[code] routes (strip code immediately)
    ├── lib/config/runtime-config.ts # EXTEND: guestAccessEnabled, guestContactEmail
    ├── lib/auth/session.tsx      # EXTEND: guest session states (waking, disclaimer, signed-in, expired, invalid)
    ├── lib/api/client.ts         # EXTEND: handle GuestQuotaExceeded, GuestSessionExpired, DisclaimerRequired, paused 503 re-wake
    ├── features/guest/           # NEW: wake screen, disclaimer screen, countdown badge, quota banner, expired & invalid screens
    └── features/{workspace/workspace-header,home/home-page}.tsx # EXTEND: hide SettingsMenu & user-profile for guests, mount countdown & quota banner

scripts/
└── guest-admin.mjs               # Compatibility entry for apps/guest-admin

infra/
├── modules/{compute,iam_identity,storage_secrets,database}/
├── stacks/v1_foundation/
└── environments/{dev,staging,prod}/
```

**Structure & File Ownership Decision**: This package owns `packages/contracts/src/guest.ts`, `packages/db/migrations/0002_guest_access.sql`, `packages/db/src/guest/**`, `packages/cloud/src/{sql-lifecycle,guest-gate-storage}.ts`, `apps/api/src/guest/**`, `apps/web/src/app/invite/**`, `apps/web/src/features/guest/**`, `apps/guest-admin/**`, `scripts/guest-admin.mjs`, and `specs/022-guest-invitation-access/**`. Serialized shared files (`packages/contracts/{errors,endpoints,index}.ts`, `packages/db/src/{notebooks,index,testing}.ts`, `packages/telemetry/src/content-mode.ts`, `infra/**`) are touched narrowly and sequentially in this single-package branch.

## Complexity Tracking

| Gate / Decision | Why Needed | Simpler Alternative Rejected Because |
| :--- | :--- | :--- |
| `D32` / `CC-08` (Lazy DB boot + GCS pre-wake manifests + Cloud Tasks idle check) | Cloud SQL costs money while `ALWAYS`; `everlast-api` currently fails to boot when Cloud SQL is `NEVER`, and invalid traffic must never wake Cloud SQL (`FR-GA-04`) | Putting wake-up in `apps/web` violates `browser-safe` (`CC-09`) and `D26`; adding a new Cloud Run service or Firestore adds unnecessary ops/datastore (`D1`/`D4`); Cloud Scheduler requires enabling a new GCP API and causes continuous idle wakes; in-process `setTimeout` is killed by Cloud Run scale-to-zero after ~15 min |
| `D29` / `DEV-10` amendment (2026-12-21) | Owner explicitly wants technical tracking on `dev` demo sessions backed by the persisted guest disclaimer (`FR-GA-03`, Q2 → B) while keeping `staging`/`prod` strictly `redacted` | Keeping `DEV-10` as a blanket block on all external users would prevent running invited `dev` demos with debugging traces even after explicit guest disclaimer acceptance |
