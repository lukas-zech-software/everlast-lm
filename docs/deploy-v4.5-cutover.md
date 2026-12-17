# Deploying v4.5 to `dev` (cut-over)

Traceability: `Gate v4.5`, `FR-PL-01`, `FR-PL-02`, `FR-SI-01`, `NFR-OBS-01..05`, `D26`, `D27`, `D28`, `DEV-08`.

Owner-run. Nothing here was executed by the pull request that added it: the OpenTofu definition was checked with mocked
plans, and the images were built and started locally. Steps marked *unverified* have not been run against Google Cloud.

The order is fixed: **images → recreate the `dev` database → apply → Gate v4.5 → merge `release/v4.5` into `main`.**

Set these once per shell:

```bash
export PROJECT=<project-id> REGION=europe-west4 TAG=$(git rev-parse --short HEAD)
export REPO=$REGION-docker.pkg.dev/$PROJECT/everlast-dev-containers
export API_SA=everlast-dev-api-sa@$PROJECT.iam.gserviceaccount.com
```

## 0. Prepare

- Check out the merged `release/v4.5`.
- Note the v4.0 image references now deployed and **keep those tags**; rollback needs them.
- Copy the `dev` variables file (kept outside the repository; pass it with `-var-file` on every plan) and edit the
  original:
  - add `web_image`; point `api_image` at the new backend image (no longer the worker image);
  - remove `private_benchmark_bridge_enabled` and `private_benchmark_env_vars`;
  - keep `mount_delegated_oauth_secret = false` for the first apply.

## 1. Build and push the images

Cloud Run runs `linux/amd64`.

```bash
gcloud auth configure-docker $REGION-docker.pkg.dev
docker buildx build --platform linux/amd64 -f apps/api/Dockerfile -t $REPO/api:$TAG --push .
docker buildx build --platform linux/amd64 -f apps/web/Dockerfile -t $REPO/web:$TAG --push .
docker buildx build --platform linux/amd64 -f Dockerfile          -t $REPO/worker:$TAG --push .
```

Check whether a render job and a usable `render_image` already exist. For the first render deployment,
build the Linux amd64 image from `apps/render/Dockerfile` and include it in the reviewed variables.
Before applying, review the additional worker role with only `run.operations.get` at project scope.
The worker polls the operation by ID. Its separate executor role stays on the render job.
Lint the rendered storage conditions with Google IAM. During the live check, require successful
conversion and polling and verify the output is confined to the source's normalized directory.

## 2a. Telemetry before the database reset (package 4.5.7, *unverified*)

From package 4.5.7 (`D28`, specs/021) the `api` and `worker` services run an OpenTelemetry collector sidecar, and
traces and application logs are stored in the EU. Do this once, before the first apply with the sidecars:

1. Enable the two APIs (owner-approved 2026-12-14, `D28`). With `enable_project_services = true` the plan enables them
   too; enabling them first lets the `_Trace` check below run:

   ```bash
   gcloud services enable telemetry.googleapis.com observability.googleapis.com --project=$PROJECT
   ```

