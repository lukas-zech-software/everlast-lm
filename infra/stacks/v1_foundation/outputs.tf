output "required_apis" {
  description = "Google Cloud APIs required by Everlast LM v1.0."
  value       = module.project_services.required_apis
}

output "api_service_uri" {
  description = "Public HTTPS URL of everlast-api (backend)."
  value       = module.compute.api_service_uri
}

output "worker_service_uri" {
  description = "Internal HTTPS URL of everlast-worker."
  value       = module.compute.worker_service_uri
}

output "cloud_sql_connection_name" {
  description = "Cloud SQL PostgreSQL 16 connection name."
  value       = module.database.connection_name
}

output "workspace_bucket_name" {
  description = "Cloud Storage bucket name for uploads, normalized text, and Studio artifacts."
  value       = module.storage_secrets.workspace_bucket_name
}

output "artifact_registry_url" {
  description = "Docker Artifact Registry URL for Cloud Run images."
  value       = module.storage_secrets.artifact_registry_url
}

output "document_ai_layout_processor_name" {
  description = "Document AI Layout Parser processor resource name."
  value       = module.storage_secrets.document_ai_layout_processor_name
}

output "ingestion_queue_name" {
  description = "Cloud Tasks queue name for ingestion jobs."
  value       = module.async_tasks.ingestion_queue_name
}

output "studio_queue_name" {
  description = "Cloud Tasks queue name for Studio generator jobs."
  value       = module.async_tasks.studio_queue_name
}

output "service_accounts" {
  description = "Service account emails created for Everlast LM."
  value = {
    api           = module.iam_identity.api_service_account_email
    worker        = module.iam_identity.worker_service_account_email
    tasks_invoker = module.iam_identity.tasks_invoker_service_account_email
    ci_deployer   = module.iam_identity.ci_deployer_service_account_email
  }
}

output "workload_identity_provider_name" {
  description = "GitHub Actions Workload Identity Provider resource name (when enabled)."
  value       = module.iam_identity.workload_identity_provider_name
}

output "code_execution_reasoning_engine" {
  description = "Selected public bare Agent Engine parent resource name; no readiness or live sandbox result is implied (FR-GC-08)."
  value       = module.code_execution.reasoning_engine_name
}

output "web_service_uri" {
  description = "Public HTTPS URL of everlast-web (the application users open)."
  value       = module.compute.web_service_uri
}

output "api_origin" {
  description = "Deterministic API origin; the OAuth redirect URI is <origin>/api/connections/google-drive/callback."
  value       = local.api_origin
}

output "web_origin" {
  description = "Deterministic web origin; add it to the OAuth client and any Picker key referrer restriction."
  value       = local.web_origin
}

output "browser_origins" {
  description = "Browser origins allowed by the upload bucket, Identity Platform, and everlast-api CORS."
  value = {
    upload_cors        = local.cors_allowed_origins
    authorized_domains = local.authorized_domains
    api_cors_origins   = local.web_origins
  }
}

# [021-observability-telemetry] T075 (FR-033, FR-035): telemetry wiring summary.
output "telemetry" {
  description = "Collector sidecars, telemetry write roles, EU log bucket and metrics backend."
  value = {
    sidecars                      = module.compute.otel_sidecars
    collector_config              = module.compute.otel_collector_config
    writer_roles                  = module.iam_identity.telemetry_roles
    app_logs_bucket               = module.observability.app_logs_bucket
    metrics_backend               = module.observability.metrics_backend
    dashboard_id                  = module.observability.dashboard_id
    bi_log_analytics_dashboard_id = module.observability.bi_log_analytics_dashboard_id
    bi_dataset_id                 = module.observability.bi_dataset_id
    logs_linked_dataset_id        = module.observability.logs_linked_dataset_id
    console_urls                  = module.observability.console_urls
    content_mode                  = module.compute.telemetry_content_mode # DEV-10 (D29)
  }
}

output "alerting" {
  description = "Cloud Monitoring error alerting policies, EU log metrics, notification channels, and effective configuration."
  value = {
    log_metric_names           = module.observability.log_metric_names
    alert_policy_names         = module.observability.alert_policy_names
    notification_channel_names = module.observability.notification_channel_names
    summary                    = module.observability.alerting_summary
  }
}
