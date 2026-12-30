# Everlast LM v4.5 Release Plan

This plan covers every required action, prerequisite, release gate, and verification check to release **v4.5** (Platform Rebuild: NestJS API, Next.js SPA, and OpenTelemetry Observability) from `release/v4.5` to `dev` and then merge into `main`.

**Authoritative sources:**

- [AGENTS.md](../AGENTS.md)
- [System_Requirements_Specification_Gemeni_Notebook.md](../spec/System_Requirements_Specification_Gemeni_Notebook.md) (§5.4 Gate v4.5, §5.5 `DEV-08`–`DEV-10`)
- [package_4_5_5_active_learning_cutover.md](../spec/requirements/v4.5/package_4_5_5_active_learning_cutover.md)
- [package_4_5_7_observability_telemetry.md](../spec/requirements/v4.5/package_4_5_7_observability_telemetry.md)
- [deploy-v4.5-cutover.md](./deploy-v4.5-cutover.md)
- [quickstart.md](../specs/021-observability-telemetry/quickstart.md)

---

## 0. Scope, Sequencing & Hard Constraints

- **Target environment:** `dev` only (`europe-west4`). Staging and production deployments are **out of scope and blocked** while `DEV-10` (`EVERLAST_TELEMETRY_CONTENT=full` on `dev`, `D29`) remains open.
- **Included packages:** `4.5.1`–`4.5.5` and `4.5.7` (all merged on `release/v4.5`). Package `4.5.6` (`FR-PL-04` PWA) is optional and excluded from Gate v4.5.
- **Fixed cut-over order (`D26`, `D28`, `DEV-08`):**
  1. Pre-release local & CI gates
  2. Build & push `linux/amd64` container images
  3. Telemetry APIs & `_Trace` EU residency check (`europe-west4`)
  4. Destructive `dev` database reset (baseline schema is not v4.0-compatible)
  5. OpenTofu apply, worker DB grants, queue resume & manual OAuth/Picker setup
  6. Gate v4.5 live evaluation, browser smoke test & live observability verification
  7. Independent acceptance & merge `release/v4.5` into `main`
- **Worktree mandate:** Execute all local commands in a dedicated linked Git worktree checked out from `release/v4.5` (never directly in the root checkout or on `main`).

---

## Phase 1: Pre-Release Preparation & Automated Local/CI Gates

### 1.1 Workspace & Rollback Preparation

1. Create a clean linked worktree at the target `release/v4.5` commit SHA and record the exact candidate SHA.
2. Record the currently deployed **v4.0 image tags** on `dev` (`api`, `worker`, `render` if present) and keep a backup copy of the external `dev` variables file (`$HOME/.config/everlast-lm/dev.auto.tfvars`) for rollback.
3. Update the active external `dev.auto.tfvars` (never committed):
   - Add `web_image`; point `api_image` to the new `apps/api/Dockerfile` image (no longer the worker image).
   - Remove retired benchmark variables `private_benchmark_bridge_enabled` and `private_benchmark_env_vars` (`D27`).
   - Keep `mount_delegated_oauth_secret = false` for the initial apply.
   - Confirm telemetry defaults: `otel_enabled = true`, `otel_metrics_backend = "telemetry_api"`, `telemetry_content_mode = "full"` (`DEV-10`).

### 1.2 Mandatory Local & CI Verification Matrix

Run and verify all checks on the exact candidate SHA (matching [ci.yml](../.github/workflows/ci.yml), [spec-integrity.yml](../.github/workflows/spec-integrity.yml), and [opentofu.yml](../.github/workflows/opentofu.yml)):

