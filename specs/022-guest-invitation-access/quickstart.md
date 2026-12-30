# Quickstart & Validation Guide: Guest Invitation & Demo Access (Package 4.5.8)

**Traceability**: `FR-GA-01..06`, `SC-001`–`SC-007`, `D24`/`DEV-07`, `D32`.

Every automated test runs locally against local PostgreSQL, deterministic model doubles, and an in-memory/fake `SqlInstanceController` + `ObjectStorage` double at **$0 cloud cost**.

---

## 1. Prerequisites

- Node.js 26 and `pnpm` installed; dependencies installed (`pnpm install`).
- Local PostgreSQL 16+ with `pgvector` running (same setup as existing `pnpm test:integration`).
- Environment variables for local test runs: `DATABASE_URL`, `GUEST_ACCESS_ENABLED=true`, `GUEST_CONTACT_EMAIL=demo-owner@example.com`, `GUEST_SESSION_SECRET=<synthetic-local-test-secret>`.

---

## 2. Automated Verification Suites (Local, `$0`)

Run these suites once implemented (each corresponds to the spec's `SC-001`–`SC-007` and `CC-02` Red → Green tests):

1. **Contract & Schema Validation (`packages/contracts`, `packages/db`)**:
   - `pnpm --filter @everlast-lm/contracts test` — validates guest DTOs, error codes, and `GuestQuotaGate` schemas.
   - `pnpm --filter @everlast-lm/db test` — validates migration `0002_guest_access.sql`, single-use redemption race (1 winner / N−1 rejected), permanent lockout preserving guest notebooks (`SC-003`), `C-02` `verifyScopeSnapshot` blocking locked/expired guests, and atomic `SELECT ... FOR UPDATE` quota reservation/settlement/release under concurrency (`SC-005`).
   - `pnpm db:types:check` — verifies Kysely generated types stay in sync with `0002_guest_access.sql` (`FR-PL-03`).

2. **Backend Integration Suites (`apps/api`, `apps/worker`)**:
   - `pnpm --filter @everlast-lm/api test` — verifies:
     - Lazy DB boot while `SqlInstanceController` starts in `paused`: 0 start calls on invalid/expired/unknown codes, 1 idempotent start on concurrent valid codes, transition to `ready`, and seamless re-wake for active returning guest (`SC-004`).
     - Idle auto-pause: `POST /internal/idle-check` rejects unauthenticated callers, reschedules while active/jobs in flight, and pauses DB after 30 min idle (`SC-004`).
     - Disclaimer gate: 100 % of workspace routes return `403 DisclaimerRequired` while `disclaimer_accepted = false`; persisted acceptance unlocks workspace (`SC-001`).
     - Per-guest LLM & workspace quotas: prompt > 2,000 code points → `422 GuestPromptTooLong`; `maxOutputTokens = 2,048` forwarded; exhaustion across chat, Source Guide, overview, follow-ups, notes AI, Studio, and worker ingestion → `429 GuestQuotaExceeded` with 0 model calls; read-only access preserved (`SC-005`).
     - Telemetry redaction: 0 raw activation codes or `everlast_gst_v1.*` tokens in logs, spans, or metrics in both `redacted` and `full` modes (`SC-002`).
   - `pnpm --filter @everlast-lm/worker test` — verifies worker ingestion/Studio jobs respect guest source byte/word limits, deduct guest AI quota, and abort publication when a guest account expires or is locked (`SC-003`, `SC-005`).

3. **Playwright E2E Browser Journeys (`apps/web`)**:
   - `pnpm --filter @everlast-lm/web test:e2e` (guest spec) — verifies across desktop & mobile viewports:
     - `/invite/<code>` immediately strips code from URL, renders `"Starting demo environment…"` while paused, transitions into Welcome & Disclaimer screen, requires checkbox acceptance, and enters workspace (`SC-001`, `SC-004`).
     - Workspace hides `<SettingsMenu />` and user email/profile/Sign-out controls, shows live `<GuestCountdownBadge />` (including `< 1 h` warning style), persists created notebooks across reloads, shows `<GuestQuotaBanner />` on `429 GuestQuotaExceeded`, transitions to `<GuestExpiredScreen />` on expiry, and displays `mailto:` owner contact email on all 5 guest surfaces (`SC-006`).

4. **Governance, Architecture & Infrastructure Gates**:
   - `pnpm lint` (runs `check-spec-integrity.mjs`, `typecheck`, `test:architecture`, `check:architecture`, `check:architecture-artifacts`, and telemetry literal checks).
   - `pnpm check:kpi-sanity` (verifies 0 hobby-tier KPI failures, `D24`).
   - `tofu test` in `infra/modules/{compute,iam_identity,storage_secrets,database}` (verifies fail-closed `guest_contact_email`, minimal `sql_lifecycle` IAM, and unchanged `DEV-10` `staging`/`prod` guard).

---

## 3. Manual Owner Smoke Check on `dev` (After Owner `tofu apply`)

> The [v4.7 deployment runbook](../../docs/deploy-v4.7-guest-access.md) replaces these steps with the complete sequence, including the secret, the migrations and the way back.

1. Provision a 1-hour test guest via CLI:
   `node scripts/guest-admin.mjs create --label "smoke-test" --hours 1 --max-requests 5 --web-origin "https://<dev-web-origin>"`
2. Pause Cloud SQL via `node scripts/infra-ops.mjs pause dev`.
3. Open an invalid link `https://<dev-web-origin>/invite/invalid-code-test` → confirm immediate invalid-invitation screen with contact email and Cloud SQL remains `NEVER` (`gcloud sql instances describe everlast-dev-pg --format="value(settings.activationPolicy)"`).
4. Open the printed valid link in an incognito browser → confirm `"Starting demo environment…"` → automatic transition to Welcome & Disclaimer → accept disclaimer → create notebook, ask grounded question, hit 5-request limit → confirm quota banner + contact email + continued read access.
5. Wait > 30 min idle → confirm Cloud SQL automatically returns to `NEVER`; reload browser within the 1-hour window → confirm seamless re-wake; revoke via `node scripts/guest-admin.mjs revoke <guest-id>` → confirm immediate lockout while created notebook remains in PostgreSQL.
