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

variable "labels" {
  description = "Common non-sensitive resource labels applied to BI datasets."
  type        = map(string)
  default     = {}
}

variable "enable_bi_bigquery" {
  description = "Opt-in Business Intelligence BigQuery Data Product (linked EU log dataset + everlast_bi_<env> curated views). Zero idle cost; default false."
  type        = bool
  default     = false
}

variable "bi_billing_export_table" {
  description = "Optional BigQuery table path (<dataset>.<table>) for Cloud Billing Export used by v_cloud_costs_daily when enable_bi_bigquery = true."
  type        = string
  default     = ""
}

variable "bi_trace_linked_dataset_id" {
  description = "Optional BigQuery linked dataset ID mapped to the EU _Trace observability bucket used by v_ai_usage_daily when enable_bi_bigquery = true."
  type        = string
  default     = ""
}
