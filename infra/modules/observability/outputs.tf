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
