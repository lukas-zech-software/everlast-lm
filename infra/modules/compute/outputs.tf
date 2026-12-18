output "api_service_name" {
  description = "Name of the everlast-api Cloud Run service."
  value       = google_cloud_run_v2_service.api.name
}

output "api_service_uri" {
  description = "Public HTTPS URI of the everlast-api Cloud Run service."
  value       = google_cloud_run_v2_service.api.uri
}

output "worker_service_name" {
  description = "Name of the everlast-worker Cloud Run service."
  value       = google_cloud_run_v2_service.worker.name
}

output "worker_service_uri" {
  description = "Internal HTTPS URI of the everlast-worker Cloud Run service."
  value       = google_cloud_run_v2_service.worker.uri
}

output "render_job_name" {
  description = "Name of the everlast-render Cloud Run Job (empty when not deployed)."
  value       = try(google_cloud_run_v2_job.render[0].name, "")
}

output "web_service_uri" {
  description = "Public HTTPS URI of the everlast-web Cloud Run service."
  value       = google_cloud_run_v2_service.web.uri
}

# DEV-10 (D29, FR-041): the deployed telemetry content mode.
output "telemetry_content_mode" {
  description = "EVERLAST_TELEMETRY_CONTENT of api, worker and render (DEV-10; full on dev only)."
  value       = var.telemetry_content_mode
}

# [021-observability-telemetry] T075 (FR-033): collector sidecar state, for the environment wiring tests.
output "otel_sidecars" {
  description = "Whether api and worker run the collector sidecar."
  value = {
    api    = contains([for c in google_cloud_run_v2_service.api.template[0].containers : c.name], "otel-collector")
    worker = contains([for c in google_cloud_run_v2_service.worker.template[0].containers : c.name], "otel-collector")
  }
}

output "otel_collector_config" {
  description = "Rendered collector configuration per service (contains no secrets)."
  value       = local.otel_config
}
