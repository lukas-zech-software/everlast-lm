variable "project_id" {
  description = "Google Cloud project ID for the prod environment."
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
  description = "Explicit project-owner approval gate for enabling billable Google Cloud APIs (defaults to false)."
  type        = bool
  default     = false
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
  description = "Authorized domains for Identity Platform OIDC/SAML callbacks."
  type        = list(string)
  default     = ["app.everlast.example.com"]
}

variable "cors_allowed_origins" {
  description = "Allowed origins for browser direct signed-URL uploads to the workspace GCS bucket."
  type        = list(string)
  default     = ["https://app.everlast.example.com"]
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
  default     = "db-custom-2-7680"
}

variable "db_availability_type" {
  description = "Cloud SQL availability type (REGIONAL for production HA)."
  type        = string
  default     = "REGIONAL"
}

variable "db_disk_size_gb" {
  description = "Cloud SQL initial SSD disk size in GB."
  type        = number
  default     = 50
}

variable "db_activation_policy" {
  description = "Cloud SQL activation policy (ALWAYS while active)."
  type        = string
  default     = "ALWAYS"
}

variable "api_image" {
  description = "Container image URI for everlast-api."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "worker_image" {
  description = "Container image URI for everlast-worker."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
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
  default     = 20
}

variable "mount_secrets" {
  description = "Whether Secret Manager secret versions have been populated and should be mounted into Cloud Run."
  type        = bool
  default     = false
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
  default     = true
}

variable "web_image" {
  description = "Container image URI for everlast-web."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "otel_enabled" {
  description = "Run the OpenTelemetry collector sidecar on api and worker ([021-observability-telemetry], FR-033); false is the rollback (FR-010)."
  type        = bool
  default     = true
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
  description = "Error count thresholds and evaluation windows for prod Cloud Monitoring alerting policies (tighter error/5xx counts than dev)."
  type = object({
    critical_log_count         = optional(number, 1)
    error_log_count            = optional(number, 3)
    http_5xx_count             = optional(number, 3)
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
  description = "Incident lifecycle, re-notification cadence, and tier-2 escalation settings (prod escalates on both CRITICAL and ERROR by default)."
  type = object({
    auto_close                 = optional(string, "3600s")
    critical_renotify_interval = optional(string, "1800s")
    error_renotify_interval    = optional(string, "3600s")
    warning_renotify_interval  = optional(string, "14400s")
    escalate_on_error          = optional(bool, true)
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
  description = "Package 4.5.8 (FR-GA-01..06, D31): enables time-limited guest demo invitations."
  type        = bool
  default     = false
}

variable "guest_contact_email" {
  description = "Owner contact email displayed to guests (FR-GA-06)."
  type        = string
  default     = ""
}

variable "guest_idle_pause_minutes" {
  description = "Minutes of idle time before Cloud SQL auto-pauses (FR-GA-04)."
  type        = number
  default     = 30
}
