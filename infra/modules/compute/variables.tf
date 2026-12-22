variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "environment" {
  description = "Deployment environment name (e.g. dev, staging, prod)."
  type        = string
}

variable "region" {
  description = "EU Google Cloud region for Cloud Run services (e.g. europe-west4 per D3)."
  type        = string
}

variable "api_image" {
  description = "Container image URI for everlast-api (apps/api/Dockerfile)."
  type        = string
}

variable "worker_image" {
  description = "Container image URI for everlast-worker (Ingestion + Source Guide + Studio plugins)."
  type        = string
}

variable "api_service_account_email" {
  description = "Runtime service account email for everlast-api."
  type        = string
}

variable "worker_service_account_email" {
  description = "Runtime service account email for everlast-worker."
  type        = string
}

variable "tasks_invoker_service_account_email" {
  description = "Service account email used by Cloud Tasks OIDC push to invoke everlast-worker."
  type        = string
}

variable "sql_connection_name" {
  description = "Cloud SQL Connector connection name (project:region:instance)."
  type        = string
}

variable "database_name" {
  description = "PostgreSQL database name."
  type        = string
}

variable "api_db_iam_username" {
  description = "Cloud SQL IAM database username for everlast-api."
  type        = string
}

variable "worker_db_iam_username" {
  description = "Cloud SQL IAM database username for everlast-worker."
  type        = string
}

variable "workspace_bucket_name" {
  description = "Cloud Storage bucket name for uploads, normalized text, and Studio artifacts."
  type        = string
}

variable "ingestion_queue_name" {
  description = "Cloud Tasks queue name for ingestion jobs."
  type        = string
}

variable "studio_queue_name" {
  description = "Cloud Tasks queue name for Studio generator jobs."
  type        = string
}

variable "document_ai_layout_processor_name" {
  description = "Full resource name of the Document AI Layout Parser processor (FR-SI-01 Subset A)."
  type        = string
}

variable "secret_ids" {
  description = "Map of logical secret keys to Secret Manager secret IDs."
  type        = map(string)
}

variable "mount_secrets" {
  description = "Whether Secret Manager secret versions have been populated and should be mounted into Cloud Run."
  type        = bool
  default     = false
}

variable "api_min_instances" {
  description = "Minimum instances for everlast-api (0 for scale-to-zero per D4; set to 1 only during live demos per §5.5)."
  type        = number
  default     = 0
}

variable "api_max_instances" {
  description = "Maximum instances for everlast-api. Must be 1 while D16 holds (precondition in modules/compute)."
  type        = number
  default     = 1
}

variable "worker_max_instances" {
  description = "Maximum instances for everlast-worker."
  type        = number
  default     = 10
}

variable "allow_public_api_ingress" {
  description = "Whether to grant roles/run.invoker to allUsers on everlast-api (application layer validates OIDC/SAML tokens per NFR-SEC-02)."
  type        = bool
  default     = true
}

variable "max_sources_per_notebook" {
  description = "Configurable N_max quota per notebook (FR-WM-07: 50 in v1 baseline, up to 300)."
  type        = number
  default     = 50

  validation {
    condition     = var.max_sources_per_notebook >= 50 && var.max_sources_per_notebook <= 300
    error_message = "max_sources_per_notebook must be between 50 and 300 (FR-WM-07)."
  }
}

variable "max_notebooks_per_user" {
  description = "Configurable max notebooks per user (FR-WM-07: 100 in v1 baseline, up to 500 in v6)."
  type        = number
  default     = 100
}

variable "deletion_protection" {
  description = "Whether to enable Cloud Run deletion protection."
  type        = bool
  default     = false
}

variable "labels" {
  description = "Common resource labels."
  type        = map(string)
  default     = {}
}

variable "identity_platform_api_key" {
  description = "Public Identity Platform web API key used by the browser sign-in (not a model API key; D6)."
  type        = string
  default     = ""
}

variable "identity_platform_provider_id" {
  description = "Identity Platform OIDC/SAML provider ID for corporate sign-in (for example oidc.corporate or saml.corporate; D6)."
  type        = string
  default     = "oidc.corporate"
}

variable "tasks_location" {
  description = "Cloud Tasks queue location used by the API to enqueue worker drain tasks (Cloud Tasks has no europe-west4 location; EU per D3)."
  type        = string
  default     = "europe-west1"
}

variable "render_image" {
  description = "Container image of the everlast-render job (specs/009); empty skips the job (Office/audio adapters then fail clearly)."
  type        = string
  default     = ""
}

variable "render_service_account_email" {
  description = "Service account the everlast-render job runs as."
  type        = string
  default     = ""
}

variable "enable_v3_ingestion" {
  description = "Wires Speech-to-Text V2, Model Armor and delegated Drive configuration into the worker (owner approval; specs/009)."
  type        = bool
  default     = false
}

variable "model_armor_template_id" {
  description = "Model Armor template ID in the region (fail-closed prompt-injection screening of external content)."
  type        = string
  default     = ""
}

variable "google_oauth_client_id" {
  description = "OAuth client ID for delegated per-user Drive access (D11); the client secret is a Secret Manager secret."
  type        = string
  default     = ""
}

variable "google_picker_api_key" {
  description = "Public browser API key restricted to the Google Picker API (specs/009 T055); not a model key."
  type        = string
  default     = ""
}

