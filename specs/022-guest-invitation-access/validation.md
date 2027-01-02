# Validation Evidence: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Feature**: `specs/022-guest-invitation-access` (`FR-GA-01`–`FR-GA-06`, `D32`, `DEV-10`/`D29`)
**Branch**: `guest_invitation_system_spec` (dedicated Git worktree)
**Date**: 2026-12-21
**Scope**: `$0` local automated verification across contracts, PostgreSQL, cloud/telemetry adapters, API, worker, web UI, owner CLI, OpenTofu IaC, and Playwright E2E (`D24`, `CC-01`..`CC-09`).

## Automated Gate Summary

| Gate / Command | Result | Evidence / Counts |
| :--- | :--- | :--- |
| `pnpm lint` | **PASS** | Spec integrity, architecture fixtures (72/72), architecture boundaries (0 findings / 0 legacy exceptions), architecture artifacts (0 findings), Prettier (`--check`), Astro sync, ESLint (0 errors, 0 warnings), `tsc -b --noEmit` |
| `pnpm typecheck` | **PASS** | 0 TypeScript errors across all workspaces |
| `pnpm db:types:check` | **PASS** | Generated Kysely types (`packages/db/src/generated/db.ts`) current with `0001_baseline.sql` + `0002_guest_access.sql` |
| `pnpm type-proofs` | **PASS** | 13/13 mutation type proofs (`P0`–`P12`) passed |
| `pnpm test:unit` | **PASS** | 66/66 test files, 381/381 tests (includes `packages/contracts/test/guest.test.ts`, `packages/cloud/test/{sql-lifecycle,guest-gate-storage}.test.ts`, `apps/api/test/guest-token-config.test.ts`, `packages/telemetry/test/{content-mode,gcp-services,generated,host-coverage}.test.ts`) |
| `pnpm test:unit-full` | **PASS** | 6/6 test files, 21/21 tests (includes `packages/telemetry/test/guest-masking.full.test.ts` verifying raw invite codes and `everlast_gst_v1.*` tokens stay masked in `full` mode) |
| `pnpm test:web` | **PASS** | 45/45 test files, 200/200 tests (includes `apps/web/test/guest-{onboarding,wake,quota,countdown,surface}.test.tsx`) |
| `pnpm test:scripts` | **PASS** | 100/100 tests (includes `scripts/test/guest-admin.test.mjs` and `FR-021` `platform-cleanup.test.mjs`) |
| `pnpm test:integration` | **PASS** | 184/184 active integration files (1,213 passed; 3 optional cloud-credential suites skipped as expected), including `packages/db/test/guest-access.integration.test.ts`, `packages/studio/test/runner-guest-quota.integration.test.ts`, `apps/worker/test/guest-worker.integration.test.ts`, and all 5 `apps/api/test/guest/*.integration.test.ts` suites |
| `pnpm eval:deterministic` | **PASS** | All deterministic eval suites passed (0 regressions to `NFR-EVAL-01..04`) |
| `pnpm exec playwright test apps/web/test/e2e/guest-invitation.spec.ts --project=chromium` | **PASS** | 2/2 tests passed across desktop (`1440×900`) and mobile (`390×844`) viewports against fresh built `@everlast-lm/api` + standalone `@everlast-lm/web` |
| `pnpm telemetry:check && pnpm telemetry:diff main` | **PASS** | Weaver registry check PASS; backward-compatible additive diff against `main` (`sqladmin` service + `get_instance` / `patch_instance` operations) |
| `pnpm test:architecture` | **PASS** | 72/72 architecture rule tests passed |
| `pnpm check:architecture` | **PASS** | 0 findings; 0 exact legacy exceptions |
| `pnpm check:architecture-artifacts` | **PASS** | 0 findings |
| `pnpm check:kpi-sanity` | **PASS** | 1,644 files scanned: 0 failures, 0 warnings (`D24`) |
| `node scripts/check-spec-integrity.mjs` | **PASS** | 369 Markdown files, 70/70 SRS IDs, 66 Spec Kit artifacts |
| `pnpm infra:fmt:check && pnpm infra:validate` | **PASS** | Formatting & validation passed across `dev`, `staging`, `prod` |
| `tofu test` (`iam_identity`, `storage_secrets`, `compute`, `environments/dev`) | **PASS** | 66/66 OpenTofu tests passed (`9 + 8 + 24 + 25`) |
| Live GCP `dev` apply / `test:cloud:dev` | **UNAVAILABLE** | No live GCP credentials or paid cloud apply executed in this local `$0` session; all IaC & cloud contracts validated via OpenTofu `tofu validate`, `tofu test`, and local HTTP/storage doubles (`D24`) |

