# [021-observability-telemetry] T068 — telemetry write roles (FR-033, CC-07, D28; contracts/infrastructure.md).
# Mocked plans only: no credentials or provider calls.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/everlast-disposable-test/serviceAccounts/fixture@everlast-disposable-test.iam.gserviceaccount.com"
      email = "fixture@everlast-disposable-test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_project_iam_custom_role" {
    defaults = { name = "projects/everlast-disposable-test/roles/everlast_dev_delegated_secret_creator" }
  }
}
variables {
  project_id               = "everlast-disposable-test"
  project_number           = "123456789012"
  environment              = "dev"
  region                   = "europe-west4"
  enable_identity_platform = true
  enable_v3_ingestion      = true
}
run "api_and_worker_write_telemetry_through_the_telemetry_api" {
  command = plan
  assert {
    condition     = contains(keys(google_project_iam_member.api_roles), "roles/telemetry.writer") && contains(keys(google_project_iam_member.worker_roles), "roles/telemetry.writer")
    error_message = "FR-033: the collectors of api and worker write to telemetry.googleapis.com."
  }
  assert {
    condition     = !contains(keys(google_project_iam_member.api_roles), "roles/monitoring.metricWriter") && !contains(keys(google_project_iam_member.worker_roles), "roles/monitoring.metricWriter")
    error_message = "CC-07: without managed_prometheus nothing writes Cloud Monitoring time series directly."
  }
  assert {
    condition     = !contains(concat(keys(google_project_iam_member.api_roles), keys(google_project_iam_member.worker_roles)), "roles/serviceusage.serviceUsageConsumer")
    error_message = "CC-07: no serviceUsageConsumer unless the cut-over shows USER_PROJECT_DENIED."
  }
  assert {
    condition     = toset(keys(google_project_iam_member.render_roles)) == toset(["roles/logging.logWriter"]) && toset(keys(google_project_iam_member.web_roles)) == toset(["roles/logging.logWriter"])
    error_message = "render and web run no collector and gain no telemetry role."
  }
}

run "managed_prometheus_adds_the_metric_writer" {
  command = plan
  variables {
    otel_metrics_backend = "managed_prometheus"
  }
  assert {
    condition     = contains(keys(google_project_iam_member.api_roles), "roles/monitoring.metricWriter") && contains(keys(google_project_iam_member.worker_roles), "roles/monitoring.metricWriter")
    error_message = "R2: the googlemanagedprometheus exporter writes time series with monitoring.metricWriter."
  }
  assert {
    condition     = contains(keys(google_project_iam_member.api_roles), "roles/telemetry.writer") && contains(keys(google_project_iam_member.worker_roles), "roles/telemetry.writer")
    error_message = "Traces and SDK metrics still use the Telemetry API."
  }
}