| Gate / Requirement | Check / Command | Pass Condition |
| :--- | :--- | :--- |
| Spec integrity & `CC-09` | `ARCHITECTURE_BASE_REF=origin/main pnpm lint` (`check:specs`, `test:architecture`, `check:architecture`, `check:architecture-artifacts`, Prettier, ESLint, `tsc -b --noEmit`) | Exit `0`, zero violations or stale artifacts |
| Hobby KPI sanity (`D24`/`DEV-07`) | `pnpm check:kpi-sanity` | Exit `0`, `0` KPI failures |
| Typecheck & build | `pnpm typecheck && pnpm build` | Exit `0` |
| Unit, web, full-telemetry & scripts | `node --test scripts/sync-github-project.test.mjs`, `pnpm --filter @everlast-lm/api build`, `pnpm test:unit`, `pnpm test:unit-full`, `pnpm test:web`, `pnpm test:scripts`, `pnpm test:contract` | All suites pass |
| PostgreSQL integration & DB types | `pnpm db:test:up`, `pnpm test:integration`, `pnpm db:types:check` | All integration tests pass; generated Kysely types current |
| Deterministic evals (`NFR-EVAL-02/04`) | `pnpm eval:deterministic` | Citation precision `= 1.0`, unselected leakage `= 0` |
| E2E Playwright (`FR-PL-01/02`) | `pnpm --filter @everlast-lm/web build`, `node --test scripts/test/web-standalone.test.mjs`, `E2E_SKIP_BUILD=1 pnpm test:e2e` | All Chromium journeys pass on separate API + web servers |
| **Gate v4.5 #4** (`FR-PL-03`) | `pnpm type-proofs` via the local `type-proofs` adapter and the CI `type-proofs` job | [P0–P12](../scripts/type-proofs.md) pass within `<= 300 s` on the candidate |
| **Gate v4.5 #5a** (`NFR-OBS-05`) | `pnpm telemetry:check`, `pnpm telemetry:generate` (zero git drift), `pnpm telemetry:diff origin/release/v4.5`, `pnpm telemetry:live-check`, `pnpm telemetry:collector-validate` | Weaver registry/diff/live-check pass; `otelcol-google validate` passes for both variants |
| Infrastructure offline validation | `pnpm infra:fmt:check`, `pnpm infra:init:local`, `pnpm infra:validate`, plus `tofu -chdir=infra/<dir> test` for `modules/{compute,storage_secrets,iam_identity,code_execution,project_services,observability}` and `environments/dev` | Formatting, `dev`/`staging`/`prod` validation, and all mocked `tftest` suites pass |

---

## Phase 2: Build & Push Container Images (`linux/amd64`)

Set shell context once per session:

```bash
export PROJECT=<project-id> REGION=europe-west4 TAG=$(git rev-parse --short HEAD)
export REPO=$REGION-docker.pkg.dev/$PROJECT/everlast-dev-containers
export API_SA=everlast-dev-api-sa@$PROJECT.iam.gserviceaccount.com
```

1. Authenticate Docker and build/push `linux/amd64` images:

   ```bash
   gcloud auth configure-docker $REGION-docker.pkg.dev
   docker buildx build --platform linux/amd64 -f apps/api/Dockerfile -t $REPO/api:$TAG --push .
   docker buildx build --platform linux/amd64 -f apps/web/Dockerfile -t $REPO/web:$TAG --push .
   docker buildx build --platform linux/amd64 -f Dockerfile          -t $REPO/worker:$TAG --push .
   ```

2. **Conditional `render` image:** Verify whether `everlast-dev-render` and a usable `render_image` already exist. If deploying for the first time or updating it, build `linux/amd64` from `apps/render/Dockerfile`, push, and set `render_image` in `dev.auto.tfvars`.
3. Record immutable image digests for `api`, `web`, `worker` (and `render`).
4. Review the additional worker IAM role (`run.operations.get` at project scope for polling render operations) and lint rendered storage IAM conditions with Google IAM.

---

## Phase 3: Telemetry APIs & EU Trace Residency Gate (Before DB Reset)

Per [deploy-v4.5-cutover.md](./deploy-v4.5-cutover.md) (`D28`, `NFR-OBS-01..05`):

1. Enable required observability APIs:

   ```bash
   gcloud services enable telemetry.googleapis.com observability.googleapis.com --project=$PROJECT
   ```

2. Inspect the project's `_Trace` bucket **before resetting the database**:

   ```bash
   gcloud observability buckets list --location=- --project=$PROJECT
   ```

   - **Absent:** OpenTofu plan must create `_Trace` in `europe-west4` before compute starts.
   - **Present in `europe-west4`:** Check OpenTofu state; if unmanaged, obtain owner approval and import it:

     ```bash
     tofu -chdir=infra/environments/dev import -var-file=<dev-vars-file> \
       module.v1_foundation.module.observability.google_observability_bucket.trace \
       projects/$PROJECT/locations/europe-west4/buckets/_Trace
     ```

   - **Any other location (including `eu`) or unknown:** **HARD STOP.** Do not proceed. Follow Google's one-time reprovision procedure only with separate, explicit owner approval (deletes historical traces/links, requires setting default to `europe-west4`, takes 4–5 hours).

