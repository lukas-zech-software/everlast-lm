# Everlast LM — OpenTofu Infrastructure (`infra/`)

This directory contains the declarative Google Cloud Platform (GCP) infrastructure-as-code (IaC) for **Everlast LM** managed with **OpenTofu (`tofu`)**, governed by [`.specify/memory/constitution.md`](../.specify/memory/constitution.md) (Principle VI), [`spec/System_Requirements_Specification_Gemeni_Notebook.md`](../spec/System_Requirements_Specification_Gemeni_Notebook.md) (SRS), and [`docs/solution-architecture.md`](../docs/solution-architecture.md) (Decisions `Dn`).

---

## 1. Directory & Module Structure

The OpenTofu codebase follows a 3-layer composition pattern (**Domain Modules → Release Stack → Environment Roots**) so that release resources (`v1_foundation`) are defined once and instantiated identically across `dev`, `staging`, and `prod`:

```text
infra/
├── README.md                                  # Detailed operational & deployment guide (this file)
├── sql/
│   └── 001_v1_extensions.sql                  # Post-provisioning Cloud SQL bootstrap (pgvector, pgcrypto, IAM grants)
├── modules/
│   ├── project_services/                      # Gated GCP API activation (enable_project_services = false by default)
│   │   ├── main.tf
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   ├── iam_identity/                          # Service Accounts, least-privilege IAM, Identity Platform, GitHub WIF
│   │   ├── main.tf
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   ├── storage_secrets/                       # EU GCS Bucket, Docker Artifact Registry, Secret Manager, Document AI
│   │   ├── main.tf
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   ├── database/                              # Cloud SQL for PostgreSQL 16 (Enterprise, pgvector, IAM DB Auth)
│   │   ├── main.tf
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   ├── async_tasks/                           # Cloud Tasks queues (ingestion-queue, studio-queue) in var.tasks_location
│   │   ├── main.tf
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   ├── code_execution/                        # Optional Vertex AI sandbox parent (FR-GC-08), off by default
│   ├── ingestion_screening/                   # Optional Model Armor template for imported content (FR-SI-01)
│   ├── observability/                         # EU trace & log storage, dashboards, error alerting & notification channels (D28)
│   │   ├── main.tf                            # EU _Trace bucket, EU app log bucket/sink, Weaver dashboard
│   │   ├── alerting.tf                        # EU bucket-scoped log metrics, 6 error alert policies, maintenance snoozes
│   │   ├── notification_channels.tf           # Tier-1 (Primary) & Tier-2 (Escalation) notification channels and routing
│   │   ├── outputs.tf
│   │   ├── variables.tf
│   │   └── versions.tf
│   └── compute/                               # Cloud Run v2: api and web (public), worker (internal), render job
│       ├── main.tf
│       ├── outputs.tf
│       ├── variables.tf
│       ├── versions.tf
│       ├── otel/                              # Collector sidecar configuration template
│       └── tests/                             # Offline `tofu test` suites (other modules have them too)
├── stacks/
│   └── v1_foundation/                         # Composite stack wiring all v1.0 resources and cross-module IAM
│       ├── main.tf
│       ├── outputs.tf
│       ├── variables.tf
│       └── versions.tf
└── environments/
    ├── dev/                                   # Development / Demo environment root
    │   ├── .terraform.lock.hcl                # Pinned OpenTofu provider checksums (hashicorp/google & google-beta 8.10.0)
    │   ├── backend.hcl.example                # Remote GCS state backend configuration template
    │   ├── main.tf
    │   ├── opentofu.auto.tfvars.example       # Environment variable template (copy to gitignored opentofu.auto.tfvars)
    │   ├── outputs.tf
    │   ├── variables.tf
    │   └── versions.tf
    ├── staging/                               # Pre-production validation environment root
    │   ├── .terraform.lock.hcl
    │   ├── backend.hcl.example
    │   ├── main.tf
    │   ├── opentofu.auto.tfvars.example
    │   ├── outputs.tf
    │   ├── variables.tf
    │   └── versions.tf
    └── prod/                                  # Production environment root (REGIONAL HA Cloud SQL + deletion protection)
        ├── .terraform.lock.hcl
        ├── backend.hcl.example
        ├── main.tf
        ├── opentofu.auto.tfvars.example
        ├── outputs.tf
        ├── variables.tf
        └── versions.tf
```

---

## 2. Version 1.0 Resource Inventory & Requirements Traceability

Every resource provisioned by `infra/stacks/v1_foundation` maps directly to an SRS requirement (`FR-*`, `NFR-*`) or binding architecture decision (`Dn`):

