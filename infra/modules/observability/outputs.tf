output "app_logs_bucket" {
  description = "EU log bucket holding the application logs."
  value       = google_logging_project_bucket_config.app_logs.bucket_id
}

output "dashboard_id" {
  description = "Cloud Monitoring dashboard resource ID."
  value       = google_monitoring_dashboard.observability.id
}

output "metrics_backend" {
  description = "Metrics backend the dashboard queries."
  value       = var.metrics_backend
}

output "bi_log_analytics_dashboard_id" {
  description = "Cloud Monitoring Log Analytics BI dashboard resource ID."
  value       = google_monitoring_dashboard.bi_log_analytics.id
}

output "bi_dataset_id" {
  description = "Curated EU BigQuery BI dataset ID (empty when enable_bi_bigquery = false)."
  value       = var.enable_bi_bigquery ? google_bigquery_dataset.bi[0].dataset_id : ""
}

output "logs_linked_dataset_id" {
  description = "Zero-copy BigQuery linked dataset ID for the EU application log bucket (empty when enable_bi_bigquery = false)."
  value       = var.enable_bi_bigquery ? google_logging_linked_dataset.app_logs[0].link_id : ""
}

output "console_urls" {
  description = "Direct Google Cloud Console links for Everlast LM dashboards, billing, logs, traces, errors, and BigQuery."
  value = {
    monitoring_dashboards = "https://console.cloud.google.com/monitoring/dashboards?project=${var.project_id}"
    billing_reports       = "https://console.cloud.google.com/billing/reports?project=${var.project_id}"
    trace_explorer        = "https://console.cloud.google.com/traces/explorer?project=${var.project_id}"
    log_analytics         = "https://console.cloud.google.com/logs/analytics?project=${var.project_id}"
    error_reporting       = "https://console.cloud.google.com/errors?project=${var.project_id}"
    bigquery_studio       = "https://console.cloud.google.com/bigquery?project=${var.project_id}"
  }
}