3. Run a **preliminary** `tofu -chdir=infra/environments/dev plan -var-file=<dev-vars-file>` and verify:
   - `otel-collector` sidecar in `everlast-dev-api` and `everlast-dev-worker` (ingress container listed first).
   - `roles/telemetry.writer` on both service accounts (no `roles/monitoring.metricWriter`).
   - `everlast-dev-logs`, sink & exclusion `everlast-dev-app-logs`, observability settings, `_Trace`, and dashboard `everlast-dev-observability`.
   - New `everlast-dev-web` service + service account; no `private_benchmark_*` settings; **no destruction** of Cloud SQL instance or workspace bucket.

---

## Phase 4: Destructive `dev` Database Reset (`DEV-08`)

**Prerequisites (mandatory before execution):**

- Explicit owner approval for destructive `dev` reset.
- Verified Cloud SQL backup and confirmed rollback access (`v4.0-legacy` + v4.0 image tags).
- Cloud SQL instance `everlast-dev-pg` running.
- Verify the role pattern in `infra/sql/001_v1_extensions.sql` matches **only** the intended `dev` API and worker IAM accounts.

**Execution:**

1. Pause both Cloud Tasks queues (verify `tasks_location`, default `europe-west1`) and fence API ingress so no v4.0 writer can recreate old tables:

   ```bash
   gcloud tasks queues pause everlast-dev-studio-queue --location=europe-west1 --project=$PROJECT
   gcloud tasks queues pause everlast-dev-ingestion-queue --location=europe-west1 --project=$PROJECT
   gcloud run services update everlast-dev-api --ingress=internal --region=$REGION --project=$PROJECT
   ```

2. Drain/confirm quiescence of queues, writers, and open DB sessions, then delete and recreate the `everlast` database:

   ```bash
   gcloud sql databases delete everlast --instance=everlast-dev-pg --project=$PROJECT
   gcloud sql databases create everlast --instance=everlast-dev-pg --charset=UTF8 --collation=en_US.UTF8 --project=$PROJECT
   ```

   *(If open sessions block deletion, wait ~15 min for idle instances to stop and retry.)*

3. Signed in to `everlast` as `postgres`, execute `infra/sql/001_v1_extensions.sql`.

---

## Phase 5: OpenTofu Apply, Worker DB Grants & Manual Console Setup

### 5.1 Apply Infrastructure

1. Re-run plan after DB reset and apply:

   ```bash
   tofu -chdir=infra/environments/dev plan -var-file=<dev-vars-file> -out=tfplan.binary
   tofu -chdir=infra/environments/dev apply tfplan.binary
   ```

   Confirm the plan restores API ingress and does not destroy Cloud SQL or the workspace bucket. Keep both queues **paused**.

2. Capture deployed origins:

   ```bash
   tofu -chdir=infra/environments/dev output -raw web_origin
   tofu -chdir=infra/environments/dev output -raw api_origin
   ```

### 5.2 Grant Worker Table/Sequence Access (*unverified runbook step*)

Once the v4.5 API boots and applies `0001_baseline.sql`:

1. Start `cloud-sql-proxy` on a dedicated port (e.g., `55432`) impersonating `$API_SA` (if time-limited impersonation is granted, verify removal afterward):

   ```bash
   cloud-sql-proxy --port=55432 --auto-iam-authn --impersonate-service-account=$API_SA $PROJECT:$REGION:everlast-dev-pg
   ```

2. Run the transactional `GRANT` + verification block from [deploy-v4.5-cutover.md](./deploy-v4.5-cutover.md) verifying `CONNECT`, `USAGE`, `schema_migrations = ['0001_baseline.sql']`, and all table/sequence privileges for `everlast-dev-worker-sa@$PROJECT.iam`.
3. Only after the SQL verification exits `0`, resume both Cloud Tasks queues:

   ```bash
   gcloud tasks queues resume everlast-dev-studio-queue --location=europe-west1 --project=$PROJECT
   gcloud tasks queues resume everlast-dev-ingestion-queue --location=europe-west1 --project=$PROJECT
   ```

