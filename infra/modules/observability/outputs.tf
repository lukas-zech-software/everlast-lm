output "app_logs_bucket" {
  description = "EU log bucket holding the application logs."
  value       = google_logging_project_bucket_config.app_logs.bucket_id
}

output "dashboard_id" {
  description = "Cloud Monitoring dashboard resource ID."
  value       = google_monitoring_dashboard.observability.id
}

output "metrics_backend" {
  description = "Metrics backend the dashboard and PromQL alert rules query."
  value       = var.metrics_backend
}

output "log_metric_names" {
  description = "EU bucket-scoped log-based error counter metric names."
  value = {
    critical_logs = google_logging_metric.critical_log_count.name
    error_logs    = google_logging_metric.error_log_count.name
  }
}

output "alert_policy_names" {
  description = "Cloud Monitoring alert policy resource names by rule key."
  value       = { for k, v in local.alert_policy_meta : k => v.name }
}

output "notification_channel_names" {
  description = "Configured Cloud Monitoring notification channel resource names grouped by routing tier."
  value = {
    primary    = local.primary_channels
    escalation = local.escalation_channels
  }
}

output "alerting_summary" {
  description = "Effective error alerting configuration summary (enabled state, severities, thresholds, and routing counts)."
  value = {
    enabled = {
      master               = var.alerting_enabled
      gcp_dependency_error = var.alerting_enabled && var.otel_enabled
      database_unavailable = var.alerting_enabled && var.db_active
    }
    severities = var.alert_severities
    thresholds = var.alert_thresholds
    strategy   = var.alert_strategy
    channel_counts = {
      primary    = length(local.primary_channels)
      escalation = length(local.escalation_channels)
      critical   = length(local.critical_channels)
      error      = length(local.error_channels)
      warning    = length(local.warning_channels)
    }
    snooze_count = length(var.alert_maintenance_snoozes)
  }
}