| Module | OpenTofu Resource(s) | Purpose & Configuration | SRS / Decision Traceability |
| :--- | :--- | :--- | :--- |
| `project_services` | `google_project_service.v1_apis` | Activates required v1.0 GCP APIs (`run`, `cloudbuild`, `artifactregistry`, `storage`, `cloudtrace`, `logging`, `monitoring`, `telemetry`, `observability`, `aiplatform`, `sqladmin`, `cloudtasks`, `secretmanager`, `identitytoolkit`, `documentai`, `iam`, `iamcredentials`, `cloudresourcemanager`) only when `enable_project_services = true`. | `D3`, `D14`, Constitution Principle VI |
| `iam_identity` | `google_service_account.{api,worker,tasks_invoker,ci_deployer}`, `google_project_iam_member.*` | Dedicated least-privilege runtime identities for `everlast-api`, `everlast-worker`, Cloud Tasks OIDC invocation, and keyless GitHub Actions deployment. | `D3`, `D6`, `NFR-SEC-01`, `NFR-SEC-02` |
| `iam_identity` | `google_identity_platform_config.auth` | Configures Google Cloud Identity Platform in the target project with authorized OIDC callback domains. | `D6`, `FR-WM-01`, `NFR-SEC-02` |
| `iam_identity` | `google_iam_workload_identity_pool.github`, `google_iam_workload_identity_pool_provider.github_oidc` | Keyless OIDC federation for GitHub Actions CI/CD restricted to `var.github_repository`. | `D3`, `NFR-SEC-01` |
| `storage_secrets` | `google_storage_bucket.workspace` | Regional (`EUROPE-WEST4`) bucket with uniform bucket-level access, enforced public access prevention, object versioning, CORS for direct browser signed-URL uploads (`200 MB = 200,000,000 bytes`), and `tmp/uploads/` cleanup lifecycle rule. | `D3`, `FR-WM-04`, `FR-SI-01`, `FR-SI-05`, `NFR-SEC-01`, `NFR-SEC-03` |
| `storage_secrets` | `google_artifact_registry_repository.containers` | Regional (`europe-west4`) Docker repository for the backend, frontend, worker and render images. | `D3` |
| `storage_secrets` | `google_secret_manager_secret.secrets` | Global Secret Manager resources with user-managed replicas in the configured EU region with least-privilege `secretAccessor` bindings for `everlast-api`. | `D3`, `NFR-SEC-01` |
| `storage_secrets` | `google_document_ai_processor.layout_parser` | EU (`location = "eu"`) Document AI `LAYOUT_PARSER_PROCESSOR` for PDF text, structure, and bounding-box extraction (`C-01`). | `D3`, `FR-SI-01` (Subset A), `FR-SI-08`, `C-01` |
| `database` | `google_sql_database_instance.postgres`, `google_sql_database.everlast`, `google_sql_user.{api_iam,worker_iam}` | Single Cloud SQL for PostgreSQL 16 (`ENTERPRISE`, `db-custom-1-3840` dedicated-core minimum for exact `pgvector` search, `D35`) in `europe-west4` with `cloudsql.iam_authentication = on`, `ENCRYPTED_ONLY` SSL, PITR backups, and IAM Service Account users. | `D1`, `D3`, `D4`, `FR-WM-01..07`, `FR-SI-09`, `FR-GC-01..07`, `NFR-PERF-01`, `NFR-SEC-01..03` |
| `async_tasks` | `google_cloud_tasks_queue.{ingestion,studio}` | Cloud Tasks queues in `var.tasks_location` (default `europe-west1`, because `europe-west4` does not support Cloud Tasks) (`everlast-<env>-ingestion-queue` and `everlast-<env>-studio-queue`) with exponential retry backoff and OIDC push task Enqueuer IAM bindings. | `D3`, `FR-SI-07`, `NFR-PERF-03` |
| `compute` | `google_cloud_run_v2_service.worker`, `google_cloud_run_v2_service_iam_member.*` | Internal-only (`INGRESS_TRAFFIC_INTERNAL_ONLY`), scale-to-zero (`min_instance_count = 0`) async worker service mounted to Cloud SQL and invocable exclusively via OIDC tokens from `tasks_invoker` and `api` SAs. | `D3`, `D4`, `FR-SI-01`, `FR-SI-07`, `FR-SI-08`, `FR-SI-09` |
| `compute` | `google_cloud_run_v2_service.api`, `google_cloud_run_v2_service_iam_member.api_public_invoker` | Public (`INGRESS_TRAFFIC_ALL`), scale-to-zero (`min_instance_count = 0` by default) NestJS backend with the ADK grounded chat agent, with `cpu_idle = false` for SSE streaming and in-process v2 background work, `max_instance_count = 1` enforced by a precondition (`D16`) and v1 quota env vars (`200,000,000` bytes, `500,000` words, `50` sources/notebook). | `D2`, `D3`, `D4`, `FR-WM-01..07`, `FR-SI-05..07`, `FR-GC-01..07`, `FR-UI-01..04`, `NFR-PERF-01..02` |
| `compute` | `google_cloud_run_v2_service.web`, `google_cloud_run_v2_service_iam_member.web_public_invoker` | Public, scale-to-zero frontend (`apps/web`) with its own log-only service account; reads only `API_BASE_URL`. | `FR-PL-02`, `D26` |
| `compute` | `google_cloud_run_v2_job.render`, `google_compute_network.render_isolated` | Office conversion and export job on an isolated network, started by the worker. | `FR-SI-01` |
| `ingestion_screening` | `google_model_armor_template.ingestion` | Optional prompt-injection screening of imported content. | `FR-SI-01`, `D3` |
| `code_execution` | `google_vertex_ai_reasoning_engine.parent` | Optional EU parent runtime for the code execution sandbox. | `FR-GC-08`, `D18`–`D20` |
| `observability` | `google_observability_bucket.trace`, `google_logging_project_bucket_config.app_logs`, `google_monitoring_dashboard.observability`, `google_logging_metric.{critical_log_count,error_log_count}`, `google_monitoring_alert_policy.*`, `google_monitoring_notification_channel.*`, `google_monitoring_snooze.maintenance` | Trace and log storage in `europe-west4`, dashboard generated from the Weaver registry, EU bucket-scoped log error counters, 6 Cloud Monitoring error alerting policies, two-tier notification channels, and optional declarative maintenance snoozes. | `NFR-OBS-01..04`, `NFR-SEC-01`, `D3`, `D4`, `D24`, `D28` |

---

