# Traceability: Constitution Principle VI, D3, D6, NFR-SEC-01, NFR-SEC-02, FR-WM-04, FR-SI-01 (Subset A)
locals {
  name_prefix = "everlast-${var.environment}"
}

# 1. Dedicated Least-Privilege Service Accounts (docs/solution-architecture.md §5.1)
resource "google_service_account" "api" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-api-sa"
  display_name = "Everlast LM API & Chat Agent Service Account (${var.environment})"
  description  = "Runtime identity for everlast-api Cloud Run service (C1, C2, C3, C5)."
}

resource "google_service_account" "worker" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-worker-sa"
  display_name = "Everlast LM Ingestion & Studio Worker Service Account (${var.environment})"
  description  = "Runtime identity for everlast-worker Cloud Run service (C4, C7, C10)."
}

# everlast-render Cloud Run Job (FR-SI-01, specs/009): converts private source objects only; no database access.
resource "google_service_account" "render" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-render-sa"
  display_name = "Everlast LM render job (${var.environment})"
}

# everlast-web (FR-PL-02, D26): serves the frontend only; no data, database or secret access.
resource "google_service_account" "web" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-web-sa"
  display_name = "Everlast LM web app (${var.environment})"
}

resource "google_service_account" "tasks_invoker" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-tasks-sa"
  display_name = "Everlast LM Cloud Tasks OIDC Invoker (${var.environment})"
  description  = "Dedicated identity used by Cloud Tasks to push OIDC-authenticated requests to everlast-worker."
}

resource "google_service_account" "ci_deployer" {
  project      = var.project_id
  account_id   = "${local.name_prefix}-ci-sa"
  display_name = "Everlast LM CI/CD Deployer (${var.environment})"
  description  = "Keyless CI/CD identity assumed via Workload Identity Federation."
}

# 2. Project-level Least-Privilege IAM Bindings for everlast-api
locals {
  api_project_roles = toset(concat([
    "roles/aiplatform.user",       # Gemini & Embeddings on Agent Platform (NFR-SEC-01)
    "roles/cloudsql.client",       # Cloud SQL connector access (D1, D4)
    "roles/cloudsql.instanceUser", # IAM database authentication
    "roles/cloudtasks.enqueuer",   # Enqueue ingestion & Studio tasks (FR-SI-01, C-03)
    "roles/logging.logWriter",     # Structured JSON logs (§5.3)
    "roles/cloudtrace.agent",      # OpenTelemetry trace export (§5.3)
    "roles/firebaseauth.viewer",   # Identity Platform token revocation check (accounts:lookup; FR-WM-04, D6)
  ], local.telemetry_roles, var.enable_model_armor ? ["roles/modelarmor.user"] : []))

  worker_project_roles = toset(concat([
    "roles/aiplatform.user",       # Gemini, Embeddings & TTS on Agent Platform (NFR-SEC-01)
    "roles/documentai.apiUser",    # Document AI Layout Parser for scanned/tabular PDFs (FR-SI-01 Subset A)
    "roles/cloudsql.client",       # Cloud SQL connector access (D1, D4)
    "roles/cloudsql.instanceUser", # IAM database authentication
    "roles/logging.logWriter",     # Structured JSON logs (§5.3)
    "roles/cloudtrace.agent",      # OpenTelemetry trace export (§5.3)
  ], local.telemetry_roles, var.enable_model_armor ? ["roles/modelarmor.user"] : [], var.enable_v3_ingestion ? ["roles/speech.client"] : []))

  # [021-observability-telemetry] T073 (FR-033, CC-07, D28): the collector sidecars write traces and metrics to
  # telemetry.googleapis.com; only the managed_prometheus fallback (research R2) writes time series directly.
  telemetry_roles = concat(
    ["roles/telemetry.writer"],
    var.otel_metrics_backend == "managed_prometheus" ? ["roles/monitoring.metricWriter"] : [],
  )
}

resource "google_project_iam_member" "api_roles" {
  for_each = local.api_project_roles

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.api.email}"
}

resource "google_project_iam_member" "worker_roles" {
  for_each = local.worker_project_roles

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.worker.email}"
}

# Allow everlast-api to attach the tasks_invoker OIDC service account when enqueueing Cloud Tasks
resource "google_service_account_iam_member" "api_act_as_tasks_invoker" {
  service_account_id = google_service_account.tasks_invoker.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.api.email}"
}

# Allow everlast-api to sign short-lived GCS upload/download URLs (FR-WM-07, FR-SI-01)
resource "google_service_account_iam_member" "api_self_token_creator" {
  service_account_id = google_service_account.api.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.api.email}"
}

# 3. Identity Platform Configuration (D6, NFR-SEC-02: Generic OIDC/SAML ready)
resource "google_identity_platform_config" "auth" {
  count   = var.enable_identity_platform ? 1 : 0
  project = var.project_id

  autodelete_anonymous_users = true

  # D22 / DEV-06 (FR-WM-04): admins provision accounts; existing users still sign in.
  client {
    permissions {
      disabled_user_signup = true
    }
  }

  sign_in {
    allow_duplicate_emails = false

    anonymous {
      enabled = false
    }

    # Dev PoC (owner decision 2026-10-20): Identity Platform email/password lets stakeholders sign in without
    # an external OIDC/SAML IdP. Off by default; staging/prod keep corporate OIDC/SAML (D6).
    email {
      enabled           = var.enable_email_password_sign_in
      password_required = var.enable_email_password_sign_in
    }
  }

  authorized_domains = var.authorized_domains
}

