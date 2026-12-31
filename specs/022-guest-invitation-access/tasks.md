---

description: "Task list for Package 4.5.8 — Guest Invitation & Time-Limited Demo Access"
---

# Tasks: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Input**: Design documents from `specs/022-guest-invitation-access/` (`spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`)
**Package Source**: `spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-04`, `FR-GA-05`, `FR-GA-06`; cross-cutting `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-GC-01`, `FR-SI-01`, `FR-UI-01`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01`, `NFR-OBS-02`, `NFR-OBS-04`, `C-01..C-03` (frozen) | **Release Gate**: `v4.5` optional post-cut-over add-on (preserves `Gate v1.0`–`Gate v4.5`)

**Prerequisites**: `plan.md` (`CC-01`..`CC-09` PASS), `spec.md` (0 open clarifications), `research.md` (`R1`–`R8`), `data-model.md`, `contracts/` (`http-api.md`, `guest-cli.md`, `infrastructure.md`), `D29` (amended 2026-12-21), `D32`

**Tests**: MANDATORY (Constitution Principle II / `CC-02`). Every requirement, Gherkin acceptance scenario, and numeric/text boundary gets spec-derived failing tests (`Red`) before implementation (`Green → Refactor`). All automated suites run locally at `$0` cloud cost (`D24`).

**Organization**: Tasks are grouped by user story in spec priority order so each story is independently testable. Qualify every task reference outside this file as `[022-guest-invitation-access] T001`.

## Format: `[ID] [P?] [Story?] Description (SRS-ID) in exact/file/path`

- **[P]**: Can run in parallel (disjoint files, prerequisites complete)
- **[Story]**: `[US1]`..`[US5]` from `spec.md`
- **SRS ID Citation (`CC-01`)**: Every task cites its SRS ID(s) and/or Gate

---

## Phase 1: Setup (Shared Contracts, Error Codes & Telemetry Masking)

**Purpose**: Establish single-source Zod contracts (`FR-PL-03`), new error codes, `GuestQuotaGate` port, telemetry credential masking (`NFR-SEC-01`, `DEV-10`), and Vitest registration before foundational DB/auth work.

### Tests (write first, observe Red — `CC-02`)

- [X] T001 [P] Write contract unit tests (Red) for guest DTOs, default quota bounds (`30` requests, `200,000` tokens, `2,048` max output tokens, `2,000` prompt code points, `3` notebooks, `5` sources, `10,000,000` bytes, `50,000` words), disclaimer acceptance literal `acknowledged: true`, 7 new `AppErrorCode` values, and endpoint manifest entries (`FR-GA-01..06`, `FR-PL-03`) in `packages/contracts/test/guest.test.ts` and register it in `vitest.config.ts`
- [X] T002 [P] Write telemetry credential-masking tests (Red) proving raw `/invite/<code>` URL segments, `everlast_gst_v1.<payload>.<sig>` tokens, and `activation_code`/`invite_code`/`guest_token` keys are masked in both `redacted` and `full` modes (`FR-GA-01`, `FR-GA-03`, `NFR-SEC-01`, `DEV-10`, `SC-002`) in `packages/telemetry/test/content-mode.test.ts` and `packages/telemetry/test/guest-masking.full.test.ts`

### Implementation

- [X] T003 [P] Add 7 guest error codes (`GuestInvitationInvalid`, `GuestSessionExpired`, `DisclaimerRequired`, `GuestQuotaExceeded`, `GuestPromptTooLong`, `GuestAccountRestricted`, `GuestRateLimited`) to `AppErrorCodeSchema` and guest contracts/ports (`GuestQuotaGate`, `GuestWorkspaceLimits`, `GuestAiReservation`, request/response schemas, default constants) (`FR-GA-01..06`, `FR-PL-03`, `contracts/http-api.md`) in `packages/contracts/src/errors.ts`, `packages/contracts/src/guest.ts`, `packages/contracts/src/endpoints.ts`, and `packages/contracts/src/index.ts` (T001 green)
- [X] T004 [P] Extend `CREDENTIAL_KEY`, `QUERY_CREDENTIALS`, and `CREDENTIAL_TEXT` to mask `everlast_gst_v1.*` tokens, `/invite/<token>` path segments, and guest code keys in both telemetry modes (`FR-GA-01`, `FR-GA-03`, `NFR-SEC-01`, `DEV-10`) in `packages/telemetry/src/content-mode.ts` (T002 green)

---

## Phase 2: Foundational (Database Schema, Repositories, C-02 Fence & Guest Auth/Config)

**Purpose**: Core PostgreSQL migration, Kysely generated types, repositories, `C-02` active-guest lockout fence, signed guest session tokens, `ApiConfig` guest configuration, and dual `AuthGuard` that block all user stories.

**⚠️ CRITICAL**: No user story work begins until this phase passes cleanly.

### Tests (write first, observe Red — `CC-02`)

- [X] T005 Write failing PostgreSQL integration tests (Red) for migration `0002_guest_access.sql`, single-use atomic redemption race (1 winner / N−1 rejected), permanent lockout preserving guest notebooks/sources/messages, disclaimer persistence idempotency, `C-02` `verifyScopeSnapshot` rejecting locked/expired guests, and atomic `SELECT ... FOR UPDATE` quota reservation/settlement/release/orphan-sweep under concurrency (`FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-05`, `C-02`, `SC-001`, `SC-002`, `SC-003`, `SC-005`) in `packages/db/test/guest-access.integration.test.ts`
- [X] T006 [P] Write unit tests (Red) for HMAC-SHA256 `everlast_gst_v1.*` token signing/verification (valid token, tampered signature, expired `exp`, wrong prefix) and `loadApiConfig` guest validation (fail-closed when `GUEST_ACCESS_ENABLED=true` with missing/invalid `GUEST_CONTACT_EMAIL`, `GUEST_IDLE_PAUSE_MINUTES` bounds `5..240`) (`FR-GA-01`, `FR-GA-02`, `FR-GA-06`) in `apps/api/test/guest-token-config.test.ts` and register in `vitest.config.ts`

### Implementation

- [X] T007 Add PostgreSQL migration extending `users` (`account_type`, `guest_status`, `guest_label`, `guest_activated_at`, `guest_expires_at`, `guest_locked_at`, `disclaimer_accepted`, `disclaimer_accepted_at`, `disclaimer_version` + check constraints) and creating `guest_invitations`, `guest_sessions`, `guest_quota_ledgers`, and `guest_quota_reservations` per `data-model.md`, then regenerate Kysely types via `pnpm db:types` (`FR-GA-01..05`, `FR-PL-03`) in `packages/db/migrations/0002_guest_access.sql` and `packages/db/src/generated/db.ts`
- [X] T008 Implement guest persistence repositories (`provisionGuestInvitation`, `redeemGuestInvitation`, `acceptGuestDisclaimer`, `lockGuestAccount`, `lockExpiredGuests`, `getGuestSessionState`, `reserveGuestAiQuota`, `settleGuestAiQuota`, `releaseGuestAiQuota`, `releaseOrphanedGuestReservations`, `getGuestWorkspaceLimits`) and test-only seed helpers, exported explicitly from `@everlast-lm/db` and `@everlast-lm/db/testing` (`FR-GA-01..05`, `CC-09`) in `packages/db/src/guest/invitation-repository.ts`, `packages/db/src/guest/session-repository.ts`, `packages/db/src/guest/quota-repository.ts`, `packages/db/src/index.ts`, and `packages/db/src/testing.ts`
- [X] T009 Extend `requireOwnedNotebook` to verify the notebook owner is either `account_type = 'owner'` or an `active`, unexpired `guest` (`guest_status = 'active' AND guest_expires_at > now()`), automatically fencing `C-02` `captureScopeSnapshot` / `verifyScopeSnapshot` and worker publication when a guest expires or is locked (`FR-GA-02`, `FR-WM-04`, `C-02`, `C-03`) in `packages/db/src/notebooks.ts` (T005 green)
- [X] T010 [P] Implement `GuestTokenService` (`sign`, `verify` with `timingSafeEqual`) and extend `ApiConfig` / `loadApiConfig` (`guestAccessEnabled`, `guestContactEmail`, `guestIdlePauseMinutes`, `guestSessionSecret`, `cloudSqlInstanceName`) with fail-closed validation (`FR-GA-01`, `FR-GA-02`, `FR-GA-06`) in `apps/api/src/guest/guest-token.ts` and `apps/api/src/config/api-config.ts` (T006 green)
- [X] T011 Extend `AuthenticatedUser` (`accountType: "owner" | "guest"`, `guestExpiresAt?`, `disclaimerAccepted?`), add `@AllowBeforeDisclaimer()` and `@OwnerOnly()` decorators, and update `AuthGuard` to verify `everlast_gst_v1.*` tokens, lock expired guests (`401 GuestSessionExpired`), enforce `403 DisclaimerRequired`, and enforce `403 GuestAccountRestricted` while preserving existing owner auth unchanged (`FR-GA-01..03`, `FR-GA-06`, `NFR-SEC-02`) in `apps/api/src/common/current-user.decorator.ts`, `apps/api/src/common/guest-decorators.ts`, `apps/api/src/auth/auth.guard.ts`, and `apps/api/src/common/error-envelope.ts`

**Checkpoint**: Database schema, atomic repositories, `C-02` guest fence, token crypto, and `AuthGuard` gates pass unit and PostgreSQL integration tests.

---

## Phase 3: User Story 1 - One-Time Invitation Link Auto-Login & Welcome Disclaimer (Priority: P1) 🎯 MVP

**Goal**: Invited guests click a one-time link, are automatically authenticated into their pre-provisioned guest account without a login screen, must accept the Welcome & Legal/Tracking Disclaimer persisted in PostgreSQL before calling any workspace API, and cannot reuse an already-redeemed code (`FR-GA-01`, `FR-GA-03`, `FR-GA-06`).

**Independent Test**: Redeem a valid link in API integration and web component tests; verify single-use atomic consumption, concurrent race rejection, `403 DisclaimerRequired` across workspace endpoints before acceptance, persisted acceptance unlocking workspace, reload persistence, and code stripped from browser URL.

### Tests for User Story 1 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T012 [P] [US1] Write API integration tests (Red) for `GET /guest/config`, `POST /guest/redeem` (valid redemption, single-use rejection, concurrent redemption race, expired/unknown/locked code → `403 GuestInvitationInvalid` with `contact_email`, IP rate limit → `429 GuestRateLimited`), `GET /guest/session` (no PII/email/subject leaked), `POST /guest/disclaimer/accept` (`acknowledged: true` required, idempotency, expired-while-reading rejection), and `403 DisclaimerRequired` on workspace routes prior to acceptance (`FR-GA-01`, `FR-GA-03`, `FR-GA-06`, `SC-001`, `SC-002`) in `apps/api/test/guest/guest-onboarding.integration.test.ts`
- [X] T013 [P] [US1] Write frontend jsdom tests (Red) for `/invite/[[...code]]` URL code stripping (`history.replaceState`), `<GuestDisclaimerScreen />` required content (demo overview, duration, usage notice, legal no-liability disclaimer, technical tracking & no-personal-data warning, `mailto:` contact email, unchecked checkbox disabling submit), and `<GuestInvalidScreen />` (`FR-GA-01`, `FR-GA-03`, `FR-GA-06`, `SC-001`, `SC-006`) in `apps/web/test/guest-onboarding.test.tsx`

### Implementation for User Story 1

- [X] T014 [US1] Implement `GuestService` (redemption with GCS pre-wake manifest invalidation, session state projection omitting PII, persisted disclaimer acceptance, bounded in-memory IP rate limiter for public `/guest/wake` & `/guest/redeem`) and `GuestController` (`GET /guest/config`, `POST /guest/redeem`, `GET /guest/session`, `POST /guest/disclaimer/accept`) wired in `GuestModule` and registered in `AppModule` (`FR-GA-01`, `FR-GA-03`, `FR-GA-06`, `CC-09`) in `apps/api/src/guest/guest.service.ts`, `apps/api/src/guest/guest.controller.ts`, `apps/api/src/guest/guest.module.ts`, and `apps/api/src/app.module.ts` (T012 green)
- [X] T015 [US1] Extend `RuntimeConfig`, `SessionProvider` (guest token persistence, `guest-disclaimer` / `guest-invalid` states, `403 DisclaimerRequired` interception, dynamic `GET /guest/config` resolution preserving `FR-021` in `layout.tsx`), and build `/invite/[[...code]]/page.tsx`, `<GuestDisclaimerScreen />`, and `<GuestInvalidScreen />` (`FR-GA-01`, `FR-GA-03`, `FR-GA-06`, `FR-021`, `CC-09` `browser-safe`) in `apps/web/src/lib/config/runtime-config.ts`, `apps/web/src/app/runtime-config-boundary.tsx`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/app/invite/[[...code]]/page.tsx`, `apps/web/src/features/guest/guest-disclaimer-screen.tsx`, and `apps/web/src/features/guest/guest-invalid-screen.tsx` (T013 green)

