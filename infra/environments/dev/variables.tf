variable "project_id" {
  description = "Google Cloud project ID for the dev environment."
  type        = string
}

variable "region" {
  description = "EU Google Cloud region (D3: defaults to europe-west4)."
  type        = string
  default     = "europe-west4"
}

variable "tasks_location" {
  description = "EU Google Cloud region for Cloud Tasks queues (europe-west4 does not support Cloud Tasks; defaults to europe-west1)."
  type        = string
  default     = "europe-west1"
}

variable "enable_project_services" {
  description = "Explicit project-owner approval gate for enabling billable Google Cloud APIs (defaults to false). Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = bool
}

variable "enable_model_armor" {
  description = "Whether to enable Model Armor in v1.0 (optional in v1.0, mandatory from v3.0)."
  type        = bool
  default     = false
}

variable "enable_identity_platform" {
  description = "Whether to manage Identity Platform OIDC/SAML configuration (D6, NFR-SEC-02)."
  type        = bool
  default     = true
}

variable "enable_github_wif" {
  description = "Whether to provision the GitHub Actions Workload Identity Pool and OIDC Provider."
  type        = bool
  default     = false
}

variable "github_repository" {
  description = "GitHub repository in owner/repo format for Workload Identity Federation."
  type        = string
  default     = "lukas-zech-software/everlast-lm"
}

variable "authorized_domains" {
  description = "Authorized domains for Identity Platform OIDC/SAML callbacks. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = list(string)
}

variable "cors_allowed_origins" {
  description = "Allowed origins for browser direct signed-URL uploads to the workspace GCS bucket. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = list(string)
}

variable "additional_web_origins" {
  description = "Optional custom frontend origins (e.g. mapped domains) allowed by everlast-api CORS, the upload bucket CORS, and Identity Platform authorized domains."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for origin in var.additional_web_origins : can(regex("^https://[^/?#]+$", origin))])
    error_message = "Each additional_web_origins entry must be an absolute https:// origin without a path, query, fragment, or trailing slash."
  }
}

variable "db_tier" {
  description = "Cloud SQL dedicated-core machine tier (D1, D4: db-custom-1-3840 minimum for exact pgvector search, D35)."
  type        = string
  default     = "db-custom-1-3840"
}

variable "db_availability_type" {
  description = "Cloud SQL availability type (ZONAL for dev/demo cost optimization)."
  type        = string
  default     = "ZONAL"
}

variable "db_disk_size_gb" {
  description = "Cloud SQL initial SSD disk size in GB."
  type        = number
  default     = 20
}

variable "db_activation_policy" {
  description = "Cloud SQL activation policy (ALWAYS while active, NEVER to pause between demo sessions per §5.4)."
  type        = string
  default     = "ALWAYS"
}

variable "api_image" {
  description = "Container image URI for everlast-api. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = string

  validation {
    condition     = !startswith(var.api_image, "us-docker.pkg.dev/cloudrun/container/hello") && can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/[a-z0-9._-]+/[a-z0-9._/-]+(:[A-Za-z0-9._-]+|@sha256:[a-f0-9]{64})$", var.api_image))
    error_message = "api_image must be a real Artifact Registry image (REGION-docker.pkg.dev/PROJECT/REPO/IMAGE:TAG or @sha256:DIGEST); placeholders and the Cloud Run hello image would replace dev (F1)."
  }
}

variable "worker_image" {
  description = "Container image URI for everlast-worker. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = string

  validation {
    condition     = !startswith(var.worker_image, "us-docker.pkg.dev/cloudrun/container/hello") && can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/[a-z0-9._-]+/[a-z0-9._/-]+(:[A-Za-z0-9._-]+|@sha256:[a-f0-9]{64})$", var.worker_image))
    error_message = "worker_image must be a real Artifact Registry image (REGION-docker.pkg.dev/PROJECT/REPO/IMAGE:TAG or @sha256:DIGEST); placeholders and the Cloud Run hello image would replace dev (F1)."
  }
}

variable "api_min_instances" {
  description = "Minimum instances for everlast-api (0 for scale-to-zero per D4; 1 during live demos per §5.5)."
  type        = number
  default     = 0
}

variable "api_max_instances" {
  description = "Maximum instances for everlast-api. Must be 1 (D16): running chat generations are cancelled in process, the ready-source watcher polls in process, and the restart sweeps assume one instance."
  type        = number
  default     = 1
}

variable "worker_max_instances" {
  description = "Maximum instances for everlast-worker."
  type        = number
  default     = 5
}

variable "mount_secrets" {
  description = "Whether Secret Manager secret versions have been populated and should be mounted into Cloud Run. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = bool
}