2. Verify trace storage **before resetting the database**. The project can have only one `_Trace` bucket.
   Check its actual location before import and before the first span.

   ```bash
   gcloud observability buckets list --location=- --project=$PROJECT
   ```

   - If absent, the plan must create it in `europe-west4` before compute starts.
   - If already in `europe-west4`, verify the dev backend and check state. Import only if unmanaged,
     after owner approval for the state change.

     ```bash
     tofu -chdir=infra/environments/dev import -var-file=<dev-vars-file> \
       module.v1_foundation.module.observability.google_observability_bucket.trace \
       projects/$PROJECT/locations/europe-west4/buckets/_Trace
     ```

   - Any other location (including `eu`) or unknown inventory **blocks cut-over**. Neither an ordinary update
     nor importing the bucket changes its location. The module checks the resulting location even on imported state.
     Do not treat the content-free global metrics exception as permission to store traces elsewhere.
   - For a mismatched bucket, follow [Google's remediation procedure](https://docs.cloud.google.com/trace/docs/reprovision-observability-bucket)
     only with separate, explicit owner approval. Inventory all project trace consumers, data, links, linked datasets,
     views, encryption settings and prior reprovision operations. A location change permanently deletes historical
     traces and links including linked BigQuery datasets. It can happen only once and cannot be undone. If data
     must be retained, stop and agree on a different EU destination before continuing.
   - For an approved reprovision, set and verify the effective default to **europe-west4** first. The ordinary
     stack default `eu` is insufficient for this operation. Submit once against the current bucket and track the
     operation to completion (allow four to five hours). Require success, re-list the bucket in `europe-west4`,
     restore required links and analytics views and reconcile settings/state before the import above. The stack
     restores the EU default for future buckets. Review the refreshed plan for replacement or destruction.

3. Review a preliminary plan now and repeat the plan after step 2b before applying in step 3, always with the real variables file (on the owner's machine
   `-var-file=$HOME/.config/everlast-lm/dev.auto.tfvars`; the defaults would replace the images and drop the secrets). The telemetry defaults need no new variables: `otel_enabled = true`,
   `otel_metrics_backend = "telemetry_api"`. The plan must additionally show:
   - an `otel-collector` container in `everlast-dev-api` and `everlast-dev-worker`, with the ingress container first;
   - `roles/telemetry.writer` for both service accounts (and no `roles/monitoring.metricWriter`);
   - `everlast-dev-logs`, the sink and exclusion `everlast-dev-app-logs`, the observability settings, `_Trace` and the
     dashboard `everlast-dev-observability`.
4. After the apply, run the live check in `specs/021-observability-telemetry/quickstart.md` §4 and record it with the
   Gate v4.5 results (§5).
5. If no exemplar links a latency point to its trace: set `otel_metrics_backend = "managed_prometheus"` in the variables
   file, plan and apply again (this switches the derived metrics, the dashboard queries and the IAM role), and retry
   once. If there is still no exemplar, stop and propose a `DEV-xx` recalibration (research R2, `D24`).

**Development content mode (`DEV-10`, `D29`):** `dev` deploys with `telemetry_content_mode = "full"` (the default in
`infra/environments/dev`). Logs and traces then carry complete error messages, stacks, cause chains, rejected model
output and GenAI prompts and responses; credentials stay masked. Every `api`, `worker` and `render` start logs one
`telemetry content mode FULL (DEV-10)` warning, and spans carry `everlast.telemetry.content_mode = full`. To see the
content-free behaviour on `dev`, set `telemetry_content_mode = "redacted"` in the variables file and apply. `staging`
and `prod` reject `full` at plan time. `DEV-10` blocks every production release: close it first (SRS §5.4,
[`tasks.md` T101](../specs/021-observability-telemetry/tasks.md)).

Rollback of the telemetry only: set `otel_enabled = false`, plan and apply. The sidecars and `OTEL_*` variables are
removed and the SDK becomes a no-op; the EU log bucket, the sink and the stored traces stay.

## 2b. Recreate the `dev` database (destroys all `dev` data)

Require separate reset approval, verified backup and rollback access. Confirm SQL is running for the window.
Drain outstanding work and verify both queues, old writers and connections are quiescent before deletion.

The baseline cannot be applied over the v4.0 schema. Stop the v4.0 services first: a v4.0 backend that starts against the
new empty database would create the old tables again, and the v4.5 backend would then fail to start.

```bash
gcloud tasks queues pause everlast-dev-studio-queue --location=europe-west1 --project=$PROJECT
gcloud tasks queues pause everlast-dev-ingestion-queue --location=europe-west1 --project=$PROJECT
gcloud run services update everlast-dev-api --ingress=internal --region=$REGION --project=$PROJECT
gcloud sql databases delete everlast --instance=everlast-dev-pg --project=$PROJECT
gcloud sql databases create everlast --instance=everlast-dev-pg --charset=UTF8 --collation=en_US.UTF8 --project=$PROJECT
```

If the delete reports open sessions, wait until the idle instances have stopped (about 15 minutes) and repeat it.

Before reset, verify that the role pattern in `infra/sql/001_v1_extensions.sql` matches only the intended
dev API and worker accounts. If other environments match, stop and narrow the bootstrap before use.

Then, signed in to the `everlast` database as `postgres`, run `infra/sql/001_v1_extensions.sql` (extensions, and
connect and schema rights for the service accounts).

Check the queue location against `tasks_location` in your variables file (default `europe-west1`).

## 3. Apply

```bash
tofu -chdir=infra/environments/dev plan -var-file=<dev-vars-file> -out=tfplan.binary
tofu -chdir=infra/environments/dev apply tfplan.binary
```

The plan must show: the `web` service and its service account, the `api` service on the new image, no benchmark
settings, and, with `enable_v3_ingestion`, the delegated secret and its IAM bindings. It must not destroy the Cloud SQL
instance or the workspace bucket. Applying also restores the backend's ingress. Keep both queues paused until the worker grants pass the check below.

```bash
tofu -chdir=infra/environments/dev output -raw web_origin
tofu -chdir=infra/environments/dev output -raw api_origin
```

### Grant the worker access to the tables (*unverified*)

The backend creates the tables, so they belong to its IAM user. Once the backend is ready, grant the worker access as
that user. Prefer an operator who already has `iam.serviceAccounts.getAccessToken` on the API service account.
If necessary, separately approve time-limited impersonation on that account alone and verify removal.
Start the proxy in a separate terminal. Keep its port distinct from the evaluation database.

```bash
cloud-sql-proxy --port=55432 --auto-iam-authn --impersonate-service-account=$API_SA $PROJECT:$REGION:everlast-dev-pg
psql -v ON_ERROR_STOP=1 -v worker_role="everlast-dev-worker-sa@$PROJECT.iam" \
  "host=127.0.0.1 port=55432 dbname=everlast user=everlast-dev-api-sa@$PROJECT.iam" <<'SQL'
BEGIN;
GRANT ALL ON ALL TABLES IN SCHEMA public TO :"worker_role";
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO :"worker_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO :"worker_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO :"worker_role";
SELECT set_config('everlast.worker_role', :'worker_role', true);
DO $$
DECLARE worker text := current_setting('everlast.worker_role');
BEGIN
  IF NOT has_database_privilege(worker, current_database(), 'CONNECT')
     OR NOT has_schema_privilege(worker, 'public', 'USAGE')
     OR (SELECT array_agg(version) FROM schema_migrations) IS DISTINCT FROM ARRAY['0001_baseline.sql']
     OR EXISTS (
       SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) privilege
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
         AND NOT has_table_privilege(worker, c.oid, privilege)
     ) OR EXISTS (
       SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND CASE WHEN c.relkind = 'S' THEN NOT has_sequence_privilege(worker, c.oid, 'USAGE') ELSE false END
     ) THEN
    RAISE EXCEPTION 'Worker access or the v4.5 schema baseline is missing';
  END IF;
END $$;
COMMIT;
SQL
```

After the SQL check exits successfully, resume both queues.

```bash
gcloud tasks queues resume everlast-dev-studio-queue --location=europe-west1 --project=$PROJECT
gcloud tasks queues resume everlast-dev-ingestion-queue --location=europe-west1 --project=$PROJECT
```

## 4. Manual console settings and delegated Drive

Not expressible in OpenTofu. Use the two origins from the outputs.

- OAuth client: add the **web origin** to the authorised JavaScript origins, and
  `<api origin>/api/connections/google-drive/callback` to the authorised redirect URIs.
- Enable the Google Picker API with owner approval. Restrict its browser key to that API and the web origin.
- OAuth consent screen: add the `drive.file` scope (requested by the browser Picker).
- Add the client secret, set `mount_delegated_oauth_secret = true`, then plan and apply again:

```bash
gcloud secrets versions add everlast-dev-delegated-oauth-client-secret --data-file=<file> --project=$PROJECT
```

Delete `<file>` afterwards.

## 5. Gate v4.5 live evaluation

It calls paid models. On a machine with Application Default Credentials, a local PostgreSQL (`pnpm db:test:up`) and the
Playwright Chromium:

```sh
export GATE_API_URL="$(tofu -chdir=infra/environments/dev output -raw api_origin)"
export GATE_WEB_URL="$(tofu -chdir=infra/environments/dev output -raw web_origin)"
# Supply the test login privately. Require a disposable local PostgreSQL database.
: "${GATE_EMAIL:?Missing test email}" "${GATE_PASSWORD:?Missing test password}" "${TEST_DATABASE_URL:?Missing local database URL}"
: "${PROJECT:?Missing dev project}" "${GATE_API_URL:?Missing API origin}" "${GATE_WEB_URL:?Missing web origin}"
: "${AUDIO_SMOKE_FIXTURE:?Missing five-minute recording for the ASR latency gate}"
test -r "$AUDIO_SMOKE_FIXTURE" || exit 1
export GATE_EMAIL GATE_PASSWORD TEST_DATABASE_URL AUDIO_SMOKE_FIXTURE
export CLOUDSDK_CORE_PROJECT="$PROJECT" VERTEX_PROJECT="$PROJECT" VERTEX_LOCATION=europe-west4
# The processor output can be an ID or a full resource name. Provide both forms for OCR.
processor=$(tofu -chdir=infra/environments/dev output -raw document_ai_layout_processor_name) || exit 1
export DOCUMENT_AI_PROCESSOR_ID="${processor##*/}" DOCUMENT_AI_LOCATION=eu
: "${DOCUMENT_AI_PROCESSOR_ID:?Missing EU Layout Parser processor}"
export DOCUMENT_AI_PROCESSOR_NAME="projects/$PROJECT/locations/eu/processors/$DOCUMENT_AI_PROCESSOR_ID"
unset GEMINI_API_KEY GOOGLE_API_KEY GOOGLE_GENAI_API_KEY
pnpm test:cloud:dev --only gate,latency,judged
```

Verify the EU processor, deployed origins, clean release SHA and approved budget first. Keep optional
provider smoke tests separate. The mandatory ASR latency check uses the five-minute recording.

The run covers the Gate v4.0 live stages, the judged evals (`NFR-EVAL-01`, `NFR-EVAL-03`) and the latency spot checks,
and writes `reports/gate-v4.5-live.json`. Exit `0` means every scripted check passed; `2` means a check did not run, so
the gate stays open. The sandbox checks need code execution enabled on the deployment. Then complete the browser
checklist it prints (sign in, open a notebook, grounded chat with a citation, open the Drive picker), and record both in
`specs/020-active-learning-cutover/validation.md`. Gate v4.5 #5 (telemetry) is recorded there as well, from the live
check in step 2a.4.

## 6. Merge

Only after Gate v4.5 passes: merge `release/v4.5` into `main`.

## Rollback

The v4.5 schema is not v4.0-compatible, so rolling back also destroys the `dev` data:

1. `git switch --detach v4.0-legacy` (its infrastructure definition and migration chain).
2. Repeat step 2b (recreate the database).
3. Apply that revision with the copied v4.0 variables file and the kept v4.0 image tags. This removes the `web` service.
4. Grant table access as before the cut-over.
