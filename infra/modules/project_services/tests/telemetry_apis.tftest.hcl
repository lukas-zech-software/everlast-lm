# [021-observability-telemetry] T070 — telemetry APIs (FR-033, D28 owner approval 2026-12-14).
# Mocked plans only: no credentials or provider calls.
mock_provider "google" {}

variables {
  project_id              = "everlast-disposable-test"
  enable_project_services = true
}

run "telemetry_and_observability_apis_are_enabled" {
  command = plan
  assert {
    condition     = contains(keys(google_project_service.v1_apis), "telemetry.googleapis.com") && contains(keys(google_project_service.v1_apis), "observability.googleapis.com")
    error_message = "FR-033: the collector exports to telemetry.googleapis.com; observability.googleapis.com pins the _Trace bucket."
  }
  assert {
    condition     = alltrue([for api in ["cloudtrace.googleapis.com", "logging.googleapis.com", "monitoring.googleapis.com"] : contains(keys(google_project_service.v1_apis), api)])
    error_message = "The existing trace, logging and monitoring APIs stay enabled."
  }
}

run "the_approval_gate_still_enables_nothing_by_default" {
  command = plan
  variables {
    enable_project_services = false
  }
  assert {
    condition     = length(google_project_service.v1_apis) == 0
    error_message = "Billable APIs stay behind the owner-approval gate."
  }
}