**Checkpoint**: User Story 1 passes API integration and web tests independently (MVP onboarding & disclaimer gate complete).

---

## Phase 4: User Story 2 - On-Demand Wake-Up of Paused Backend & 30-Min Idle Auto-Pause (Priority: P1)

**Goal**: `everlast-api` stays reachable in lazy DB boot mode while Cloud SQL is paused (`NEVER`), validates activation codes/tokens via GCS manifests & HMAC signatures BEFORE calling `sqladmin.googleapis.com` (0 DB starts for invalid traffic), wakes idempotently with a `"Starting demo environment…"` progress UI, automatically pauses Cloud SQL after 30 min of zero requests/jobs via OIDC-verified Cloud Tasks, and seamlessly re-wakes for returning active guests (`FR-GA-04`, `D4`, `D32`).

**Independent Test**: Simulate a `Paused` `SqlInstanceController` double; assert 0 starts on invalid/expired/revoked codes, 1 idempotent start on concurrent valid codes, lazy migration + `D16` sweep on transition to `ready`, OIDC enforcement and 30-min idle auto-pause on `POST /internal/idle-check`, and active-session re-wake in API + web tests.

### Tests for User Story 2 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T016 [P] [US2] Write unit tests (Red) for `CloudSqlAdminController` (`instances.get` / `instances.patch` `ALWAYS` ↔ `NEVER`, `PENDING_UPDATE` idempotency, error handling) and `GcsGuestGateStorage` (`guest-gate/invitations/<hash>.json`, `guest-gate/revoked/<uid>.json`, throttled `guest-gate/activity/last-active.json`) with HTTP/storage doubles (`FR-GA-04`, `D32`) in `packages/cloud/test/sql-lifecycle.test.ts` and `packages/cloud/test/guest-gate-storage.test.ts` and register both in `vitest.config.ts`
- [X] T017 [P] [US2] Write API integration tests (Red) for lazy DB boot while paused (`GET /healthz` 200, `GET /readyz` 503, workspace routes 503 with `environment_state: "paused"`), `POST /guest/wake` (0 start calls on invalid/unknown/expired/used code or revoked/expired guest token; 1 idempotent start on concurrent valid requests; transition to `ready` running migrations & `D16` sweeps once; active guest re-wake after pause), and `POST /internal/idle-check` (rejects unauthenticated/wrong-OIDC caller with 403; reschedules while active or jobs in flight; locks expired guests, closes pool, and pauses SQL after 30 min idle) (`FR-GA-04`, `D16`, `D32`, `SC-004`) in `apps/api/test/guest/guest-wake-idle.integration.test.ts`
- [X] T018 [P] [US2] Write frontend jsdom tests (Red) for `<GuestWakeScreen />` polling every 4 s, transitioning automatically into `<GuestDisclaimerScreen />` (new invite) or workspace (active returning guest re-wake on 503 paused), and showing retry + `mailto:` contact email on startup failure/300 s timeout (`FR-GA-04`, `FR-GA-06`, `SC-004`, `SC-006`) in `apps/web/test/guest-wake.test.tsx`