## 3. Prerequisites & Offline Validation

### Required Tooling
1. **OpenTofu CLI (`tofu`)** `>= 1.6.0` (CI uses `1.10.0`; local `1.13.1+` is supported)
2. **Google Cloud SDK (`gcloud`)** for authentication and one-time state bucket / secret payload bootstrap
3. **Node.js 26 and pnpm 12** for the repository-level convenience scripts

### Installing Provider Dependencies & Validating Locally (No GCP Credentials Required)

Provider lockfiles (`.terraform.lock.hcl`) for `registry.opentofu.org/hashicorp/google` and `registry.opentofu.org/hashicorp/google-beta` (both `8.10.0`) are committed in `infra/environments/{dev,staging,prod}`.

From the repository root, run:

```bash
# 1. Download OpenTofu provider binaries into .terraform/ for dev, staging, and prod (backend disabled)
pnpm infra:init:local

# 2. Check canonical HCL formatting across all modules, stacks, and environments
pnpm infra:fmt:check

# 3. Validate provider schemas, resource graphs, and variable constraints across all 3 environments
pnpm infra:validate

# 4. Verify specification and Markdown link integrity
pnpm check:specs
```

To auto-format any modified `.tf` files using OpenTofu:

```bash
pnpm infra:fmt
```

---

## 4. One-Time Google Cloud Bootstrap (`gcloud` 4-Step Verified Procedures)

Before running `tofu init` with the remote GCS backend or mounting secrets in Cloud Run, a project owner must:
1. Verify or enable prerequisite APIs in the target GCP project.
2. Create the remote OpenTofu state GCS bucket (`everlast-lm-<env>-tfstate`) in `europe-west4` with object versioning enabled.
3. After the initial `tofu apply`, populate Secret Manager secret versions (`app-session-secret` and `oidc-client-config`).

All `gcloud` commands below have been verified against `gcloud help <leaf_command>` and follow the safety-critical 4-step execution protocol.

### 4.1 Check Currently Enabled Project APIs (Read-Only)

- **Step 1: Help & Syntax Discovery**
  Verified via `gcloud help services list`.
- **Step 2: Parameter Verification & Dry-Run Check**
  - Target project: `--project=<PROJECT_ID>` (e.g., `lukas-gcloud-playground`)
  - Data reduction flags: `--enabled`, `--filter`, `--format="table(config.name,config.title)"`, `--limit=50`
  - Dry-run status: Read-only command; no `--dry-run` flag exists or is needed.
- **Step 3: Dry-Run Execution**
  N/A (read-only list operation).
- **Step 4: Single-Command Execution**
  ```bash
  gcloud services list \
    --project=lukas-gcloud-playground \
    --enabled \
    --filter="config.name:(run.googleapis.com OR sqladmin.googleapis.com OR storage.googleapis.com OR aiplatform.googleapis.com OR documentai.googleapis.com OR cloudtasks.googleapis.com OR secretmanager.googleapis.com OR identitytoolkit.googleapis.com)" \
    --format="table(config.name,config.title)" \
    --limit=50 \
    --quiet
  ```

### 4.2 Create the Remote OpenTofu State Bucket in `europe-west4`

- **Step 1: Help & Syntax Discovery**
  Verified via `gcloud help storage buckets create`.
- **Step 2: Parameter Verification & Dry-Run Check**
  - Bucket URI: `gs://everlast-lm-dev-tfstate` (replace `dev` with `staging` or `prod` per environment)
  - Project: `--project=lukas-gcloud-playground`
  - Location: `--location=europe-west4` (`D3` EU data residency)
  - Security flags: `--uniform-bucket-level-access` and `--public-access-prevention`
  - Dry-run status: `gcloud storage buckets create` does not support `--dry-run` or `--validate-only`.
- **Step 3: Dry-Run Execution**
  Not supported by `gcloud storage buckets create`; verify bucket name and project ID carefully before executing Step 4.
- **Step 4: Single-Command Execution**
  ```bash
  gcloud storage buckets create gs://everlast-lm-dev-tfstate \
    --project=lukas-gcloud-playground \
    --location=europe-west4 \
    --default-storage-class=STANDARD \
    --uniform-bucket-level-access \
    --public-access-prevention \
    --quiet
  ```

### 4.3 Enable Object Versioning on the Remote OpenTofu State Bucket

- **Step 1: Help & Syntax Discovery**
  Verified via `gcloud help storage buckets update`.
- **Step 2: Parameter Verification & Dry-Run Check**
  - Bucket URI: `gs://everlast-lm-dev-tfstate`
  - Project: `--project=lukas-gcloud-playground`
  - Versioning flag: `--versioning`
  - Dry-run status: `gcloud storage buckets update` does not support `--dry-run` or `--validate-only`.
- **Step 3: Dry-Run Execution**
  Not supported by `gcloud storage buckets update`.
- **Step 4: Single-Command Execution**
  ```bash
  gcloud storage buckets update gs://everlast-lm-dev-tfstate \
    --project=lukas-gcloud-playground \
    --versioning \
    --quiet
  ```

### 4.4 Populate Secret Manager Versions (Post-Initial `tofu apply`)

The `storage_secrets` module creates global Secret Manager resources with user-managed replicas in the configured EU region. Add versions with the project and secret ID.

- **Step 1: Help & Syntax Discovery**
  Verified via `gcloud help secrets versions add`.
- **Step 2: Parameter Verification & Dry-Run Check**
  - Secret IDs: `everlast-dev-app-session-secret` and `everlast-dev-oidc-client-config`
  - Project: `--project=lukas-gcloud-playground`
  - Payload input: `--data-file=/path/to/secret.txt`
  - Dry-run status: `gcloud secrets versions add` does not support `--dry-run` or `--validate-only`.