### 5.3 Manual Google Cloud Console Settings & Delegated Drive

1. **OAuth client:** Add `<web_origin>` to Authorized JavaScript origins and `<api_origin>/api/connections/google-drive/callback` to Authorized redirect URIs.
2. **Google Picker API:** Enable (with owner approval) and restrict its browser API key to the Picker API and `<web_origin>`.
3. **OAuth consent screen:** Add the `drive.file` scope.
4. **Delegated OAuth secret:**

   ```bash
   gcloud secrets versions add everlast-dev-delegated-oauth-client-secret --data-file=<file> --project=$PROJECT
   rm -f <file>
   ```

5. Set `mount_delegated_oauth_secret = true` in `dev.auto.tfvars`, then re-run `tofu plan` and `tofu apply`.

---

## Phase 6: Gate v4.5 Live Evaluation & Verification (`dev`)

### 6.1 Scripted Live Gate, Judged Evals & Latency Spot Checks (Gate v4.5 #2a, #2b)

**Prerequisites:** Owner budget approval, ADC configured, disposable local PostgreSQL (`pnpm db:test:up`), Playwright Chromium, readable 5-minute audio fixture (`AUDIO_SMOKE_FIXTURE`), EU Layout Parser processor verified, code execution enabled on `dev`, no `GEMINI_API_KEY`/`GOOGLE_API_KEY`/`GOOGLE_GENAI_API_KEY` set.

Run [deploy-v4.5-cutover.md](./deploy-v4.5-cutover.md) §5:

```sh
pnpm test:cloud:dev --only gate,latency,judged
```

**Required pass criteria (`reports/gate-v4.5-live.json`, exit code must be `0`; exit `2` leaves gate OPEN):**