## Key Implementation Flow-Back Notes (`CC-01`)

1. **`FR-021` Frontend Environment Isolation**: `apps/web/src/app/layout.tsx` reads only `API_BASE_URL` and `NODE_ENV` from `process.env`; guest demo availability and owner `contact_email` load dynamically from `GET /guest/config` over `API_BASE_URL`, matching `GET /auth/config`.
2. **Telemetry Host Classification (`NFR-OBS-02`, `SC-004`)**: Added `sqladmin` (`get_instance`, `patch_instance`) to `telemetry/registry/everlast.yaml` and regenerated `packages/telemetry/src/generated/enums.ts` via Weaver so `CloudSqlAdminController` (`sqladmin.googleapis.com`) spans never fall back to `other`.
3. **SSE Error Handling**: Extended `apps/web/src/lib/api/client.ts` so `GuestQuotaExceeded`, `GuestSessionExpired`, and `DisclaimerRequired` update guest session state whether delivered as an HTTP JSON error envelope or an in-stream SSE `error` event.
4. **Playwright E2E Directory Alignment**: Placed the guest E2E spec at `apps/web/test/e2e/guest-invitation.spec.ts` matching `playwright.config.ts` (`testDir: "./apps/web/test/e2e"`).

## Convergence Audit (`T046`–`T048`)

- **Pass 1 (`/speckit-converge`)**: Identified 3 partial gaps (`F1` pre-embedding quota check in `GroundedTurnService`/`NotesAssistantService` + code-correction `runWithGuestAiContext`, `F2` note-to-source guest source/byte/word/embedding caps in `packages/notes` + `NoteSourceService`, `F3` remaining time display on `<GuestDisclaimerScreen />` per `FR-011`). Appended `## Phase 9: Convergence` (`T046`–`T048`) to `tasks.md` and completed all 3 tasks via TDD (Red → Green).
- **Pass 2 (`/speckit-converge`)**: **0 findings (`✅ Converged`)** across all 28 FRs (`FR-001`–`FR-028`), 7 SCs (`SC-001`–`SC-007`), 16 Edge Cases, `D32`, `D29`/`DEV-10`, and Constitution `CC-01`–`CC-09`.

## Main integration (2026-12-22)

- **CC-09 manual review (`FR-GA-01..06`)**: The merge keeps the guest schemas in `packages/contracts/src/guest.ts`, their public barrel export, and the five guest endpoint definitions. Studio schemas use the domain modules from `main`. The merge resolution adds no application dependencies and preserves the existing ownership of guest workflows, SQL transactions and quota settlement.
- **CC-09 automated checks (`FR-GA-01..06`)**: All 74 architecture and spec fixtures passed. The dependency and SQL ownership checker and the artifact checker reported zero findings against `main`, with zero legacy exceptions.

## Standalone owner CLI (2026-12-22)