- **Step 3: Dry-Run Execution**
  Not supported by `gcloud secrets versions add`.
- **Step 4: Single-Command Execution**
  ```bash
  gcloud secrets versions add everlast-dev-app-session-secret \
    --project=lukas-gcloud-playground \
    --data-file=/path/to/app-session-secret.txt \
    --quiet
  ```
  ```bash
  gcloud secrets versions add everlast-dev-oidc-client-config \
    --project=lukas-gcloud-playground \
    --data-file=/path/to/oidc-client-config.json \
    --quiet
  ```

---

## 5. Step-by-Step Local OpenTofu Deployment Workflow

### Step 1: Configure Backend & Environment Variables

Navigate to the target environment directory (e.g., `infra/environments/dev`) and copy the example configuration files:

```bash
cp infra/environments/dev/backend.hcl.example infra/environments/dev/backend.hcl
cp infra/environments/dev/opentofu.auto.tfvars.example infra/environments/dev/opentofu.auto.tfvars
```

Edit `infra/environments/dev/opentofu.auto.tfvars` (which is gitignored via `infra/**/*.tfvars` so project-specific overrides are never accidentally committed):
- Set `project_id` to your GCP project ID.
- Set `enable_project_services` explicitly; a missing value fails the plan. Use `true` for the initial apply only if the project owner has approved enabling billable GCP APIs via OpenTofu.
- Leave `mount_secrets = false` on the very first run until the Secret Manager secret containers are created and populated with their initial version (Section 4.4).

### Step 2: Initialize with Remote GCS Backend

```bash
tofu -chdir=infra/environments/dev init -reconfigure -backend-config=backend.hcl
```

### Step 3: Generate & Review the Execution Plan

```bash
tofu -chdir=infra/environments/dev plan -out=tfplan.binary
```

Verify that:
- All regional resources target `europe-west4` (and `eu` for Document AI).
- Cloud SQL uses `POSTGRES_16` on `db-custom-1-3840` (`ENTERPRISE` edition) with `cloudsql.iam_authentication = "on"`.
- `everlast-worker` is configured with `INGRESS_TRAFFIC_INTERNAL_ONLY`.

### Step 4: Apply the Plan

```bash
tofu -chdir=infra/environments/dev apply tfplan.binary
```

### Step 5: Bootstrap Cloud SQL Extensions (`pgvector`) & Enable Secret Mounting

1. Connect to the `everlast` database on the provisioned Cloud SQL instance (using Cloud SQL Auth Proxy or Cloud SQL Studio) and execute [`sql/001_v1_extensions.sql`](./sql/001_v1_extensions.sql) to enable `vector` (`pgvector`) and `pgcrypto`, and grant schema privileges to the IAM database service accounts (`everlast-<env>-api-sa`, `everlast-<env>-worker-sa`).
   Application schema migrations (`packages/db/migrations`) are not run by hand: `everlast-api` applies pending migrations at startup, before it accepts traffic. A failed migration keeps the new revision from becoming ready, so traffic stays on the previous one. The v4.5 cut-over, which recreates the database, is described in [`docs/deploy-v4.5-cutover.md`](../docs/deploy-v4.5-cutover.md).
2. Populate the initial Secret Manager secret versions (Section 4.4), then set `mount_secrets = true` in `opentofu.auto.tfvars` and re-run `tofu plan` / `tofu apply` so `everlast-api` mounts `SESSION_SECRET` and `OIDC_CLIENT_CONFIG`.

---

## 6. CI/CD Deployment Workflow (`.github/workflows/opentofu.yml`)

OpenTofu is installed by the repository's own [setup action](../.github/actions/setup-opentofu/action.yml), pinned by version and SHA-256.

The [workflow](../.github/workflows/opentofu.yml) defines three jobs. `plan` and `apply` authenticate through **keyless Workload Identity Federation (WIF)**, without long-lived service account keys.

1. **`validate`:** runs on pull requests to `main` and pushes to `main` that change `infra/` or the workflow, and before every manual run.
   - Checks formatting with `tofu fmt -check -recursive`.
   - Runs `tofu init -backend=false` and `tofu validate` for `dev`, `staging` and `prod`.
   - Runs the offline `tofu test` suites with mocked providers. No GCP credentials are needed.
2. **`plan`:** manual `workflow_dispatch` only (`action = plan`).
   - Prints the plan to the job log. It never uploads a plan file, because a saved plan contains the variable values and artifacts of a public repository can be downloaded.
   - Never runs for pull requests, so pull request code cannot run with deployer credentials.
3. **`apply`:** manual `workflow_dispatch` only (`action = apply`). Merging to `main` does not deploy.
   - Plans and applies in the same job, so no plan file leaves it.

`plan` and `apply` read these settings from the GitHub Environment named after the target (`dev`, `staging` or `prod`):

| Setting | Kind | Value |
| :--- | :--- | :--- |
| `GCP_PROJECT_ID` | Variable | Target GCP project ID |
| `GCP_WIF_PROVIDER` | Variable | `workload_identity_provider_name` output of `module.iam_identity` (requires `enable_github_wif = true`) |
| `GCP_CI_SERVICE_ACCOUNT` | Variable | Email of the CI deployer service account |
| `GCP_TFSTATE_BUCKET` | Variable | GCS state bucket, for example `everlast-lm-dev-tfstate` |
| `OPENTOFU_TFVARS` | Secret | Full contents of the environment's `opentofu.auto.tfvars` |