### Implementation for User Story 2

- [X] T019 [P] [US2] Implement `SqlInstanceController` port + `CloudSqlAdminController` (`sqladmin.googleapis.com` keyless ADC, classified in Weaver telemetry registry as `sqladmin`) and `GuestGateStorage` port + `GcsGuestGateStorage` (using `ObjectStorage`) exported explicitly from `@everlast-lm/cloud` (`FR-GA-04`, `NFR-OBS-02`, `D32`, `CC-09`) in `packages/cloud/src/sql-lifecycle.ts`, `packages/cloud/src/guest-gate-storage.ts`, `packages/cloud/src/index.ts`, `telemetry/registry/everlast.yaml`, and `packages/telemetry/src/gcp-services.ts` (T016 green)
- [X] T020 [US2] Implement `DatabaseLifecycle` (lazy connect/migrate/sweep + clean `suspend()` for auto-pause, keeping eager startup unchanged when `guestAccessEnabled === false`) and wire `DatabaseModule`, `HealthController`, `LifecycleService`, and `AppOverrides` (`sqlController`, `idleTaskScheduler`, `idleOidcVerifier`) (`FR-GA-04`, `D16`, `D32`) in `apps/api/src/database/database-lifecycle.ts`, `apps/api/src/database/database.module.ts`, `apps/api/src/health/health.controller.ts`, `apps/api/src/lifecycle/lifecycle.service.ts`, and `apps/api/src/app.module.ts`
- [X] T021 [US2] Implement `WakeService` (`POST /guest/wake` pre-wake validation + single-flight startup), `ActivityTracker` (throttled ≤ 1/60 s GCS watermark + request middleware), `IdleCheckService`, `IdleOidcGuard` (Google OIDC JWT verification for `tasks_invoker` SA), `CloudTasksIdleScheduler`, and `IdleCheckController` (`POST /internal/idle-check`) (`FR-GA-04`, `D32`, `CC-07`, `CC-09`) in `apps/api/src/guest/wake.service.ts`, `apps/api/src/guest/idle-check.service.ts`, `apps/api/src/guest/idle-oidc.guard.ts`, `apps/api/src/guest/idle-check.controller.ts`, `apps/api/src/guest/guest.controller.ts`, and `apps/api/src/guest/guest.module.ts` (T017 green)
- [X] T022 [US2] Implement `<GuestWakeScreen />` and wire `guest-waking` polling (4 s interval, 300 s timeout) and automatic 503 `environment_state: "paused" | "starting"` re-wake interception in `SessionProvider` and `ApiClient` (`FR-GA-04`, `FR-GA-06`) in `apps/web/src/features/guest/guest-wake-screen.tsx`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/lib/api/client.ts`, and `apps/web/src/app/invite/[[...code]]/page.tsx` (T018 green)

**Checkpoint**: User Story 2 passes cloud unit, API wake/idle integration, and web polling tests independently.

---

## Phase 5: User Story 3 - Strict Per-Guest LLM & Resource Quotas with Exhaustion Handling (Priority: P1)

**Goal**: Enforce atomic per-guest LLM ceilings (prompt ≤ 2,000 trimmed Unicode code points, `maxOutputTokens ≤ 2,048`, 30 AI requests, 200,000 total tokens) and workspace limits (3 notebooks, 5 sources/notebook, ≤ 10 MB / 50,000 words) across every API and worker AI caller, preserve read-only access when exhausted, and show a clear quota-exhausted notice with the owner contact email (`FR-GA-05`, `FR-GA-06`, `FR-WM-07`).

**Independent Test**: Configure a guest with small test caps (e.g., 2 AI requests / 1,000 tokens); prove prompt-length rejection without quota burn, `maxOutputTokens` forwarding, concurrent request race prevention, background AI skipping (Source Guide/overview/follow-ups), Studio & worker ingestion enforcement, read-only access after exhaustion, and UI quota-exhausted banner + error handling.

### Tests for User Story 3 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T023 [P] [US3] Write API integration tests (Red) covering per-guest prompt limit (`2,001` trimmed Unicode code points → `422 GuestPromptTooLong` with 0 quota burn), `maxOutputTokens` (`2,048`) passed to model adapters, lifetime request & token exhaustion across chat, Note Assistant, Studio reports/suggestions/quiz grading (`429 GuestQuotaExceeded` + 0 model calls), concurrent race on last slot, graceful background skipping for Source Guide / overview / follow-ups / topic emoji, tighter guest notebook/source/byte/word limits (`3` notebooks, `5` sources, `10 MB`, `50,000` words), upstream failure reservation release, read-only workspace access after exhaustion, and owner accounts unaffected (`FR-GA-05`, `FR-WM-07`, `SC-005`) in `apps/api/test/guest/guest-quotas.integration.test.ts`
- [X] T024 [P] [US3] Write worker & Studio runner integration tests (Red) proving durable Studio jobs (`packages/studio/src/runner.ts`) and worker ingestion/sync (`apps/worker/src/ingestion/`) enforce guest source byte/word limits, reserve/settle guest AI & embedding quota, forward `maxOutputTokens`, fail cleanly with `GuestQuotaExceeded` when exhausted, and update the GCS activity watermark on job completion (`FR-GA-05`, `FR-GA-04`, `C-03`, `SC-005`) in `packages/studio/test/runner-guest-quota.integration.test.ts` and `apps/worker/test/guest-worker.integration.test.ts`
- [X] T025 [P] [US3] Write frontend jsdom tests (Red) for `<GuestQuotaBanner />` and `429 GuestQuotaExceeded` handling (banner rendered with owner `mailto:` email, chat/Studio submit controls disabled/guarded, existing chat/notebooks/artifacts remain readable) (`FR-GA-05`, `FR-GA-06`, `SC-005`, `SC-006`) in `apps/web/test/guest-quota.test.tsx`

### Implementation for User Story 3

- [X] T026 [P] [US3] Add optional `maxOutputTokens` cap forwarding to `@everlast-lm/cloud` (`ai-usage-context.ts`, `structured-generation.ts`, `topic-emoji.ts`, `embeddings.ts`), `@everlast-lm/studio` (`reports/vertex-model.ts`, `runner.ts`, `durable-runner.ts` with optional `GuestQuotaGate` reserve/settle/release + token capture), and `apps/api/src/chat/model.ts` (capturing usage metadata tokens for settlement) (`FR-GA-05`, `C-03`, `CC-09`) in `packages/cloud/src/ai-usage-context.ts`, `packages/cloud/src/structured-generation.ts`, `packages/cloud/src/topic-emoji.ts`, `packages/studio/src/reports/vertex-model.ts`, `packages/studio/src/runner.ts`, and `apps/api/src/chat/model.ts`
- [X] T027 [US3] Implement `GuestQuotaService` (binding `GuestQuotaGate` port to `packages/db/src/guest/quota-repository.ts` + `D16` startup sweep releasing orphaned reservations) and wire `GUEST_QUOTA_GATE` into `NotebooksService`, `SourcesService`, `ChatService`, `OverviewService`, `FollowUpsService`, `SourceGuidesService`, `TopicIconService`, `StudioService`, `ReportSuggestionsService`, and `LearningService` (`FR-GA-05`, `FR-WM-07`, `D16`, `CC-09`) in `apps/api/src/guest/guest-quota.service.ts`, `apps/api/src/guest/guest.module.ts`, `apps/api/src/notebooks/notebooks.service.ts`, `apps/api/src/sources/sources.service.ts`, `apps/api/src/chat/chat.service.ts`, `apps/api/src/chat-control/overview.service.ts`, `apps/api/src/chat-control/follow-ups.service.ts`, `apps/api/src/source-guides/source-guides.service.ts`, `apps/api/src/source-guides/topic-icon.service.ts`, `apps/api/src/studio/studio.service.ts`, `apps/api/src/studio/report-suggestions.service.ts`, and `apps/api/src/studio/learning.service.ts` (T023 green)
- [X] T028 [US3] Wire DB-backed `GuestQuotaGate`, guest byte/word caps, and GCS activity watermark updates into `apps/worker` (`guest-quota.ts`, `server.ts`, `ingestion/pipeline.ts`) (`FR-GA-05`, `FR-GA-04`, `C-03`, `CC-09`) in `apps/worker/src/guest-quota.ts`, `apps/worker/src/server.ts`, and `apps/worker/src/ingestion/pipeline.ts` (T024 green)
- [X] T029 [US3] Implement `<GuestQuotaBanner />`, expose `quota.exhausted` and `markQuotaExhausted()` on `SessionProvider` (triggered by `GET /guest/session` and `ApiClient` HTTP `429` / SSE `GuestQuotaExceeded`), and guard AI submission controls in `ChatPanel` and `StudioPanel` while preserving read-only access (`FR-GA-05`, `FR-GA-06`) in `apps/web/src/features/guest/guest-quota-banner.tsx`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/lib/api/client.ts`, `apps/web/src/features/chat/chat-panel.tsx`, and `apps/web/src/features/studio/studio-panel.tsx` (T025 green)