variable "max_sources_per_notebook" {
  description = "Configurable N_max sources per notebook (FR-WM-07: 50 in v1 baseline, up to 300)."
  type        = number
  default     = 50
}

variable "max_notebooks_per_user" {
  description = "Configurable max notebooks per user (FR-WM-07: 100 in v1 baseline)."
  type        = number
  default     = 100
}

variable "deletion_protection" {
  description = "Whether to enable deletion protection on Cloud SQL, Cloud Run, and GCS."
  type        = bool
  default     = false
}

variable "enable_email_password_sign_in" {
  description = "Dev PoC: Identity Platform email/password sign-in for stakeholders (owner decision 2026-10-20)."
  type        = bool
  default     = true
}

variable "enable_v3_code_execution" {
  description = "Owner-approval gate for the FR-GC-08 managed Code Execution sandbox (Agent Platform; specs/010)."
  type        = bool
  default     = false
}

variable "code_execution_reasoning_engine" {
  description = "Existing bare Agent Engine parent (alternative to managed creation): projects/<p>/locations/europe-west4/reasoningEngines/<id>."
  type        = string
  default     = ""
}

# Package 3.1 (FR-SI-01/05, specs/009): public configuration only; owner-approved enablement remains separate.
variable "enable_v3_ingestion" {
  description = "Owner-approval gate for v3 ingestion APIs and worker wiring (Speech V2, Drive, YouTube; FR-SI-01 Subset B)."
  type        = bool
  default     = false
}

variable "render_image" {
  description = "everlast-render job image (Package 3.1, specs/009); empty skips the job."
  type        = string
  default     = ""
}

variable "model_armor_template_id" {
  description = "Existing Model Armor local template ID (not a full resource path); mutually exclusive with create_model_armor_template (FR-SI-01/05)."
  type        = string
  default     = ""

  validation {
    condition     = !strcontains(var.model_armor_template_id, "/") && trimspace(var.model_armor_template_id) == var.model_armor_template_id
    error_message = "model_armor_template_id must be a local template ID, not a full resource path or padded value."
  }
}

variable "google_oauth_client_id" {
  description = "OAuth client ID for delegated per-user Google Drive access (D11)."
  type        = string
  default     = ""
}

variable "google_picker_api_key" {
  description = "Public Picker API key (specs/009 T055)."
  type        = string
  default     = ""
}

variable "google_picker_app_id" {
  description = "Picker app ID / project number (specs/009 T055)."
  type        = string
  default     = ""
}

variable "drive_webhook_address" {
  description = "Public HTTPS /webhooks/google-drive address for Drive change channels (specs/009 T054)."
  type        = string
  default     = ""
}

variable "create_model_armor_template" {
  description = "Default-off proposal to manage the EU prompt-injection/jailbreak screening template; requires ingestion enablement and excludes an existing template ID (FR-SI-01/05)."
  type        = bool
  default     = false
}

variable "create_code_execution_parent_runtime" {
  description = "Default-off managed bare Agent Engine parent proposal; requires enable_v3_code_execution and excludes code_execution_reasoning_engine (FR-GC-08)."
  type        = bool
  default     = false
}

variable "web_image" {
  description = "Container image URI for everlast-web. Required: set it in the gitignored tfvars (F1); a missing value fails the plan."
  type        = string

  validation {
    condition     = !startswith(var.web_image, "us-docker.pkg.dev/cloudrun/container/hello") && can(regex("^[a-z0-9-]+-docker\\.pkg\\.dev/[a-z0-9-]+/[a-z0-9._-]+/[a-z0-9._/-]+(:[A-Za-z0-9._-]+|@sha256:[a-f0-9]{64})$", var.web_image))
    error_message = "web_image must be a real Artifact Registry image (REGION-docker.pkg.dev/PROJECT/REPO/IMAGE:TAG or @sha256:DIGEST); placeholders and the Cloud Run hello image would replace dev (F1)."
  }
}

variable "web_max_instances" {
  description = "Maximum instances for everlast-web."
  type        = number
  default     = 3
}

variable "mount_delegated_oauth_secret" {
  description = "Mount the delegated Drive OAuth client secret; set only after adding its first version (FR-SI-01)."
  type        = bool
  default     = false
}

variable "otel_enabled" {
  description = "Run the OpenTelemetry collector sidecar on api and worker ([021-observability-telemetry], FR-033); false is the rollback (FR-010)."
  type        = bool
  default     = true
}

variable "telemetry_content_mode" {
  description = "DEV-10 (D29): full logs and traces complete error details and GenAI content during development. Set redacted (or remove this variable) to close DEV-10; it blocks every production release (SRS §5.4)."
  type        = string
  default     = "full"
}