If a variable is missing, the job prints a notice, skips the remote steps and still succeeds. If only the secret is empty, it fails rather than using defaults. Create each GitHub Environment with required reviewers before the first `apply`: the workflow file cannot enforce that protection itself.

---

## 7. FinOps & Demo Operations (`D4` & Architecture §5.4–§5.5)

- **Scale-to-Zero Compute:** Both `everlast-api` and `everlast-worker` default to `min_instance_count = 0`, incurring `$0` when idle.
- **Pre-Demo Warm-Up (`NFR-PERF-01` / `NFR-PERF-02`):** Before live stakeholder evaluations or latency gate runs, warm up Cloud Run to eliminate cold starts:
  ```bash
  pnpm infra:warmup    # Sets api_min_instances = 1 and resumes Cloud SQL
  pnpm infra:cooldown  # Reverts api_min_instances = 0 for scale-to-zero ($0 idle)
  ```
- **Pausing Cloud SQL Between Demo Phases (`D4` & §5.4):** Cloud SQL (`db-custom-1-3840`) is the only fixed-cost baseline resource (`~$50–$65/month` while active). Stop compute billing while preserving SSD storage (`~$3.40/month` for 20 GB):
  ```bash
  pnpm infra:pause     # Sets db_activation_policy = "NEVER" and pauses Cloud SQL
  pnpm infra:start     # Sets db_activation_policy = "ALWAYS" and resumes Cloud SQL
  ```
- **Resource Status Dashboard:** Inspect the live operational and cost status of all provisioned GCP resources at any time:
  ```bash
  pnpm infra:status                 # State and KPIs of the last 60 minutes, environment dev
  pnpm infra:status --minutes 15    # Another period, up to 1440 minutes
  ```
  It shows instances, requests, 5xx rate, P95 latency, CPU and memory of every Cloud Run service, load and connections of
  Cloud SQL, waiting and failed tasks, and calls, errors and tokens per Vertex AI model. The Vertex AI numbers cover the
  whole project. A section that cannot be read says `UNAVAILABLE`, and the command then exits with code 1.
- **Recent Logs (`NFR-OBS-02..04`):** Read the last 5 minutes of all services in one list:
  ```bash
  pnpm infra:logs                               # api, worker, web, render, Cloud SQL and Cloud Tasks
  pnpm infra:logs ai                            # Only Gemini, Vertex AI and ADK lines
  pnpm infra:logs api sql --severity WARNING    # Several filters, lowest severity
  ```
  Filters: `api`, `worker`, `web`, `render`, `sql`, `tasks`, `ai`. See `pnpm infra:logs --help` for `--minutes`, `--limit`
  and `--json`. In `dev`, log lines can hold complete user content (`DEV-10`): do not paste them into public places.

## Package 3.1 dev ingestion prerequisites (FR-SI-01/05, D3/D11, CC-08)

`infra/environments/dev` exposes the existing foundation inputs `enable_v3_ingestion`, `render_image`, `model_armor_template_id`, `google_oauth_client_id`, `google_picker_api_key`, `google_picker_app_id` and `drive_webhook_address`. Defaults are false/empty. `enable_project_services` is the separate owner approval gate for managed API resource creation; setting an ingestion flag is not authorization to apply it. Secret values remain in Secret Manager. Staging/prod ingestion scope is unchanged.

Environment roots, foundation and modules use compatible approved Google/google-beta 8.x constraints (environment `~> 8.9`, child modules `~> 8.10`), with checked-in 8.10.0 dependency locks. Initialize locally with `-backend=false -input=false -lockfile=readonly`, then validate. `node scripts/test-v3-ingestion-infra.mjs` checks actual nested dev resource plans using mock providers and `command = plan`: default-off resources, approved API selection/runtime settings and the isolated render job. It makes no cloud calls or resource apply. The same runner verifies optional managed Model Armor template policy and four invalid configurations (seven plan runs total). `create_model_armor_template` defaults false; with approved ingestion enabled it may manage `everlast-dev-ingestion` in `europe-west4`, mutually exclusive with an existing local template ID. The module enables only prompt-injection/jailbreak detection at `LOW_AND_ABOVE`, block enforcement, no ignored partial failures, EU residency and no sanitize-operation content logs. The worker receives the local `template_id`. The existing storage and code-execution mocked module tests also run with these providers. A live deployment still requires the owner's approved environment plan, image and service prerequisites. See the [Package 3.1 quickstart](../specs/009-multimodal-ingestion-sync/quickstart.md).


### Optional bare sandbox parent (FR-GC-08, D18-D20)

Google provider 8.10 supports the typed reasoning-engine parent. In dev,
create_code_execution_parent_runtime defaults false. When code execution is enabled,
select exactly one existing code_execution_reasoning_engine or default-off managed
creation. The parent is EU-only and contains no deployed agent code; it uses existing
identity and accepted managed sandbox profile. Prepare a real saved-state plan and
obtain required resource/workload approval before apply. Offline policy checks:
node scripts/test-v3-code-execution-infra.mjs. See the Package010 quickstart for
private collection/qualification prerequisites; no R6 gate is reinstated.

---

## 8. Error Alerting, Notification Channels & Incident Escalation

Error alerting is provisioned declaratively in [`infra/modules/observability/`](./modules/observability/) (`alerting.tf` and `notification_channels.tf`) and wired through `infra/stacks/v1_foundation` into `dev`, `staging`, and `prod`. It relies exclusively on APIs already in `baseline_v1_apis` (`monitoring.googleapis.com` and `logging.googleapis.com`), adds `$0` fixed idle cost (`D4`, `D24`), and preserves EU log residency (`D3`, `D28`).

