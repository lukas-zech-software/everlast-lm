# [021-observability-telemetry] T075 — telemetry wiring with defaults (FR-033, FR-035, D28).
# Mocked plans only: no credentials, provider calls or infrastructure changes.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      email = "runtime@everlast-test.iam.gserviceaccount.com"
      name  = "projects/everlast-test/serviceAccounts/runtime@everlast-test.iam.gserviceaccount.com"
    }
  }
}
mock_provider "google-beta" {}

# F1 / NFR-SEC-01 / D4: dev plans need the real tfvars; the Cloud Run hello placeholder is never deployable.
variables {
  project_id              = "everlast-test"
  api_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  worker_image            = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  web_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/web:test"
  mount_secrets           = true
  authorized_domains      = ["everlast-test.web.app"]
  cors_allowed_origins    = ["https://everlast-test.web.app"]
  enable_project_services = false
}

run "telemetry_is_on_by_default_without_new_required_inputs" {
  command = plan
  assert {
    condition     = output.telemetry.sidecars == { api = true, worker = true }
    error_message = "FR-033: api and worker run the collector sidecar by default."
  }
  assert {
    condition     = output.telemetry.app_logs_bucket == "everlast-dev-logs" && output.telemetry.metrics_backend == "telemetry_api"
    error_message = "FR-035, R4: the EU telemetry storage is part of the dev stack."
  }
  assert {
    condition     = output.telemetry.writer_roles == ["roles/telemetry.writer"]
    error_message = "FR-033, CC-07: the collectors write to the Telemetry API and nothing else."
  }
  assert {
    condition     = output.telemetry.content_mode == "full"
    error_message = "DEV-10, D29: dev runs the telemetry content mode full until the deviation is closed (SRS §5.4)."
  }
}

run "otel_can_be_switched_off_for_rollback" {
  command = plan
  variables {
    otel_enabled = false
  }
  assert {
    condition     = output.telemetry.sidecars == { api = false, worker = false }
    error_message = "FR-010: otel_enabled = false removes the sidecars, so the SDK stays a no-op."
  }
}

run "managed_prometheus_reaches_compute_iam_and_the_dashboard" {
  command = plan
  variables {
    otel_metrics_backend = "managed_prometheus"
  }
  assert {
    condition     = contains(output.telemetry.writer_roles, "roles/monitoring.metricWriter") && output.telemetry.metrics_backend == "managed_prometheus"
    error_message = "R2: the fallback grants monitoring.metricWriter."
  }
  assert {
    condition     = strcontains(output.telemetry.collector_config.worker, "googlemanagedprometheus") && strcontains(output.telemetry.collector_config.api, "googlemanagedprometheus")
    error_message = "R2: the collector exports derived metrics to Managed Service for Prometheus."
  }
}
