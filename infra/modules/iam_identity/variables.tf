variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "environment" {
  description = "Deployment environment name (e.g. dev, staging, prod)."
  type        = string
}

variable "region" {
  description = "Default Google Cloud region (must be EU, e.g. europe-west4 per D3)."
  type        = string
}

variable "github_repository" {
  description = "GitHub repository in owner/repo format allowed to authenticate via Workload Identity Federation (e.g. lukas-zech-software/everlast-lm)."
  type        = string
  default     = "lukas-zech-software/everlast-lm"
}

variable "enable_github_wif" {
  description = "Whether to provision the GitHub Actions Workload Identity Pool and OIDC Provider in this environment."
  type        = bool
  default     = false
}

variable "enable_identity_platform" {
  description = "Whether to manage the Identity Platform project configuration (D6, NFR-SEC-02)."
  type        = bool
  default     = true
}

variable "authorized_domains" {
  description = "List of authorized domains for Identity Platform OIDC/SAML callbacks."
  type        = list(string)
  default     = ["localhost"]
}

variable "enable_model_armor" {
  description = "Whether to grant Model Armor user permissions to API and worker service accounts."
  type        = bool
  default     = false
}

variable "enable_email_password_sign_in" {
  description = "Enable Identity Platform email/password sign-in (dev PoC only; D6 keeps OIDC/SAML for staging/prod)."
  type        = bool
  default     = false
}

variable "enable_v3_ingestion" {
  description = "Grants the worker Speech-to-Text V2 access for v3 audio/video ingestion (FR-SI-01 Subset B; owner approval)."
  type        = bool
  default     = false
}

variable "project_number" {
  description = "Google Cloud project number, used in IAM conditions on Secret Manager resource names."
  type        = string
  default     = ""
}

variable "otel_metrics_backend" {
  description = "Backend of the collector's derived metrics ([021-observability-telemetry] T073, research R2): managed_prometheus also grants roles/monitoring.metricWriter."
  type        = string
  default     = "telemetry_api"

  validation {
    condition     = contains(["telemetry_api", "managed_prometheus"], var.otel_metrics_backend)
    error_message = "otel_metrics_backend must be telemetry_api or managed_prometheus."
  }
}

variable "guest_access_enabled" {
  description = "Package 4.5.8 (FR-GA-04, D31): grants api-sa the minimal SQL lifecycle custom role (cloudsql.instances.get, cloudsql.instances.update) for on-demand wake-up and idle auto-pause."
  type        = bool
  default     = false
}