### 8.1 How Error Alerting Is Organized

Everlast LM separates **signal collection**, **alerting rules**, **notification routing**, and **maintenance suppression** inside `modules/observability`:

1. **EU Bucket-Scoped Log-Based Error Counters (`google_logging_metric`)**: Application logs from `api`, `worker`, `web`, and `render` are routed into the EU bucket `everlast-<env>-logs` (`europe-west4`) and excluded from `_Default`. Because direct log-based alert conditions (`condition_matched_log`) do not evaluate logs excluded from `_Default`, OpenTofu defines two bucket-scoped counter metrics (`everlast_<env>_critical_log_count` and `everlast_<env>_error_log_count`) bound to `projects/<project>/locations/<region>/buckets/everlast-<env>-logs`. They extract only bounded, content-free labels (`service_name`, `job_name`, `severity`) so no prompts, documents, or user content ever leave the EU log bucket (`NFR-SEC-01`, `D28`).
2. **Six Layered Alerting Policies (`google_monitoring_alert_policy`)**: Rules cover application logs, Cloud Run HTTP `5xx` responses (including OOM/proxy errors that never reach app logs), outbound Google Cloud / Vertex AI client errors via OTel `spanmetrics` PromQL, asynchronous Cloud Tasks and `render` job failures, and Cloud SQL PostgreSQL availability.
3. **Environment-Aware Defaults & Operational Guards**:
   - All rules are enabled by default (`alerting_enabled = true`) with conservative noise-resistant thresholds in `dev`/`staging` and tighter thresholds plus Tier-2 error escalation in `prod`.
   - Pausing Cloud SQL via `pnpm infra:pause` (`db_activation_policy = "NEVER"`) automatically disables the `database_unavailable` policy (`db_active = false`) to prevent false alarms during idle FinOps windows.
   - Rolling back OpenTelemetry (`otel_enabled = false`) automatically disables the `gcp_dependency_errors` PromQL policy, and `metrics_backend` (`telemetry_api` vs `managed_prometheus`) automatically adapts its PromQL metric and label syntax.
   - Metric-threshold policies use `auto_close = "3600s"` (1 hour) instead of Google's 7-day default so scale-to-zero Cloud Run services close resolved incidents promptly when traffic stops.
4. **Embedded Triage Runbooks (`documentation`)**: Every policy ships Markdown triage instructions with dynamic label interpolation and direct Console links to the EU Logs Explorer bucket, Cloud Trace Explorer, the `everlast-<env>-observability` dashboard, and Cloud Monitoring Incidents.

| Rule Key | Policy Name | Signal / Source | Default Count & Window (`dev`/`staging` → `prod`) | Default Severity | Routing Tier | Re-notify Interval |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `critical_logs` | `[everlast-<env>] Critical application log errors` | EU bucket log metric `everlast_<env>_critical_log_count` (`severity >= CRITICAL`) | `>= 1` in `300s` (5 min) → `>= 1` | `CRITICAL` | Primary + Escalation | `1800s` (30 min) |
| `database_unavailable` | `[everlast-<env>] Cloud SQL PostgreSQL unavailable` | `cloudsql.googleapis.com/database/up` (`ALIGN_MIN < 1`, auto-disabled when paused) | Down `>= 120s` (2 min) → `>= 120s` | `CRITICAL` | Primary + Escalation | `1800s` (30 min) |
| `error_logs` | `[everlast-<env>] Elevated application error logs` | EU bucket log metric `everlast_<env>_error_log_count` (`severity = ERROR`) | `>= 5` / service in `300s` → `>= 3` | `ERROR` | Primary (`prod`: + Escalation) | `3600s` (1 h) |
| `http_5xx` | `[everlast-<env>] Cloud Run HTTP 5xx server errors` | `run.googleapis.com/request_count` (`response_code_class = "5xx"`, `api\|worker\|web`) | `>= 5` / service in `300s` → `>= 3` | `ERROR` | Primary (`prod`: + Escalation) | `3600s` (1 h) |
| `gcp_dependency_error` | `[everlast-<env>] Google Cloud and Vertex AI dependency errors` | OTel `spanmetrics` PromQL (`STATUS_CODE_ERROR`, auto-disabled when `otel_enabled = false`) | `>= 5` / service in `300s` → `>= 5` | `WARNING` | Primary | `14400s` (4 h) |
| `async_failures` | `[everlast-<env>] Async Cloud Tasks and render job failures` | `cloudtasks.googleapis.com/queue/task_attempt_count` (`!= OK`) OR `run.googleapis.com/job/completed_task_attempt_count` (`failed`) | `>= 3` tasks OR `>= 2` render failures in `300s` | `WARNING` | Primary | `14400s` (4 h) |

All thresholds, severities, evaluation windows, `auto_close`, and `renotify_interval` values are overridable per environment via `alert_thresholds`, `alert_severities`, and `alert_strategy` in `opentofu.auto.tfvars`. Changing a rule's severity automatically updates its routing tier, `user_labels`, subject prefix, and re-notification cadence.

### 8.2 Notification Channels

Notification channels are grouped into two routing tiers in [`infra/modules/observability/notification_channels.tf`](./modules/observability/notification_channels.tf). Non-sensitive routing config lives in `alert_notification_channels`; secret credentials live in `alert_notification_secrets` (`sensitive = true`, supplied exclusively via gitignored `opentofu.auto.tfvars` or the GitHub Environment secret `OPENTOFU_TFVARS`).