# 4. Keyless GitHub Actions Workload Identity Federation (Constitution Principle VI)
resource "google_iam_workload_identity_pool" "github" {
  count                     = var.enable_github_wif ? 1 : 0
  project                   = var.project_id
  workload_identity_pool_id = "${local.name_prefix}-gh-pool"
  display_name              = "GitHub Actions Pool (${var.environment})"
  description               = "Keyless OIDC federation pool for GitHub Actions CI/CD."
}

resource "google_iam_workload_identity_pool_provider" "github" {
  count                              = var.enable_github_wif ? 1 : 0
  project                            = var.project_id
  workload_identity_pool_id          = google_iam_workload_identity_pool.github[0].workload_identity_pool_id
  workload_identity_pool_provider_id = "github-oidc"
  display_name                       = "GitHub Actions OIDC"

  attribute_mapping = {
    "google.subject"       = "assertion.sub"
    "attribute.actor"      = "assertion.actor"
    "attribute.repository" = "assertion.repository"
    "attribute.ref"        = "assertion.ref"
  }

  attribute_condition = "assertion.repository == '${var.github_repository}'"

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_wif_binding" {
  count              = var.enable_github_wif ? 1 : 0
  service_account_id = google_service_account.ci_deployer.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github[0].name}/attribute.repository/${var.github_repository}"
}

# The worker starts render executions that run as the render service account (specs/009 T013).
resource "google_service_account_iam_member" "worker_act_as_render" {
  service_account_id = google_service_account.render.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.worker.email}"
}

resource "google_project_iam_member" "render_roles" {
  for_each = toset(["roles/logging.logWriter"])
  project  = var.project_id
  role     = each.value
  member   = "serviceAccount:${google_service_account.render.email}"
}

resource "google_project_iam_member" "web_roles" {
  for_each = toset(["roles/logging.logWriter"])
  project  = var.project_id
  role     = each.value
  member   = "serviceAccount:${google_service_account.web.email}"
}

# Delegated Drive tokens (D11, FR-SI-01): the backend creates one `delegated-google-*` secret per connection and the
# worker reads it. IAM evaluates secret creation on the project, so a name condition cannot apply to it: the backend
# gets a role that only creates (empty) secrets, and adding or reading versions is limited to the name prefix.
resource "google_project_iam_custom_role" "delegated_secret_creator" {
  count       = var.enable_v3_ingestion ? 1 : 0
  project     = var.project_id
  role_id     = "everlast_${var.environment}_delegated_secret_creator"
  title       = "Everlast LM delegated secret creator (${var.environment})"
  permissions = ["secretmanager.secrets.create"]
}

resource "google_project_iam_member" "api_delegated_secret_creator" {
  count   = var.enable_v3_ingestion ? 1 : 0
  project = var.project_id
  role    = google_project_iam_custom_role.delegated_secret_creator[0].name
  member  = "serviceAccount:${google_service_account.api.email}"
}

locals {
  delegated_secret_grants = var.enable_v3_ingestion ? {
    "api-add"     = { role = "roles/secretmanager.secretVersionAdder", member = google_service_account.api.email }
    "api-read"    = { role = "roles/secretmanager.secretAccessor", member = google_service_account.api.email }
    "worker-read" = { role = "roles/secretmanager.secretAccessor", member = google_service_account.worker.email }
  } : {}
}

resource "google_project_iam_member" "delegated_secrets" {
  for_each = local.delegated_secret_grants

  project = var.project_id
  role    = each.value.role
  member  = "serviceAccount:${each.value.member}"

  condition {
    title       = "delegated-google-secrets-only"
    description = "Only per-user delegated token secrets"
    expression  = "resource.name.startsWith(\"projects/${var.project_number}/secrets/delegated-google-\")"
  }

  lifecycle {
    precondition {
      condition     = var.project_number != ""
      error_message = "project_number is required to limit delegated secret access to delegated-google-* (NFR-SEC-01)."
    }
  }
}

# Package 4.5.8 (FR-GA-04, D31, CC-07): minimal Cloud SQL lifecycle control (get/update activationPolicy only)
# granted exclusively to everlast-api-sa when guest access is enabled. everlast-web-sa remains logWriter-only.
resource "google_project_iam_custom_role" "sql_lifecycle" {
  count       = var.guest_access_enabled ? 1 : 0
  project     = var.project_id
  role_id     = "everlast_${var.environment}_sql_lifecycle"
  title       = "Everlast LM Cloud SQL lifecycle (${var.environment})"
  description = "Least-privilege role allowing everlast-api to start and pause Cloud SQL on demand (FR-GA-04, D31)."
  permissions = [
    "cloudsql.instances.get",
    "cloudsql.instances.update",
  ]
}

resource "google_project_iam_member" "api_sql_lifecycle" {
  count   = var.guest_access_enabled ? 1 : 0
  project = var.project_id
  role    = google_project_iam_custom_role.sql_lifecycle[0].name
  member  = "serviceAccount:${google_service_account.api.email}"
}