**Checkpoint**: User Story 3 enforces strict atomic per-guest quotas across API, worker, Studio, and UI.

---

## Phase 6: User Story 4 - Time-Limited Session Expiry, Countdown Indicator & Permanent Account Lockout (Priority: P1)

**Goal**: Guests see a live server-synced remaining-time countdown (warning state < 1 h, clean transition at 0), and once `expires_at` is reached or the owner revokes access, all sessions terminate, the guest account transitions permanently to `locked` while preserving created notebooks, the activation code is invalidated, and the UI displays `<GuestExpiredScreen />` with the owner contact email (`FR-GA-02`, `FR-GA-06`).

**Independent Test**: Verify server clock expiry & early revocation lock the account, write the GCS revocation tombstone, preserve guest notebooks in PostgreSQL, reject all subsequent API & worker publication attempts, render countdown ticks/low-time warning/expiry transition in jsdom, and display contact email on `<GuestExpiredScreen />`.

### Tests for User Story 4 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T030 [P] [US4] Write API integration tests (Red) for automatic lockout at `expires_at`, early owner revocation (writing GCS revocation tombstone `guest-gate/revoked/<uid>.json`), permanent rejection of locked accounts (`401 GuestSessionExpired` with `contact_email`), in-flight worker/C-02 publication fence rejection for expired guest, and preservation of guest-created notebooks/sources/chat messages in PostgreSQL (`FR-GA-02`, `FR-GA-06`, `C-02`, `C-03`, `SC-003`) in `apps/api/test/guest/guest-expiry-lockout.integration.test.ts`
- [X] T031 [P] [US4] Write frontend jsdom tests (Red) for `<GuestCountdownBadge />` (server-clock offset calculation, 60 s tick switching to 1 s in final 5 min, low-time warning style below 60 min, automatic transition to `<GuestExpiredScreen />` at 0) and `401 GuestSessionExpired` error interception clearing stored guest token and showing owner `mailto:` contact email (`FR-GA-02`, `FR-GA-06`, `SC-006`) in `apps/web/test/guest-countdown.test.tsx`

