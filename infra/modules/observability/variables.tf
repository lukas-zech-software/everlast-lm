variable "project_id" {
  description = "Google Cloud project ID hosting Everlast LM resources."
  type        = string
}

variable "environment" {
  description = "Deployment environment (dev, staging, prod); names the log bucket, sink, dashboard, and alerting resources."
  type        = string
}

variable "region" {
  description = "EU region for the _Trace and log buckets (D3, research R4)."
  type        = string
  default     = "europe-west4"
}

variable "metrics_backend" {
  description = "Backend of the collector's derived metrics (research R2); selects the dashboard and PromQL alert syntax."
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

variable "otel_enabled" {
  description = "Whether the OpenTelemetry collector sidecar is active; disables the OTel spanmetrics dependency error alert when false."
  type        = bool
  default     = true
}

variable "db_active" {
  description = "Whether Cloud SQL is expected to be running (db_activation_policy == ALWAYS); disables the Cloud SQL down alert during intentional FinOps pauses."
  type        = bool
  default     = true
}

variable "alerting_enabled" {
  description = "Master switch to enable or disable Everlast LM Cloud Monitoring error alerting policies without destroying notification channels or log metrics."
  type        = bool
  default     = true
}

variable "alert_thresholds" {
  description = "Error count thresholds and evaluation windows for Everlast LM Cloud Monitoring alerting policies."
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

  validation {
    condition = (
      var.alert_thresholds.critical_log_count >= 1 &&
      floor(var.alert_thresholds.critical_log_count) == var.alert_thresholds.critical_log_count &&
      var.alert_thresholds.error_log_count >= 1 &&
      floor(var.alert_thresholds.error_log_count) == var.alert_thresholds.error_log_count &&
      var.alert_thresholds.http_5xx_count >= 1 &&
      floor(var.alert_thresholds.http_5xx_count) == var.alert_thresholds.http_5xx_count &&
      var.alert_thresholds.gcp_dependency_error_count >= 1 &&
      floor(var.alert_thresholds.gcp_dependency_error_count) == var.alert_thresholds.gcp_dependency_error_count &&
      var.alert_thresholds.task_failure_count >= 1 &&
      floor(var.alert_thresholds.task_failure_count) == var.alert_thresholds.task_failure_count &&
      var.alert_thresholds.render_failure_count >= 1 &&
      floor(var.alert_thresholds.render_failure_count) == var.alert_thresholds.render_failure_count
    )
    error_message = "All error count thresholds in alert_thresholds must be positive integers (>= 1)."
  }

  validation {
    condition = (
      can(regex("^[0-9]+s$", var.alert_thresholds.alignment_period)) &&
      tonumber(trimsuffix(var.alert_thresholds.alignment_period, "s")) >= 60 &&
      tonumber(trimsuffix(var.alert_thresholds.alignment_period, "s")) <= 3600 &&
      can(regex("^[0-9]+s$", var.alert_thresholds.db_down_duration)) &&
      tonumber(trimsuffix(var.alert_thresholds.db_down_duration, "s")) >= 60 &&
      tonumber(trimsuffix(var.alert_thresholds.db_down_duration, "s")) <= 3600
    )
    error_message = "alignment_period and db_down_duration must be duration strings in seconds between 60s and 3600s (for example '300s')."
  }
}

variable "alert_severities" {
  description = "Cloud Monitoring incident severity (CRITICAL, ERROR, or WARNING) assigned to each error alerting rule."
  type = object({
    critical_logs        = optional(string, "CRITICAL")
    error_logs           = optional(string, "ERROR")
    http_5xx             = optional(string, "ERROR")
    gcp_dependency_error = optional(string, "WARNING")
    async_failures       = optional(string, "WARNING")
    database_unavailable = optional(string, "CRITICAL")
  })
  default = {}

  validation {
    condition = alltrue([
      for sev in [
        var.alert_severities.critical_logs,
        var.alert_severities.error_logs,
        var.alert_severities.http_5xx,
        var.alert_severities.gcp_dependency_error,
        var.alert_severities.async_failures,
        var.alert_severities.database_unavailable,
      ] : contains(["CRITICAL", "ERROR", "WARNING"], sev)
    ])
    error_message = "Every severity in alert_severities must be one of: CRITICAL, ERROR, WARNING."
  }
}

variable "alert_strategy" {
  description = "Incident lifecycle, re-notification cadence, and tier-2 escalation behavior for Cloud Monitoring alert policies."
  type = object({
    auto_close                 = optional(string, "3600s")
    critical_renotify_interval = optional(string, "1800s")
    error_renotify_interval    = optional(string, "3600s")
    warning_renotify_interval  = optional(string, "14400s")
    escalate_on_error          = optional(bool, false)
  })
  default = {}

  validation {
    condition = (
      can(regex("^[0-9]+s$", var.alert_strategy.auto_close)) &&
      tonumber(trimsuffix(var.alert_strategy.auto_close, "s")) >= 1800 &&
      tonumber(trimsuffix(var.alert_strategy.auto_close, "s")) <= 604800
    )
    error_message = "alert_strategy.auto_close must be a duration string in seconds between 1800s (30m) and 604800s (7d)."
  }

  validation {
    condition = alltrue([
      for interval in [
        var.alert_strategy.critical_renotify_interval,
        var.alert_strategy.error_renotify_interval,
        var.alert_strategy.warning_renotify_interval,
        ] : interval == "" ? true : (
        can(regex("^[0-9]+s$", interval)) &&
        tonumber(trimsuffix(interval, "s")) >= 1800 &&
        tonumber(trimsuffix(interval, "s")) <= 86400
      )
    ])
    error_message = "Each renotify_interval in alert_strategy must be \"\" (disabled) or a duration string in seconds between 1800s (30m) and 86400s (24h)."
  }
}

variable "alert_notification_channels" {
  description = "Non-sensitive notification channel definitions and external channel references split into Primary (Tier 1) and Escalation (Tier 2) tiers."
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

  validation {
    condition = alltrue([
      for email in concat(var.alert_notification_channels.primary_emails, var.alert_notification_channels.escalation_emails) :
      can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", email))
    ])
    error_message = "All entries in primary_emails and escalation_emails must be valid email addresses."
  }

  validation {
    condition = (
      length(setintersection(toset(var.alert_notification_channels.primary_emails), toset(var.alert_notification_channels.escalation_emails))) == 0 &&
      length(setintersection(toset(var.alert_notification_channels.primary_webhooks), toset(var.alert_notification_channels.escalation_webhooks))) == 0 &&
      length(setintersection(toset(var.alert_notification_channels.primary_channel_ids), toset(var.alert_notification_channels.escalation_channel_ids))) == 0
    )
    error_message = "Primary and escalation channel lists must be disjoint (do not list the same email, webhook name, or channel ID in both tiers)."
  }

  validation {
    condition = (
      var.alert_notification_channels.pubsub_topic == "" ||
      can(regex("^projects/[a-z][a-z0-9-]{4,28}[a-z0-9]/topics/[A-Za-z0-9._~%+-]+$", var.alert_notification_channels.pubsub_topic))
    )
    error_message = "alert_notification_channels.pubsub_topic must be empty or a full topic resource name (projects/<project>/topics/<topic>)."
  }

  validation {
    condition = alltrue([
      for id in concat(var.alert_notification_channels.primary_channel_ids, var.alert_notification_channels.escalation_channel_ids) :
      can(regex("^projects/[^/]+/notificationChannels/[^/]+$", id))
    ])
    error_message = "External notification channel IDs must follow projects/<project>/notificationChannels/<id>."
  }
}

variable "alert_notification_secrets" {
  description = "Sensitive credentials for Slack, PagerDuty, and HTTPS webhook notification channels (supply via gitignored opentofu.auto.tfvars or OPENTOFU_TFVARS)."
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

  validation {
    condition = alltrue([
      for _, snooze in var.alert_maintenance_snoozes :
      contains(["all", "non_critical"], snooze.scope) &&
      alltrue([
        for key in snooze.policy_keys :
        contains(["critical_logs", "error_logs", "http_5xx", "gcp_dependency_error", "async_failures", "database_unavailable"], key)
      ]) &&
      can(regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$", snooze.start_time)) &&
      can(regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$", snooze.end_time))
    ])
    error_message = "Each alert_maintenance_snoozes entry must use RFC 3339 start_time/end_time, scope 'all' or 'non_critical', and valid policy_keys."
  }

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