| Tier | Channel Type | OpenTofu Resource / Input | Purpose & Prerequisites |
| :--- | :--- | :--- | :--- |
| **Tier 1 — Primary** | **Email** (`email`) | `alert_notification_channels.primary_emails` | Primary operator inbox(es) notified on all severities (`WARNING`, `ERROR`, `CRITICAL`). |
| **Tier 1 — Primary** | **Slack** (`slack`) | `slack_channel_name` + `alert_notification_secrets.slack_auth_token` | ChatOps visibility for real-time triage (Slack Bot OAuth token stored in `sensitive_labels`). |
| **Tier 1 — Primary** | **HTTPS Webhook** (`webhook_tokenauth`) | `primary_webhooks` (names) + `alert_notification_secrets.webhook_urls` | Generic HTTPS integrations (Discord, Microsoft Teams, n8n, custom ticketing bridges). |
| **Tier 1 — Primary** | **Cloud Pub/Sub** (`pubsub`) | `pubsub_topic` (existing `projects/<id>/topics/<topic>`) | Event-driven automation (Cloud Run / Workflows remediation, custom escalation timers, audit sinks). Requires granting `roles/pubsub.publisher` to `service-<project-number>@gcp-sa-monitoring-notification.iam.gserviceaccount.com` on the topic. |
| **Tier 1 — Primary (BYO)** | **External pre-verified channels** | `primary_channel_ids` (`projects/<id>/notificationChannels/<id>`) | Console-verified channels that require interactive OAuth or device enrollment (Google Chat, Google Cloud Mobile App). |
| **Tier 2 — Escalation** | **Escalation Email** (`email`) | `alert_notification_channels.escalation_emails` | Secondary inbox or on-call alias notified on `CRITICAL` incidents (and `ERROR` when `alert_strategy.escalate_on_error = true`). |
| **Tier 2 — Escalation** | **PagerDuty** (`pagerduty`) | `enable_pagerduty = true` + `alert_notification_secrets.pagerduty_service_key` | Full on-call scheduling, phone/SMS paging, acknowledgment timers, and multi-level human escalation chains. |
| **Tier 2 — Escalation** | **Escalation Webhook** (`webhook_tokenauth`) | `escalation_webhooks` (names) + `alert_notification_secrets.webhook_urls` | Dedicated high-priority HTTPS endpoints (e.g., Opsgenie/Incident.io bridge or urgent pager webhook). |
| **Tier 2 — Escalation (BYO)** | **External pre-verified escalation channels** | `escalation_channel_ids` (`projects/<id>/notificationChannels/<id>`) | Console-verified SMS or Cloud Mobile App channels reserved strictly for high-severity escalations to prevent alert fatigue. |

If no channels are configured yet (default bootstrap state), OpenTofu still creates all 6 policies cleanly with `notification_channels = []` and omits `notification_channel_strategy` so incidents remain visible in **Cloud Monitoring → Alerting → Incidents** until channels are added.

### 8.3 Incident Alerting, Notification & Escalation Workflow

```mermaid
flowchart TD
    S["Signals: EU Logs, Cloud Run 5xx,<br/>OTel spanmetrics, Cloud Tasks, Cloud SQL"] --> E["Cloud Monitoring Policy Evaluation<br/>(error count >= threshold in window)"]
    E --> M{"Active Snooze<br/>(Maintenance Window)?"}
    M -- "Yes" --> Sup["Incident suppressed<br/>(no notification)"]
    M -- "No" --> Open["Incident OPENED<br/>(severity + Markdown runbook + deep links)"]

    Open --> Sev{"Incident Severity"}
    Sev -- "WARNING" --> T1W["Tier 1: Primary Channels<br/>(Email, Slack, Webhook, Pub/Sub)<br/>Re-notify every 4 h"]
    Sev -- "ERROR" --> ErrEsc{"escalate_on_error?<br/>(dev: false, prod: true)"}
    ErrEsc -- "false" --> T1E["Tier 1: Primary Channels<br/>Re-notify every 1 h"]
    ErrEsc -- "true" --> T2["Tier 1 + Tier 2 Escalation<br/>(Escalation Email, PagerDuty,<br/>Escalation Webhook, SMS/Mobile)"]
    Sev -- "CRITICAL" --> T2C["Tier 1 + Tier 2 Escalation<br/>Re-notify every 30 min"]

    T2 --> PD["External On-Call Escalation<br/>(PagerDuty / Webhook / Pub/Sub)<br/>Ack timeout -> Phone/SMS -> Backup"]
    T2C --> PD

    T1W --> Triage["Operator Triage<br/>1. EU Logs Explorer (everlast-env-logs)<br/>2. Cloud Trace waterfall & code.*<br/>3. Observability dashboard"]
    T1E --> Triage
    PD --> Triage

    Triage --> Ack["Acknowledge in Console / PagerDuty<br/>(or apply google_monitoring_snooze)"]
    Ack --> Fix{"Condition cleared or<br/>no new errors for auto_close (1 h)?"}
    Fix -- "No (still firing)" --> Remind["Reminder Notification sent<br/>on severity renotify_interval"]
    Remind --> Triage
    Fix -- "Yes" --> Close["Incident CLOSED<br/>(CLOSED notification sent to channels)"]
```

#### Step-by-Step Incident Lifecycle