variable "google_picker_app_id" {
  description = "Google Cloud project number used as the Picker app ID (specs/009 T055)."
  type        = string
  default     = ""
}

variable "drive_webhook_address" {
  description = "Public HTTPS address of /webhooks/google-drive for Drive change channels (verified domain; specs/009 T054). Empty disables channels."
  type        = string
  default     = ""
}

variable "code_execution_env_vars" {
  description = "FR-GC-08 managed sandbox identifiers for the API (module code_execution; empty while disabled, specs/010)."
  type        = map(string)
  default     = {}
}

# [020-active-learning-cutover] FR-PL-02, FR-SI-01, D26: the split frontend and delegated Drive.
variable "web_image" {
  description = "Container image URI for everlast-web (apps/web/Dockerfile)."
  type        = string
}

variable "web_service_account_email" {
  description = "Runtime service account email for everlast-web (may only write logs)."
  type        = string
}

variable "web_max_instances" {
  description = "Maximum instances for everlast-web."
  type        = number
  default     = 3
}

variable "api_origin" {
  description = "Public origin of everlast-api (deterministic run.app URL)."
  type        = string
}

variable "web_origin" {
  description = "Public origin of everlast-web (deterministic run.app URL); the API always allows this browser origin."
  type        = string
}

variable "additional_web_origins" {
  description = "Optional custom frontend origins (e.g. mapped domains) allowed by everlast-api CORS alongside web_origin."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for origin in var.additional_web_origins : can(regex("^https://[^/?#]+$", origin))])
    error_message = "Each additional_web_origins entry must be an absolute https:// origin without a path, query, fragment, or trailing slash."
  }
}

variable "delegated_oauth_secret_id" {
  description = "Secret Manager ID of the delegated Drive OAuth client secret; empty until it has a version."
  type        = string
  default     = ""
}

# --- Telemetry collector sidecar ([021-observability-telemetry] T072; FR-033, FR-034, D28, research R1–R3) ---------

variable "otel_enabled" {
  description = "Run the OpenTelemetry collector sidecar on api and worker. false removes the sidecars and the OTEL_* environment, so the SDK stays a no-op (rollback, FR-010)."
  type        = bool
  default     = true
}

variable "telemetry_content_mode" {
  description = "DEV-10 (D29): EVERLAST_TELEMETRY_CONTENT on api, worker and render. redacted (default) is content-free telemetry (FR-030); full logs and traces complete error details and GenAI content, is allowed on dev only and blocks every production release (SRS §5.4)."
  type        = string
  default     = "redacted"
  validation {
    condition     = contains(["redacted", "full"], var.telemetry_content_mode)
    error_message = "telemetry_content_mode must be \"redacted\" or \"full\"."
  }
}

variable "otel_collector_image" {
  description = "Google-Built OpenTelemetry Collector image, pinned by digest (research R1). Upgrades change this value and rerun `pnpm telemetry:collector-validate`."
  type        = string
  default     = "us-docker.pkg.dev/cloud-ops-agents-artifacts/google-cloud-opentelemetry-collector/otelcol-google:0.166.0@sha256:0636f9e9b777de1ac52107ee3d527ba01ac58667b609638cccaa80d7e9c916f8"

  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.otel_collector_image))
    error_message = "The collector image must be pinned by digest."
  }
}

variable "otel_metrics_backend" {
  description = "Backend for the spanmetrics-derived metrics: telemetry_api (default) or managed_prometheus (exemplar fallback, research R2)."
  type        = string
  default     = "telemetry_api"

  validation {
    condition     = contains(["telemetry_api", "managed_prometheus"], var.otel_metrics_backend)
    error_message = "otel_metrics_backend must be telemetry_api or managed_prometheus."
  }
}

variable "otel_collector_cpu" {
  description = "CPU limit of each collector sidecar (plan default; tune after the cut-over if Cloud Run rejects the instance total)."
  type        = string
  default     = "0.5"
}

variable "otel_collector_memory" {
  description = "Memory limit of each collector sidecar; memory_limiter caps the collector at 128 MiB."
  type        = string
  default     = "256Mi"
}

# --- Guest Invitation & Time-Limited Demo Access (Package 4.5.8; FR-GA-01..06, D31) -------------------------------

variable "guest_access_enabled" {
  description = "Master switch for time-limited guest demo invitations and lazy Cloud SQL wake/auto-pause (FR-GA-01..06, D31)."
  type        = bool
  default     = false
}

variable "guest_contact_email" {
  description = "Owner contact email displayed to guests on disclaimer, quota-exhausted, expired, and invalid screens (FR-GA-06). Required when guest_access_enabled = true."
  type        = string
  default     = ""
}

variable "guest_idle_pause_minutes" {
  description = "Minutes of zero authenticated traffic and zero active jobs before Cloud SQL auto-pauses (FR-GA-04, Q3 -> A)."
  type        = number
  default     = 30

  validation {
    condition     = var.guest_idle_pause_minutes >= 5 && var.guest_idle_pause_minutes <= 240
    error_message = "guest_idle_pause_minutes must be between 5 and 240."
  }
}

variable "guest_session_secret_id" {
  description = "Secret Manager secret ID for GUEST_SESSION_SECRET on everlast-api (FR-GA-01, D31)."
  type        = string
  default     = ""
}