### Implementation for User Story 4

- [X] T032 [US4] Ensure `GuestService` / `AuthGuard` atomically lock expired guests on request and write the GCS revocation tombstone `guest-gate/revoked/<uid>.json` (best-effort non-blocking on GCS error while DB lockout stays authoritative) and wire expired-guest cleanup sweep into `IdleCheckService` (`FR-GA-02`, `D32`) in `apps/api/src/guest/guest.service.ts`, `apps/api/src/auth/auth.guard.ts`, and `apps/api/src/guest/idle-check.service.ts` (T030 green)
- [X] T033 [US4] Implement `<GuestCountdownBadge />` and `<GuestExpiredScreen />`, mount countdown in `HomePage` and `WorkspaceHeader`, and wire `401 GuestSessionExpired` interception in `SessionProvider` + `ApiClient` (`FR-GA-02`, `FR-GA-06`) in `apps/web/src/features/guest/guest-countdown-badge.tsx`, `apps/web/src/features/guest/guest-expired-screen.tsx`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/features/home/home-page.tsx`, and `apps/web/src/features/workspace/workspace-header.tsx` (T031 green)

**Checkpoint**: User Story 4 enforces expiry countdown, immediate termination, permanent lockout, and data preservation.

---

## Phase 7: User Story 5 - Restricted Guest Account Surface & Normal Workspace Persistence (Priority: P2)

**Goal**: Guests have zero visibility into or access to account settings, email, username, internal user ID, or sign-out/sign-in controls, while normal notebook creation and workspace work persist linked to their isolated guest account (`FR-GA-06`, `FR-WM-01`, `FR-WM-04`, `FR-UI-01`).

**Independent Test**: Verify server rejects `GET/PATCH /api/preferences` for guests (`403 GuestAccountRestricted`), verify zero account identity or settings UI renders in `HomePage` and `WorkspaceHeader` for guests, verify guest notebooks persist across reloads, and verify cross-user isolation against an owner's notebook (`FR-WM-04`).

### Tests for User Story 5 (MANDATORY, test-first — `CC-02`) ⚠️

- [X] T034 [P] [US5] Write API integration tests (Red) verifying `GET/PATCH /api/preferences` return `403 GuestAccountRestricted` for guest sessions while continuing to work for owners, guest notebook CRUD persists normally linked to `guest_user_id`, and cross-account access to an owner's notebook returns `403`/`404` (`FR-GA-06`, `FR-WM-01`, `FR-WM-04`, `NFR-SEC-02`) in `apps/api/test/guest/guest-isolation.integration.test.ts`
- [X] T035 [P] [US5] Write frontend jsdom tests (Red) verifying `HomePage` and `WorkspaceHeader` render zero `<SettingsMenu />`, zero `[data-testid="user-profile"]`, zero guest email/username/ID, and zero Sign-out controls for guest sessions while rendering `<GuestCountdownBadge />` and `<GuestQuotaBanner />` (and keeping owner UI unchanged) (`FR-GA-06`, `FR-UI-01`, `SC-006`) in `apps/web/test/guest-surface.test.tsx`

### Implementation for User Story 5

- [X] T036 [P] [US5] Decorate `GET /api/preferences` and `PATCH /api/preferences` with `@OwnerOnly()` in `PreferencesController` (keeping notebook-level language preferences accessible for workspace usage if needed, or per-user account settings strictly owner-only) (`FR-GA-06`, `FR-WM-04`) in `apps/api/src/preferences/preferences.controller.ts` (T034 green)
- [X] T037 [US5] Hide `<SettingsMenu />` and `[data-testid="user-profile"]` (email, displayName, Sign out) across `WorkspaceHeader` and `HomePage` when `accountKind === "guest"`, and prevent guest sessions from navigating to owner sign-in routes (`FR-GA-06`, `FR-UI-01`) in `apps/web/src/features/workspace/workspace-header.tsx`, `apps/web/src/features/home/home-page.tsx`, and `apps/web/src/components/app-gate.tsx` (T035 green)

**Checkpoint**: User Story 5 passes all backend isolation and frontend restricted-surface tests independently.

---

## Phase 8: Owner CLI, OpenTofu Infrastructure, E2E Verification & Final Gates

**Purpose**: Deliver owner CLI (`scripts/guest-admin.mjs`), OpenTofu IaC (`infra/`), full desktop + mobile Playwright E2E journeys, regression checks, `CC-01` flow-back synchronization, and `CC-09` architecture verification.

### Tests (write first, observe Red — `CC-02`)

- [X] T038 [P] Write Node script tests (Red) for `scripts/guest-admin.mjs` (`create` atomic DB + GCS manifest write + one-time URL output without storing plaintext code, `list` usage output, `revoke` DB lock + GCS tombstone write) and register in `test:scripts` in `package.json` (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `contracts/guest-cli.md`) in `scripts/test/guest-admin.test.mjs` and `package.json`
- [X] T039 [P] Write mocked OpenTofu tests (Red) verifying `guest_access_enabled = true` with empty `guest_contact_email` fails plan, `everlast_<env>_sql_lifecycle` grants ONLY `cloudsql.instances.get` and `cloudsql.instances.update` to `api-sa` (0 new roles to `web-sa`), `guest-session-secret` is created in `europe-west4` with `api-sa` accessor only, `guest_access_enabled = false` adds zero SQL lifecycle IAM bindings, and `DEV-10` still rejects `full` on `staging`/`prod` (`FR-GA-04`, `FR-GA-06`, `D3`, `D29`, `D32`, `CC-07`, `CC-08`) in `infra/modules/compute/tests/guest_access.tftest.hcl`, `infra/modules/iam_identity/tests/guest_access.tftest.hcl`, and `infra/modules/storage_secrets/tests/guest_access.tftest.hcl`
- [X] T040 [P] Write Playwright E2E spec (Red) exercising full desktop & mobile guest lifecycle: `/invite/<code>` URL stripping → `"Starting demo environment…"` wake screen → Welcome & Disclaimer gate (checkbox required) → workspace with hidden settings/profile, live countdown badge, notebook creation + reload persistence, grounded chat with citation, `429 GuestQuotaExceeded` banner + contact email + continued read access, and expiry transition to `<GuestExpiredScreen />` with contact email (`FR-GA-01..06`, `SC-001`–`SC-006`) in `apps/web/test/e2e/guest-invitation.spec.ts`

### Implementation

- [X] T041 [P] Implement owner administrative CLI `scripts/guest-admin.mjs` (`create`, `list`, `revoke`) per `contracts/guest-cli.md` using `@everlast-lm/db` and `@everlast-lm/cloud` public exports (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `D32`, `CC-09`) in `scripts/guest-admin.mjs` (T038 green)
- [X] T042 [P] Implement OpenTofu IaC changes per `contracts/infrastructure.md`: variables (`guest_access_enabled`, `guest_contact_email`, `guest_idle_pause_minutes`), custom IAM role `everlast_<env>_sql_lifecycle`, Secret Manager `guest-session-secret`, Cloud SQL `lifecycle { ignore_changes = [settings[0].activation_policy] }`, `everlast-api` & `everlast-web` env wiring and fail-closed preconditions (`FR-GA-04`, `FR-GA-06`, `D3`, `D32`, `CC-07`, `CC-08`) in `infra/modules/iam_identity/{main,variables}.tf`, `infra/modules/storage_secrets/{main,variables,outputs}.tf`, `infra/modules/database/main.tf`, `infra/modules/compute/{main,variables}.tf`, `infra/stacks/v1_foundation/{main,variables}.tf`, and `infra/environments/{dev,staging,prod}/{main,variables,opentofu.auto.tfvars.example}` (T039 green)
- [X] T043 Verify `apps/web/test/e2e/guest-invitation.spec.ts` passes (`Green`) across desktop & mobile viewports (`FR-GA-01..06`, `SC-001`–`SC-006`)

### Polish, Verification & Flow-Back (`CC-01`..`CC-09`)

- [X] T044 Run full verification & regression gates: `pnpm lint`, `pnpm typecheck`, `pnpm db:types:check`, `pnpm type-proofs`, `pnpm test:unit`, `pnpm test:unit-full`, `pnpm test:web`, `pnpm test:scripts`, `pnpm test:integration`, `pnpm eval:deterministic`, `pnpm test:e2e`, `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts`, `pnpm check:kpi-sanity`, `node scripts/check-spec-integrity.mjs`, and `pnpm infra:fmt:check && pnpm infra:validate` + `tofu test` (`SC-007`, `Gate v4.5` #1, `CC-01`..`CC-09`)
- [X] T045 Record final `CC-09` boundary recheck evidence, test results, and any implementation flow-back updates in `specs/022-guest-invitation-access/plan.md`, `specs/022-guest-invitation-access/spec.md`, `spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md`, `docs/solution-architecture.md` (`D32`), and `specs/022-guest-invitation-access/validation.md` (`CC-01`, `CC-09`)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup, T001–T004)**: No blockers; fixes shared Zod contracts, error codes, `GuestQuotaGate` port, and telemetry masking.
- **Phase 2 (Foundational, T005–T011)**: Depends on Phase 1; blocks all User Stories (Phase 3–7).
- **Phase 3 (US1, T012–T015)**: Depends on Phase 2 — delivers MVP invitation redemption & mandatory disclaimer gate.
- **Phase 4 (US2, T016–T022)**: Depends on Phase 2 (and integrates with US1's `/invite` route & `GuestModule`).
- **Phase 5 (US3, T023–T029)**: Depends on Phase 2 (can run in parallel with US2 on backend quota/worker paths; integrates with US1/US2 `SessionProvider`).
- **Phase 6 (US4, T030–T033)**: Depends on Phase 2 & US1/US2 (`GuestService` + GCS tombstones + `SessionProvider`).
- **Phase 7 (US5, T034–T037)**: Depends on Phase 2 & US1 (`AuthGuard` `@OwnerOnly()` + `WorkspaceHeader` / `HomePage`).
- **Phase 8 (CLI, IaC, E2E & Gates, T038–T045)**: T038/T041 (CLI) and T039/T042 (OpenTofu) can run after Phase 2 + T019; T040/T043 (E2E) and T044–T045 run after Phases 3–7 complete.

### Parallel Opportunities (`[P]`)

- Phase 1: T001 & T002 (Red tests), then T003 & T004 (contracts vs. telemetry).
- Phase 2: T005 & T006 (DB integration tests vs. token/config unit tests); T010 parallel with T007–T009.
- Within every User Story: `[P]` test tasks (API integration + web jsdom + cloud/worker tests) can be authored in parallel before implementation.
- Phase 8: T038/T041 (`scripts/guest-admin.mjs`) and T039/T042 (`infra/`) are fully disjoint and parallel-safe.

## Architecture Task Coverage (mandatory; CC-09)

- **Behavior preservation**: T005, T009, T023, T024, T030, T034, T044 verify existing owner auth, `FR-WM-04` isolation, `C-02` `(source_id, revision)` snapshots, `C-03` Studio lifecycle, `D13` citation validation, `D16` single-API restart sweeps, and `NFR-EVAL-02`/`04` remain intact.
- **Boundary & export ownership**: Every new export maps 1:1 to `plan.md`'s `Architecture Boundary Evidence` table (`@everlast-lm/contracts` `.`, `@everlast-lm/db` `.` & `./testing`, `@everlast-lm/cloud` `.`, `@everlast-lm/telemetry` `.`). `@everlast-lm/web` adds zero non-contract dependencies (`browser-safe` enforced in T044).
- **Automated & manual verification**: T044 runs `pnpm test:architecture`, `pnpm check:architecture`, and `pnpm check:architecture-artifacts`; T045 records the separate manual `CC-09` workflow-ownership recheck on the final diff. No legacy exceptions are used or added.

---

## Phase 9: Convergence

- [X] T046 Enforce `GuestQuotaGate` pre-check before outbound `embedder.embed` calls in `GroundedTurnService.publish` (mindmap drilldown / learning explain) and `NotesAssistantService.run` (comparison retrieval) and wrap `model.correctCode` inside `runWithGuestAiContext` in `apps/api/src/chat/execution/compute-turn.ts` with integration tests proving 0 outbound embedding/correction calls after quota exhaustion per FR-020, FR-022, FR-023, SC-005 (partial)
- [X] T047 Enforce per-guest source slot, byte, word, and embedding AI quota limits in `NoteSourceService` and `createPostgresNoteSources` (`packages/notes/src/note-sources.ts`, `apps/api/src/notes/notes.module.ts`, `apps/api/src/notes/note-source.service.ts`) with integration tests proving note-to-source conversion obeys guest caps and makes 0 embedding calls when exhausted per FR-020, FR-021, FR-023, SC-005 (partial)
- [X] T048 Display server-synced remaining demo time alongside granted session duration and usage-limit notice on `<GuestDisclaimerScreen />` (`apps/web/src/features/guest/guest-disclaimer-screen.tsx`, `apps/web/src/components/app-gate.tsx`, `apps/web/src/lib/auth/session.tsx`) with jsdom test coverage per FR-011 (partial)

## Phase 10: Standalone owner CLI

- [X] T049 [022-guest-invitation-access] Characterize the CLI in a child process with isolated PostgreSQL and local object storage. Cover help, output, exit status, failed manifest publication and retryable revocation (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `CC-02`). Scope: `apps/guest-admin/test/guest-admin.test.mjs` and the existing integration job.
- [X] T050 [022-guest-invitation-access] Move the CLI into a Nest application context with module-local repository and storage ports, preserving the existing command as a compatibility entry point (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `D32`, `CC-09`). Scope: `apps/guest-admin`, `scripts/guest-admin.mjs`, and workspace manifests.
- [X] T051 [022-guest-invitation-access] Review the CLI's dependency boundaries and the API image inputs, run spec and architecture checks and verify GitHub CI (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`, `CC-09`). Record evidence in `validation.md`.
- [X] T052 [022-guest-invitation-access] Stop the CLI from applying migrations: with pending migrations every database command exits `1`, names them and leaves the database unchanged (`FR-GA-01`, `FR-GA-02`, `D32`, `CC-02`, `CC-09`). Scope: `packages/db/src/migrate.ts`, `apps/guest-admin`, and the CLI contract.

