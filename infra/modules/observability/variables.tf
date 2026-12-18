variable "project_id" {
  description = "Google Cloud project ID hosting Everlast LM resources."
  type        = string
}

variable "environment" {
  description = "Deployment environment (dev, staging, prod); names the log bucket, sink and dashboard."
  type        = string
}

variable "region" {
  description = "EU region for the _Trace and log buckets (D3, research R4)."
  type        = string
  default     = "europe-west4"
}

variable "metrics_backend" {
  description = "Backend of the collector's derived metrics (research R2); selects the dashboard variant."
  type        = string
  default     = "telemetry_api"

  validation {
    condition     = contains(["telemetry_api", "managed_prometheus"], var.metrics_backend)
    error_message = "metrics_backend must be telemetry_api or managed_prometheus."
  }
}

variable "log_retention_days" {
  description = "Retention of the EU application-log bucket."
  type        = number
  default     = 30
}