- **CC-09 manual review (`FR-GA-01`, `FR-GA-02`, `FR-GA-05`)**: The CLI transport validates input and owns stdout, stderr and exit status. `GuestAdminService` coordinates invitation publication and revocation through repository and storage ports. Listing is a single owner-authorized repository query. The Nest composition root uses the public DB and cloud entry points, runs migrations and drains its own PostgreSQL pool on context shutdown. The DB repositories still own transaction boundaries. The application opens no HTTP server and does not import the API. No boundary exceptions were added.
- **Process integration**: All three CLI tests passed against an isolated PostgreSQL 16 database and local object storage. Coverage includes the old and new entry points, credential-free help, quota overrides, JSON and table output, failed manifest publication and storage repair on a repeated revocation. The PostgreSQL CI job runs this suite with `TEST_DATABASE_URL` set.
- **API image**: A local build of `apps/api/Dockerfile` succeeded. The resulting image contained the API entry point and excluded both `/app/apps/guest-admin` and `/app/scripts/guest-admin.mjs`.

## Owner CLI schema check (`T052`, 2026-12-22)

- **Behavior (`FR-GA-01`, `FR-GA-02`, `D32`)**: The CLI no longer applies migrations. With pending migrations, `create`, `list` and `revoke` exit `1`, name them and leave the database unchanged. Two process tests cover one missing migration and an empty database. Both failed against the previous code and pass now, along with the three existing tests. This replaces the migration step described in the section above.
- **CC-09 manual review**: The read-only query lives in `packages/db/src/migrate.ts` as the public export `getPendingMigrations`. The CLI's composition root decides to refuse. API and `pnpm db:migrate` behavior is unchanged. `pnpm lint`, including the architecture checks, passed with zero findings and zero legacy exceptions.

## Findings from the deployment runbook (`T053`, `T054`, 2026-12-30)