variable "otel_metrics_backend" {
  description = "Backend of the collector-derived metrics: telemetry_api (default) or managed_prometheus (research R2 fallback)."
  type        = string
  default     = "telemetry_api"

  validation {
    condition     = contains(["telemetry_api", "managed_prometheus"], var.otel_metrics_backend)
    error_message = "otel_metrics_backend must be telemetry_api or managed_prometheus."
  }
}

variable "alerting_enabled" {
  description = "Master switch for Cloud Monitoring error alerting policies (defaults to true)."
  type        = bool
  default     = true
}

variable "alert_thresholds" {
  description = "Error count thresholds and evaluation windows for dev Cloud Monitoring alerting policies."
  type = object({
    critical_log_count         = optional(number, 1)
    error_log_count            = optional(number, 5)
    http_5xx_count             = optional(number, 5)
    gcp_dependency_error_count = optional(number, 5)
    task_failure_count         = optional(number, 3)
    render_failure_count       = optional(number, 2)
    alignment_period           = optional(string, "300s")
    db_down_duration           = optional(string, "120s")
  })
  default = {}
}

variable "alert_severities" {
  description = "Cloud Monitoring incident severity (CRITICAL, ERROR, WARNING) per error alerting rule."
  type = object({
    critical_logs        = optional(string, "CRITICAL")
    error_logs           = optional(string, "ERROR")
    http_5xx             = optional(string, "ERROR")
    gcp_dependency_error = optional(string, "WARNING")
    async_failures       = optional(string, "WARNING")
    database_unavailable = optional(string, "CRITICAL")
  })
  default = {}
}

variable "alert_strategy" {
  description = "Incident lifecycle, re-notification cadence, and tier-2 escalation settings."
  type = object({
    auto_close                 = optional(string, "3600s")
    critical_renotify_interval = optional(string, "1800s")
    error_renotify_interval    = optional(string, "3600s")
    warning_renotify_interval  = optional(string, "14400s")
    escalate_on_error          = optional(bool, false)
  })
  default = {}
}

variable "alert_notification_channels" {
  description = "Non-sensitive Primary (Tier 1) and Escalation (Tier 2) notification channel definitions."
  type = object({
    primary_emails         = optional(list(string), [])
    escalation_emails      = optional(list(string), [])
    slack_channel_name     = optional(string, "")
    enable_pagerduty       = optional(bool, false)
    primary_webhooks       = optional(list(string), [])
    escalation_webhooks    = optional(list(string), [])
    pubsub_topic           = optional(string, "")
    primary_channel_ids    = optional(list(string), [])
    escalation_channel_ids = optional(list(string), [])
  })
  default = {}
}

variable "alert_notification_secrets" {
  description = "Sensitive credentials for Slack, PagerDuty, and HTTPS webhook notification channels."
  type = object({
    slack_auth_token      = optional(string, "")
    pagerduty_service_key = optional(string, "")
    webhook_urls          = optional(map(string), {})
  })
  default   = {}
  sensitive = true
}

variable "alert_maintenance_snoozes" {
  description = "Optional declarative Cloud Monitoring snoozes for planned maintenance windows (RFC 3339 timestamps)."
  type = map(object({
    display_name = string
    start_time   = string
    end_time     = string
    scope        = optional(string, "all")
    policy_keys  = optional(list(string), [])
  }))
  default = {}

}

variable "guest_access_enabled" {
  description = "Package 4.5.8 (FR-GA-01..06, D31): enables time-limited guest demo invitations and lazy Cloud SQL wake/auto-pause."
  type        = bool
  default     = false
}

variable "guest_contact_email" {
  description = "Owner contact email displayed to guests on disclaimer, quota-exhausted, expired, and invalid screens (FR-GA-06)."
  type        = string
  default     = ""
}

variable "guest_idle_pause_minutes" {
  description = "Minutes of zero authenticated traffic and zero active jobs before Cloud SQL auto-pauses (FR-GA-04, Q3 -> A)."
  type        = number
  default     = 30
}

variable "enable_bi_bigquery" {
  description = "Opt-in Business Intelligence BigQuery Data Product (linked EU log dataset + everlast_bi_dev views). Default false."
  type        = bool
  default     = false
}

variable "bi_billing_export_table" {
  description = "Optional BigQuery Cloud Billing export table (<dataset>.<table>) for everlast_bi_dev.v_cloud_costs_daily."
  type        = string
  default     = ""
}

variable "bi_trace_linked_dataset_id" {
  description = "Optional BigQuery linked dataset ID for the EU _Trace bucket used by everlast_bi_dev.v_ai_usage_daily."
  type        = string
  default     = ""
}