1. **Detection & Aggregation:** Cloud Monitoring continuously evaluates each policy over its `alignment_period` (`300s` by default for error counts, `60s` alignment / `120s` sustained duration for Cloud SQL `database/up`). Transient single-request glitches below the configured count threshold do not page anyone.
2. **Incident Opening & Runbook Delivery:** Once a threshold is breached (and no `google_monitoring_snooze` covers the policy), Cloud Monitoring opens an incident tagged with `severity`, `environment`, and `rule` labels, attaches the policy's Markdown triage runbook and deep links, and emits an `OPENED` notification.
3. **Tiered Notification Routing:**
   - **`WARNING`** incidents notify **Tier 1 (Primary)** channels only (`gcp_dependency_error`, `async_failures`).
   - **`ERROR`** incidents notify **Tier 1** in `dev`/`staging` (`escalate_on_error = false`) and **Tier 1 + Tier 2 (Escalation)** in `prod` (`escalate_on_error = true`).
   - **`CRITICAL`** incidents always notify **Tier 1 + Tier 2 (Escalation)** immediately (`critical_logs`, `database_unavailable`).
4. **Escalation & Reminder Cadence (What OpenTofu Covers vs. External Tools):**
   - **Native Cloud Monitoring via OpenTofu:** Google Cloud Monitoring does not include a built-in on-call rotation calendar or multi-person phone-tree escalation engine. Everything Cloud Monitoring supports natively is configured in OpenTofu: severity-based Tier-1 vs. Tier-2 channel separation, `escalate_on_error` promotion, per-tier `notification_channel_strategy.renotify_interval` reminders (`1800s` / 30 min for `CRITICAL`, `3600s` / 1 h for `ERROR`, `14400s` / 4 h for `WARNING`; set `""` to disable reminders for a tier), `notification_prompts = ["OPENED", "CLOSED"]`, and declarative `google_monitoring_snooze` maintenance windows.
   - **Multi-Step Human / Automated Escalation:** For true timed escalation chains (e.g., primary responder does not acknowledge within 10 minutes → phone call → secondary responder), wire Tier 2 to **PagerDuty** (`enable_pagerduty = true`), an **Escalation Webhook** (`escalation_webhooks`), or **Cloud Pub/Sub** (`pubsub_topic`) driving a custom escalation/remediation workflow.
   - **Interactive Console-Only Channels:** SMS verification codes and Google Cloud Mobile App device pairing require interactive human verification in Cloud Console; once verified, pass their resource IDs via `primary_channel_ids` or `escalation_channel_ids` so OpenTofu attaches and manages them declaratively on every policy.
5. **Triage & Correlation:** Operators follow the notification's deep links straight into the EU Logs Explorer bucket (`everlast-<env>-logs`), follow `logging.googleapis.com/trace` into Cloud Trace (to inspect `@google/adk` / Vertex AI waterfalls and exact `code.file.path` / `code.line.number`), and inspect `everlast-<env>-observability` charts.
6. **Planned Maintenance Suppression (`google_monitoring_snooze`):** Before planned cutovers or migrations, add an entry to `alert_maintenance_snoozes` in `opentofu.auto.tfvars` (targeting `scope = "all"`, `scope = "non_critical"`, or specific `policy_keys`) and apply via OpenTofu so suppression windows are audited and versioned.
7. **Auto-Close & Recovery Notification:** When errors cease, PromQL policies close automatically after `max(270s, 2 × evaluation_interval)` and metric-threshold policies close automatically after `alert_strategy.auto_close` (`3600s` default — avoiding stale 7-day incidents on scale-to-zero Cloud Run services), dispatching a `CLOSED` notification to every notified channel.

### 8.4 Example `opentofu.auto.tfvars` Alerting Configuration

```hcl
alerting_enabled = true

# Optional: override default counts or severities
alert_thresholds = {
  critical_log_count         = 1
  error_log_count            = 5
  http_5xx_count             = 5
  gcp_dependency_error_count = 5
  task_failure_count         = 3
  render_failure_count       = 2
  alignment_period           = "300s"
  db_down_duration           = "120s"
}

alert_strategy = {
  auto_close                 = "3600s"  # Scale-to-zero friendly (1 h)
  critical_renotify_interval = "1800s"  # Remind every 30 min while open
  error_renotify_interval    = "3600s"  # Remind every 1 h while open
  warning_renotify_interval  = "14400s" # Remind every 4 h (set "" to disable)
  escalate_on_error          = false    # true by default in prod
}

alert_notification_channels = {
  primary_emails         = ["ops@example.com"]
  escalation_emails      = ["oncall@example.com"]
  slack_channel_name     = "#everlast-alerts"
  enable_pagerduty       = true
  primary_webhooks       = ["ops-bridge"]
  escalation_webhooks    = ["urgent-bridge"]
  # pubsub_topic           = "projects/<project>/topics/everlast-alerts"
  # escalation_channel_ids = ["projects/<project>/notificationChannels/<console-verified-sms-id>"]
}

# Keep strictly in gitignored opentofu.auto.tfvars or GitHub Environment secret OPENTOFU_TFVARS
alert_notification_secrets = {
  slack_auth_token      = "<slack-bot-oauth-token>"
  pagerduty_service_key = "<pagerduty-integration-key>"
  webhook_urls = {
    ops-bridge    = "https://hooks.example.com/primary?token=..."
    urgent-bridge = "https://hooks.example.com/escalation?token=..."
  }
}
```

### 8.5 Offline Alerting Verification

All alerting policies, EU log metrics, notification channels, routing tiers, validation constraints, and environment wiring (`dev` FinOps pause and OTel rollback guards) are verified offline with mocked providers in CI and locally:

```bash
tofu -chdir=infra/modules/observability test
tofu -chdir=infra/environments/dev test
```
