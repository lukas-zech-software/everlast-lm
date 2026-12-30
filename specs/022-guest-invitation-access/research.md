# Phase 0 Research: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md) | **Decision**: `D32` in [`docs/solution-architecture.md`](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)

Every architectural and ownership question raised in `spec.md` (`CC-09` unresolved ownership questions #1–#4) was resolved against the live codebase (`apps/api`, `apps/web`, `apps/worker`, `packages/*`, `infra/*`, `scripts/architecture/rules/*`).

---

## R1 — Pre-Wake Invitation Validation & On-Demand Cloud SQL Startup (`FR-GA-04`, `D4`, `CC-08`, `CC-09`)

- **Decision**: Add an opt-in **lazy database lifecycle** (`DatabaseLifecycle`) to `apps/api` when `GUEST_ACCESS_ENABLED=true`, paired with a private **`guest-gate/` prefix in the existing GCS workspace bucket** (`europe-west4`) and a **`SqlInstanceController` port** backed by the already-enabled `sqladmin.googleapis.com` API.
- **How it works**:
  1. Today `apps/api/src/database/database.module.ts` calls `openMigratedPool()` (running `runMigrations(pool)`) eagerly before `app.listen()`, so `everlast-api` crashes on cold start whenever Cloud SQL has `activation_policy = NEVER`.
  2. With `DatabaseLifecycle` in lazy mode, `everlast-api` starts and listens in ~1–2 s even when Cloud SQL is paused (`state = "paused"`). All standard workspace routes return `503 ServiceUnavailable` (with `details.environment_state = "paused" | "starting"`) until the DB is ready; `GET /healthz` stays `200`, `GET /guest/config` stays `200`, and `POST /guest/wake` handles pre-wake validation.
  3. **Pre-wake validation (zero DB connection)**:
     - *New invitation code*: `POST /guest/wake` hashes the submitted code (`SHA-256`) and reads `guest-gate/invitations/<sha256>.json` from GCS (`{ invitation_id, guest_user_id, invite_expires_at, status }`). Missing, non-`pending`, or expired manifests are rejected immediately (`403 GuestInvitationInvalid`) with **zero** Cloud SQL Admin API calls.
     - *Returning active guest session*: `POST /guest/wake` verifies the HMAC-SHA256 signature and `exp` of the bearer `everlast_gst_v1.*` token in memory, then checks GCS for absence of a revocation tombstone `guest-gate/revoked/<guest_user_id>.json`. Invalid, expired, or revoked tokens are rejected (`401 GuestSessionExpired`) with **zero** Cloud SQL calls.
     - *Owner convenience*: A cryptographically verified Identity Platform owner ID token (`TOKEN_VERIFIER`, using Google's public certs without DB access) may also wake the paused environment cleanly.
  4. **Idempotent startup**: On valid pre-wake authorization, `SqlInstanceController` (guarded by an in-process single-flight lock + Cloud SQL `state` inspection) calls `instances.patch` (`settings.activationPolicy = "ALWAYS"`) only when `activationPolicy !== "ALWAYS"` and not already `PENDING_UPDATE`. **Corrected 2026-12-30 (`T055`)**: Cloud SQL reports `RUNNABLE` + `ALWAYS` within seconds of the patch, but PostgreSQL accepted connections only about three minutes later and then restarted once, 8 to 18 seconds after its first start. `DatabaseLifecycle.tryReady()` therefore opens a new connection and requires 30 seconds of server uptime; until then `POST /guest/wake` answers `202`. After that, `DatabaseLifecycle.ensureReady()` lazily opens the `pg` pool, runs `runMigrations(pool)` and all `D16` restart sweeps once, marks state `ready`, and arms the idle auto-pause Cloud Task (R2).
- **Rationale**:
  - Preserves `@everlast-lm/web`'s `browser-safe` rule (`scripts/architecture/rules/browser-safe.mjs`) and `D26`/`FR-PL-02` (`everlast-web-sa` keeps zero database/secret/GCS IAM roles).
  - Adds **zero new Cloud Run services**, **zero new datastores**, and **zero fixed idle cost** (`D1`, `D4`, `CC-08`): `everlast-api` stays at `min_instance_count = 0`, `api_max_instances = 1` (`D16`), and GCS storage for tiny JSON manifests is negligible (~$0.00/month).
  - Keeps `sqladmin.googleapis.com` (already in `infra/modules/project_services/main.tf`).
- **Alternatives considered**:
  - *Next.js Route Handler in `apps/web`*: Rejected — violates `browser-safe` architecture rule and would require granting `everlast-web-sa` GCS, Secret Manager, and Cloud SQL Admin IAM permissions.
  - *Dedicated Cloud Run "wake gate" microservice*: Rejected — adds a new deployable service, image, CI build, and CORS origin when `everlast-api` already scales to zero.
  - *Firestore or Memorystore for pre-wake state*: Rejected — violates `D1`/`D4` (no extra datastore or fixed idle cost).

---

## R2 — Automatic 30-Minute Idle Auto-Pause via Cloud Tasks (`FR-GA-04`, Q3 → A, `D4`, `CC-08`)

- **Decision**: Use **Cloud Tasks** (already enabled in `infra/modules/project_services/main.tf`, 1M free operations/month, existing `tasks_invoker` OIDC service account) to schedule a delayed self-check `POST /internal/idle-check` on `everlast-api`, combined with a throttled GCS activity watermark (`guest-gate/activity/last-active.json`, written at most once per 60 s on authenticated traffic or worker jobs).
- **How it works**:
  1. Whenever `everlast-api` wakes Cloud SQL or transitions to `ready`, it schedules one Cloud Task targeting `POST ${PUBLIC_BASE_URL}/internal/idle-check` with `scheduleTime = now + idle_pause_minutes` (default `30 min`, configurable via `GUEST_IDLE_PAUSE_MINUTES`).
  2. `POST /internal/idle-check` verifies the Google OIDC bearer token from Cloud Tasks (`iss = https://accounts.google.com`, `aud = ${PUBLIC_BASE_URL}/internal/idle-check`, `email === CLOUD_TASKS_INVOKER_SA_EMAIL`, `email_verified === true`; in local tests, an explicit dev-mode verifier port override). Because `everlast-api` has public ingress, unauthenticated callers cannot trigger or spoof idle checks.
  3. On invocation:
     - If Cloud SQL is already `NEVER` → return `200 { action: "already_paused" }` in < 50 ms without connecting to PostgreSQL.
     - Read `last_activity_at` (max of in-memory timestamp, GCS watermark, and DB active jobs check) and check `ActiveGenerations` + `jobs` table (`status IN ('queued', 'running')`).
     - If active work exists or `now - last_activity_at < idle_pause_minutes` → schedule one follow-up Cloud Task at `last_activity_at + idle_pause_minutes + 60s` and return `200 { action: "rescheduled" }`.
     - If idle ≥ `idle_pause_minutes` and zero active jobs → lock any expired guest accounts (`expires_at <= now`), cleanly close the local PG pool (`DatabaseLifecycle.suspend()`), patch Cloud SQL `activationPolicy = "NEVER"`, and return `200 { action: "paused" }`.
  4. **OpenTofu drift protection**: Add `lifecycle { ignore_changes = [settings[0].activation_policy] }` on `google_sql_database_instance.postgres` in `infra/modules/database/main.tf` so `tofu apply` never overrides live pause/resume state.
- **Rationale**:
  - **Zero new GCP APIs** required (unlike Cloud Scheduler, which would require enabling `cloudscheduler.googleapis.com` and owner API approval).
  - **Zero idle invocations while paused** (unlike a 10-minute cron that wakes Cloud Run 144 times/day even when unused for weeks).
  - Survives Cloud Run's ~15-minute idle container scale-down, unlike an in-process `setTimeout(30 min)` which would be killed before firing.
- **Alternatives considered**:
  - *In-process `setTimeout` inside `everlast-api`*: Rejected — Cloud Run scales `min_instance_count = 0` instances down after ~15 min of zero HTTP traffic, silently cancelling a 30-min timer.
  - *Cloud Scheduler every 10 min*: Rejected — requires enabling a new GCP API (`cloudscheduler.googleapis.com`) and wakes `everlast-api` continuously while paused.

---

## R3 — Guest Identity, Single-Use Redemption & Session Token Architecture (`FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `D22`)

- **Decision**:
  - Represent guest accounts directly in the existing `users` table (`account_type = 'guest'`, `issuer = 'everlast:guest'`, `subject = 'guest:<uuid>'`, `email = NULL`, plus `guest_status`, `guest_expires_at`, `disclaimer_accepted`, `disclaimer_accepted_at`, `disclaimer_version`) so every existing table, `FR-WM-04` ownership check, `C-02` scope guard, and `NFR-OBS-04` usage metric works seamlessly with zero schema duplication.
  - Do NOT create Firebase / Identity Platform accounts for guests — preserves `D22`/`DEV-06` (`disabled_user_signup = true`) and eliminates any guest email/password surface.
  - Issue HMAC-SHA256-signed **Guest Session Tokens** (`everlast_gst_v1.<base64url_payload>.<base64url_sig>`, signed with `GUEST_SESSION_SECRET` mounted from Secret Manager; payload `{ sid, uid, iat, exp }` where `exp = guest_expires_at`) returned by `POST /guest/redeem` and transmitted by `apps/web` as `Authorization: Bearer <token>` (same cross-origin auth pattern as existing owner tokens under `D26`, avoiding third-party cookie blocking between `everlast-web` and `everlast-api`).
  - **Dual-mode `AuthGuard` + server-side gates**:
    - Tokens with prefix `everlast_gst_v1.` route to `GuestSessionVerifier` (HMAC verification + DB check against `users` & `guest_sessions`):
      1. Expired (`guest_expires_at <= now`) or `guest_status === 'locked'` or session revoked → atomically lock account, invalidate invitation & sessions, write GCS revocation tombstone, reject with `401 GuestSessionExpired`.
      2. `!disclaimer_accepted` on any route not marked `@AllowBeforeDisclaimer()` → reject with `403 DisclaimerRequired`.
      3. Route marked `@OwnerOnly()` (such as `GET/PATCH /api/preferences`) → reject with `403 GuestAccountRestricted`.
    - All other bearer tokens route unchanged to `TOKEN_VERIFIER` (Identity Platform RS256 / local dev issuer) with `accountType = "owner"`.
  - **C-02 / Worker lockout fencing**: Extend `requireOwnedNotebook` in `packages/db/src/notebooks.ts` (called by `captureScopeSnapshot` and `verifyScopeSnapshot` in `packages/db/src/scope-guard.ts`) to require that the notebook's owner is either an `owner` account OR an `active`, non-expired `guest` account. Because every chat read, inspector read, Source Guide, Studio worker, and publication fence runs `verifyScopeSnapshot`, expired or revoked guests are immediately blocked from reading chunks or publishing in-flight jobs (`FR-GA-02`, `C-02`, `C-03`).
- **Rationale**: Reuses existing cross-origin `Bearer` architecture (`D26`), preserves `FR-WM-04` and `C-02` invariants at one central point, and supports pre-wake signature validation without DB access.
- **Alternatives considered**:
  - *HTTP-only session cookie*: Rejected — `everlast-web` and `everlast-api` are separate origins (`D26`), where cross-site cookies fail in Safari/Firefox/strict Chrome profiles (same finding that drove Drive OAuth tickets in `D26`).
  - *Creating Firebase Custom Tokens for guests*: Rejected — requires enabling Firebase custom-token signing IAM and mixes guest demo accounts into the corporate Identity Platform directory (`D6`/`D22`).

---

## R4 — Atomic Per-Guest LLM & Resource Quota Enforcement (`FR-GA-05`, Q1 → A, `FR-WM-07`, `CC-09`)

- **Decision**:
  - Store per-guest quota configuration and atomic cumulative ledger in PostgreSQL (`guest_quota_ledgers` + `guest_quota_reservations`) owned by `packages/db/src/guest/guest-quota-repository.ts` using `SELECT ... FOR UPDATE` transactions.
  - Define the explicit `GuestQuotaGate` port interface in `packages/contracts` (or `packages/cloud` / `packages/db` — specifically `GuestQuotaGate` interface in `packages/contracts/src/guest.ts` so `packages/cloud`, `packages/studio`, `apps/api`, and `apps/worker` can all type against it with **zero new workspace packages and zero dependency cycles**!).
  - **Reservation lifecycle**:
    1. *Pre-call check & atomic reserve*: Inside a transaction locking the guest's `guest_quota_ledgers` row, verify guest is `active` & unexpired, `requests_used + active_reservations < max_requests`, and `tokens_used < max_tokens`; insert a `guest_quota_reservations` row (`status = 'reserved'`) and increment `active_reservations += 1`. Return `{ reservationId, maxOutputTokens }`.
    2. *Model cap enforcement*: Pass `maxOutputTokens` (default `2,048`) to every guest Gemini generation call (`AdkGenerateContentConfig.maxOutputTokens` in `apps/api/src/chat/model.ts`, `GenerateContentConfig.maxOutputTokens` in `packages/cloud/src/structured-generation.ts`, `packages/cloud/src/topic-emoji.ts`, `packages/studio/src/reports/vertex-model.ts`).
    3. *Post-call settlement*: Atomically mark reservation `settled`, `active_reservations -= 1`, `requests_used += 1`, `tokens_used += (inputTokens + outputTokens)`.
    4. *Upstream error / cancellation before model output*: Atomically mark reservation `released`, `active_reservations -= 1` (no permanent burn of unused budget).
    5. *Restart sweep (`D16`)*: On API startup, release any stale `'reserved'` reservations older than startup so a crashed API instance cannot leak reserved slots.
  - **Complete AI call-site coverage** (every production AI caller identified in codebase audit):
    1. `apps/api/src/chat/chat.service.ts` (Chat turns, Note Assistant prepared turns, Query embeddings, Code Execution correction retries): prompt length check (`≤ max_prompt_chars`, default 2,000 trimmed Unicode code points → `422 GuestPromptTooLong`), atomic reserve before embedding/generation, `maxOutputTokens` forwarded, actual token settlement.
    2. `apps/api/src/chat-control/{overview,follow-ups}.service.ts`: reserve/settle via `GuestQuotaGate` (`mode: "background"` — gracefully skips with zero model calls when exhausted so reading existing chat stays clean).
    3. `apps/api/src/source-guides/{source-guides,topic-icon}.service.ts`: reserve/settle via `GuestQuotaGate` (`mode: "background"` for auto-watcher/topic emoji; `mode: "interactive"` returning `429 GuestQuotaExceeded` for explicit on-demand extra-language guide requests).
    4. `apps/api/src/studio/{studio,report-suggestions,learning,mindmap,table,grounded-turn}.service.ts` + `packages/studio/src/runner.ts` + `apps/worker/src/studio/handler.ts`: reserve on Studio job admission / execution, forward `maxOutputTokens`, settle actual model tokens per step, fail job with `GuestQuotaExceeded` if budget is hit mid-job.
    5. `apps/worker/src/ingestion/{pipeline,sync}.ts`: reserve/settle guest quota for OCR/ASR + embeddings, and enforce guest `max_source_bytes` (10,000,000) & `max_source_words` (50,000) alongside `apps/api/src/sources/sources.service.ts`.
    6. `apps/api/src/notebooks/notebooks.service.ts` & `apps/api/src/sources/sources.service.ts`: resolve per-user workspace limits from the guest ledger (`3` notebooks, `5` sources/notebook, `10 MB`, `50,000` words) when `user.accountType === "guest"`, keeping existing `ApiConfig` limits for owners.
- **Rationale**: Locking one row per guest account in PostgreSQL guarantees zero concurrent race bypasses across both `apps/api` and `apps/worker` (`SC-005`), requires zero extra datastores (`D1`/`D4`), and keeps all SQL in `packages/db` (`CC-09`).
- **Alternatives considered**:
  - *In-memory counters in `apps/api`*: Rejected — loses state across restarts/scale-to-zero and cannot account for `apps/worker` embeddings/OCR/Studio calls.
  - *Checking quota only on chat*: Rejected — violates `FR-GA-05` because Studio reports, mindmaps, flashcards, Source Guides, and ingestion embeddings all invoke paid Vertex AI models.

---

## R5 — Telemetry Masking & `DEV-10`/`D29` Compliance (`FR-GA-01`, `FR-GA-03`, `NFR-SEC-01`)

- **Decision**:
  - Extend `packages/telemetry/src/content-mode.ts` (`CREDENTIAL_KEY`, `QUERY_CREDENTIALS`, `CREDENTIAL_TEXT`) to mask:
    - Bare guest session tokens (`everlast_gst_v1.<payload>.<sig>`)
    - Invitation URL path segments (`/invite/<token>`)
    - Credential keys `activation_code`, `invite_code`, `guest_session_token`, `guest_token`
  - Keep `NFR-OBS-02` and `NFR-OBS-04` metrics content-free (`D28`).
  - Under the 2026-12-21 owner amendment to `DEV-10`/`D29`, `dev` may continue running `EVERLAST_TELEMETRY_CONTENT=full` for disclaimer-acknowledged demo guests, while `staging`/`prod` OpenTofu preconditions remain strictly `redacted`.
- **Rationale**: Guarantees 0 raw activation codes or guest session tokens leak into logs, traces, or metrics in either `redacted` or `full` mode (`SC-002`).

---

## R6 — Owner Provisioning & Revocation Tooling (`FR-GA-01`, `FR-GA-02`)

- **Decision**: Provide an owner-only administrative CLI **`scripts/guest-admin.mjs`** (matching the existing `scripts/infra-ops.mjs` FinOps pattern) supporting `create`, `list`, `inspect`, and `revoke` commands against PostgreSQL (`DATABASE_URL` / Cloud SQL Auth Proxy) and GCS (`GCS_WORKSPACE_BUCKET`), plus test helpers in `@everlast-lm/db/testing`.
- **Rationale**: Zero public admin HTTP surface to attack, zero UI maintenance overhead for a single-developer hobby project (`D24`), and atomic DB + GCS pre-wake manifest synchronization in one command.
- **Alternatives considered**:
  - *Admin web dashboard inside `apps/web`*: Rejected — unnecessary UI complexity and expands public web attack surface when only the single owner provisions guests.

---

## R7 — Frontend Guest Lifecycle & Restricted Account Surface (`apps/web`, `FR-GA-01..06`)

- **Decision**:
  - Extend `RuntimeConfig` (`apps/web/src/lib/config/runtime-config.ts`) with optional `guestContactEmail` (validated when guest mode is enabled) AND expose `GET /guest/config` from `apps/api` (`{ enabled, contact_email }`) so all 5 guest screens always have the configured `mailto:` address.
  - Add `/invite/[code]` route (`apps/web/src/app/invite/[code]/page.tsx`) and `/invite` fallback: reads `code`, immediately removes it from browser history via `window.history.replaceState(null, "", "/invite")`, drives the wake → redeem → disclaimer → workspace state machine.
  - Extend `SessionProvider` (`apps/web/src/lib/auth/session.tsx`) with guest session states:
    - `guest-waking` (`<GuestWakeScreen />` polling every 4 s up to 300 s, handles both initial invite wake and mid-session re-wake after 30-min idle auto-pause)
    - `guest-disclaimer` (`<GuestDisclaimerScreen />` with demo overview, session duration/remaining time, usage limits, legal no-liability/no-warranty text, technical-tracking/no-personal-data warning, contact email, explicit checkbox + confirm button)
    - `guest-signed-in` (normal workspace with `<GuestCountdownBadge />`, `<GuestQuotaBanner />`, hidden `<SettingsMenu />` and hidden `user-profile` / Sign-out controls)
    - `guest-expired` (`<GuestExpiredScreen />` with contact email)
    - `guest-invalid` (`<GuestInvalidScreen />` with contact email)
  - Global `ApiClient` error interceptor reacts to `429 GuestQuotaExceeded` (flips quota-exhausted state immediately), `401 GuestSessionExpired` (transitions to `guest-expired` and clears local guest token), `403 DisclaimerRequired` (routes to `guest-disclaimer`), and `503 ServiceUnavailable` with `environment_state: "paused" | "starting"` (triggers seamless re-wake for active guest sessions).
- **Rationale**: Keeps `apps/web` 100 % browser-safe (`CC-09`), relies exclusively on typed `@everlast-lm/contracts` endpoints (`FR-PL-03`), and guarantees zero leakage of guest account identity or settings UI (`SC-006`).

---

## R8 — Hobby-Tier KPI & Gate Verification (`D24`/`DEV-07`, `CC-08`)

- **Decision**: All automated tests run locally at `$0` cloud cost using local PostgreSQL, in-memory/fake `SqlInstanceController` and `ObjectStorage` doubles, deterministic model doubles, and Playwright browser tests. No live Cloud SQL start/stop runs in CI; one manual smoke test on `dev` after owner `tofu apply` verifies real Cloud SQL wake/pause (documented in `quickstart.md`).
- **KPI check**: Wake-up timeout is `300 s` (excluded from warm `NFR-PERF-01` P95 latency per `D17`/`DEV-05`), polling interval is `4 s`, countdown tick is `60 s` (`1 s` in final 5 min), and `pnpm check:kpi-sanity -- --include-specs` has 0 failures / 0 warnings on all Package 4.5.8 artifacts.