## Phase 11: Findings from the deployment runbook (2026-12-30)

- [X] T053 [022-guest-invitation-access] Mount `GUEST_SESSION_SECRET` on `everlast-api` only. The worker mounted it without the right to read it (`FR-GA-04`, `NFR-SEC-01`, `D32`, `CC-02`). Scope: `infra/modules/compute/main.tf`, `infra/modules/compute/tests/guest_access.tftest.hcl`.
- [X] T054 [022-guest-invitation-access] Start a paused environment for the owner's sign-in and repeat the refused request once (FR-019, `FR-GA-04`, `D32`, `CC-02`, `CC-09`). Scope: `apps/web/src/lib/api/client.ts`, `apps/web/src/lib/auth/{session.tsx,token-account.ts}`, `apps/web/test/owner-wake.test.tsx`, `apps/api/test/guest/guest-wake-idle.integration.test.ts`.
- [X] T055 [022-guest-invitation-access] Report the environment as ready only when the database can be used, keep answering `starting` through the restart that Cloud SQL makes, and schedule one idle check per start (FR-018, FR-019, `FR-GA-04`, `D32`, `CC-02`, `CC-09`). Found in step 2 of the smoke check on `dev`. Scope: `packages/db/src/transaction.ts`, `apps/api/src/database/database-lifecycle.ts`, `apps/api/src/guest/wake.service.ts`, `apps/api/test/guest/database-start.integration.test.ts`, `apps/web/src/features/guest/guest-wake-screen.tsx`, `apps/web/test/guest-wake.test.tsx`.

## Phase 12: Wake-up explanation

- [X] T056 [022-guest-invitation-access] Extend `apps/web/test/guest-wake.test.tsx` first to assert the Cloud SQL limitation and availability-cost explanation during startup and its absence for custom messages. Add the explanation below the existing estimate in `apps/web/src/features/guest/guest-wake-screen.tsx` and recheck the owner flow (`FR-018`, `FR-GA-04`, `CC-02`, `CC-09`).