- **Guest secret (`T053`, `NFR-SEC-01`)**: The worker mounted `GUEST_SESSION_SECRET`, although only the API service account may read it. The new assertion failed before the fix (`2 passed, 1 failed`). Now only `everlast-api` mounts it, and all 24 tests of the compute module pass.
- **Owner's sign-in (`T054`, FR-019, `FR-GA-04`)**: The API already accepted an owner token on `POST /guest/wake`, but the web app never sent one. Six of seven new web tests failed before the fix. They cover the start screen, a restart of the API without losing a draft, one start for several requests, a failed start with retry, an expired sign-in and a single repetition. A security review of the pushed commit then found that the repeated request could run under another account that had signed in meanwhile. The client now compares the account in the token first, and three more tests cover that. The API test for the owner's token passed from the start, because that part was not broken.
- **CC-09 manual review**: The API client detects the refusal and repeats the request. The session provider owns the start, as it does for guests. No new export, dependency, route or SQL.
- **Live check on `dev`**: `UNAVAILABLE`. It is step 10 of the [v4.7 deployment runbook](../../docs/deploy-v4.7-guest-access.md#7-smoke-check).

## Smoke check on `dev` (2026-12-30, images of `635d8247`)

The project owner did the browser steps. A coding agent checked the database, the request log and the guest list. The steps are in the [v4.7 deployment runbook](../../docs/deploy-v4.7-guest-access.md#7-smoke-check).

- **Passed**: step 1 (invalid link refused with `403`, no database start), step 3 (notice, also after a reload, after going back and after opening the link again), step 4 (upload ready after about 18 seconds), steps 5 and 6 (two answers, then the limit; 2 of 2 requests and 19,328 of 200,000 tokens).
- **Passed**: step 7. The database paused by itself at 22:40:20 UTC, 30 minutes after the last request of the guest at 22:10:27. Two idle checks ran at the same moment, so one of them failed with `500` ("another operation was already in progress"). The pause itself was not affected.
- **Failed**: step 2. `POST /guest/wake` answered `200 ready` four seconds after the start command, and `POST /guest/redeem` failed twice with `500`. The third try succeeded 3 minutes 44 seconds after the first.
- **Cause (`T055`, FR-018, `FR-GA-04`)**: Cloud SQL reports `RUNNABLE` + `ALWAYS` long before PostgreSQL accepts connections. The database log shows the first start after 2 minutes 49 seconds and one restart 8 seconds later. Two earlier starts restarted after 15 and 18 seconds.
- **Fix**: the new API tests failed before it (`/guest/wake` answered `500` instead of `202` after a real pause) and pass now. They use a relay that refuses connections, cut an existing connection and check that polling schedules only one idle check. The web test for the waiting time failed before the text was corrected.
- **CC-09 manual review**: the SQL and the classification of connection errors are in `packages/db`, the decision is in the API's database lifecycle, and the route is unchanged. No new dependency or exception.
- **With the fix on `dev`** (images of `3ea325c8`, deployed 2026-12-30 23:49 UTC): a returning guest started the paused database at 00:02:08. `POST /guest/wake` answered `202` for three minutes, 43 times and without an error, while the old version had failed after four seconds. The session of the guest ended at 00:05:12, so the next answer was `401`, and step 8 is **not completed**. The owner's sign-in at 00:09:44 opened the notebooks after one start request, but the database was already running by then.
- **`UNAVAILABLE`**: a complete start from a paused database for a returning guest (step 8) and the owner (step 10), and the lockout at the next click (step 9). They were not run with the corrected version. The project owner first put them off on 2026-12-31 and accepted them without a run on 2027-01-02, for release v4.7.0. Automated tests cover both starts and the lockout after a session has ended. No test covers the whole way from `revoke` to the lockout. Step 2 passed on 2026-12-31, see below.

## Guests of the story on `dev` (2026-12-31 and 2027-01-01, `FR-GA-01`, `FR-GA-03..05`)

The guests are fictional. The owner ran automated tests against `dev`. Each guest used its own invitation. Counted from the usage events and request logs of `dev`,
without reading any content.

| Run (UTC) | Links opened | Notice accepted | Questions answered | Questions failed |
| :-- | --: | --: | --: | --: |
| 02:12 to 02:29 | 5 | 4 | 4 | 0 |
| 14:28 to 14:38 | 5 | 5 | 1 | 5 |
| 22:06 to 22:08 | 5 | 5 | 10 | 0 |
| 23:02 to 23:07, after the deployment of pull request 313 | 5 | 5 | 10 | 0 |
| 1 January, 00:40 to 00:43, same version as the run before | 10 | 10 | 20 | 0 |

- **Refused questions:** 0. **Invalid requests to start:** 2, both answered with `403`. No start of the database followed them.
- **Start from a paused database with an invitation** (step 2 of the smoke check): **passed**. The start began at 02:08:40, `/guest/wake` answered `202` without an error,
  and the link was accepted at 02:12:24.
- **Cause of the failures:** four requests to the AI model hit the limit of 60 seconds, and Google turned one down with `429`
  ([pull request 313](https://github.com/lukas-zech-software/everlast-lm/pull/313)). It raises the limit to 120 seconds and was deployed to `dev` at 22:53 UTC
  (`api` and `worker`, built from `35fd50a0`), so only the fourth and fifth run used it.
- **Duration of an answer:** up to 8 seconds in the third run. In the fourth run 4 to 60 seconds, median 27. In the fifth run 1 to 37 seconds, median 2. The slowest response of the AI model took 59.98 seconds, so
  the trace does not prove that the old limit would have stopped it.
- **Limits:** none of the first 20 guests reached one. The highest use was 2 requests and 8,042 tokens. The first five invitations allowed 30 requests, the next 15 allowed 3, and all
  allowed 200,000 tokens.
- **AI cost** (`pnpm bi:pricing --guests`, 2026-12-31, label "Guest usage", list prices with Google's discount of 50% that ended that day): €0.0912 for all 20 guests. The
  highest cost of one guest was €0.0039 among the first five and €0.0074 among the first 20. The reports for each guest add up to the report for all.
- **`UNAVAILABLE`:** limits and AI cost of the fifth run, because a report only covers full days, and the cost of the database. On 2027-01-01 the bill reached only 15:00 UTC of 31 December. It is final 3 days after the period.