- **Gate v4.0 live stages:** Boot/Auth (`/readyz`, `/auth/config`, RS256), Worker ingestion (Cloud Tasks + pgvector), Active Learning (`flashcards`, `quiz` grading & prompt-injection rejection, `learning_overview`, `explain` `409` guard), `learning_progress` persistence + reset, Visuals (`slide_deck` `.pptx`/`.pdf`, `422` for `google_slides`, `infographic` SVG/PNG), grounded chat SSE with `0` decoy leakage.
- **Render job live check (if deployed):** Successful conversion + worker polling; output confined to the source's normalized directory.
- **Judged evals (Gate v4.5 #2a):** `NFR-EVAL-01` hallucination `< 10%`, `NFR-EVAL-03` negative rejection `>= 90%`.
- **Warm P95 latency spot checks (Gate v4.5 #2b, `N >= 5` per item, `DEV-05`/`DEV-07`/`D24`/`D27`):**
  - Chat TTFT `<= 10.0 s`
  - Source Guide `<= 30.0 s`
  - Studio Reports `<= 60.0 s`
  - Audio ASR (5-min fixture) `<= 120.0 s`
  - Code Sandbox status `<= 10.0 s`; boot + execution `<= 15.0 s`
  - Mindmap generation `<= 60.0 s`

### 6.2 Manual Browser Smoke Checklist (Gate v4.5 #2c & #3 Runtime)

On the deployed `<web_origin>` (confirming `api` and `web` run as separate Cloud Run services):

1. Sign in via Identity Platform.
2. Open a notebook with Ready sources.
3. Submit one grounded chat turn and verify citation navigation.
4. Open the Google Drive picker.

### 6.3 Manual Live Observability Check (Gate v4.5 #5b, #5c)

Follow [specs/021-observability-telemetry/quickstart.md](../specs/021-observability-telemetry/quickstart.md) §4 using the grounded chat turn's `X-Request-Id`:

1. **Cloud Trace (`everlast-api`):** Verify waterfall (`HTTP server -> invoke_agent -> generate_content [gcp.vertex_ai] -> Cloud SQL`), `code.file.path`/`code.line.number`/`code.function.name` on GenAI spans, and `everlast.telemetry.content_mode = full` (`DEV-10`).
2. **Correlated logs:** Click **View logs** from the trace and confirm `severity` and `sourceLocation` (`.ts` files).
3. **Cloud Monitoring (`everlast-dev-observability`):** Verify GenAI latency P50/P95, token usage (M3/M4), HTTP route metrics (M1/M2 server), GCP service metrics (M1/M2 client), and notebook usage counters (M5).
4. **Exemplar link:** In Metrics Explorer (menu-driven, not PromQL), chart `traces.span.metrics.duration` as a heatmap and verify an exemplar dot opens the same trace.
   - *Fallback if no exemplar:* Set `otel_metrics_backend = "managed_prometheus"`, re-apply, and retry once (checking `traces_span_metrics_duration_seconds`). If still absent, stop and propose a `DEV-xx` recalibration.
5. **EU Residency:** Verify `_Trace` and `everlast-dev-logs` (Log Analytics enabled) are in `europe-west4` (Cloud Monitoring global metrics = approved content-free exception).

### 6.4 Record Validation Evidence

Update [validation.md](../specs/020-active-learning-cutover/validation.md) with:

- Deployed commit SHA, image digests, Cloud Run revision names, and timestamps.
- `reports/gate-v4.5-live.json` results, browser smoke results, and Gate v4.5 #5 trace ID / screenshots / links.
- Commit validation evidence to `release/v4.5`.

---

## Phase 7: Final Acceptance, Merge to `main` & Closeout

1. **Final Gate v4.5 sign-off checklist (all 5 items must be `PASS`):**
   - [ ] **#1** Local automated suites of Gates v1.0–v4.0 pass on the new stack with unchanged thresholds.
   - [ ] **#2** Live `dev` evaluation (`gate,latency,judged`), `NFR-EVAL-01 < 10%`, `NFR-EVAL-03 >= 90%`, `N >= 5` warm P95 latency spot checks, and deployed browser smoke test pass.
   - [ ] **#3** `FR-PL-01`/`FR-PL-02` architecture checks pass and `dev` runs `api` and `web` as separate Cloud Run services.
   - [ ] **#4** `FR-PL-03` type-propagation proofs (`P0`–`P12`) pass in CI on the release PR and before the judged release job.
   - [ ] **#5** Observability (`NFR-OBS-01..05`): Weaver & collector checks pass in CI (#5a); live trace waterfall + correlated logs (#5b) and Cloud Monitoring metrics + exemplar + EU residency (#5c) verified and recorded.
2. **Release PR (`release/v4.5` -> `main`):**
   - Confirm all required CI checks (`Lint & Typecheck`, `Unit & Contract Tests`, `Integration Tests`, `Telemetry governance`, `Type-chain proofs P0-P12`, `Deterministic Evals`, `E2E Tests`, `Links, anchors and FR card coverage`, `OpenTofu Validate`) are green on the exact final SHA.
   - Tick all Gate v4.5 items in the PR checklist and merge `release/v4.5` into `main`.
3. **Post-merge housekeeping:**
   - Optionally pause `everlast-dev-pg` (`pnpm infra:pause`) when `dev` is idle to preserve hobby-tier budget (`D24`).
   - Synchronize GitHub Project 2 / roadmap issues (`pnpm sync:project` or `sync-github-project` skill).
   - **Production blocker reminder (`DEV-10`):** Keep `staging` and `prod` blocked until `DEV-10` is closed (switch `dev` to `redacted`, remove all `DEV-10` full-mode code paths, re-verify content-free telemetry).

---

## Rollback Procedures

- **Telemetry-only rollback (non-destructive):** Set `otel_enabled = false` in `dev.auto.tfvars`, run `tofu plan` and `tofu apply`. Sidecars and `OTEL_*` variables are removed; EU log bucket, sink, and stored traces remain intact.
- **Full v4.5 -> v4.0 rollback (destroys `dev` data):**
  1. `git switch --detach v4.0-legacy` (in a dedicated worktree).
  2. Repeat Phase 4 (pause queues, fence API ingress, drop and recreate `everlast` DB, run v4.0 extensions script).
  3. Apply `infra/environments/dev` using the backed-up v4.0 `dev.auto.tfvars` and preserved v4.0 image tags (this removes `everlast-dev-web`).
  4. Re-grant worker table access as before cut-over and resume queues.
