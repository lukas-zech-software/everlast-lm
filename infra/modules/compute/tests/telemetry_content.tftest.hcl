# [021-observability-telemetry] T091 — development content mode (DEV-10, D29; FR-037, FR-040). Mocked plans only:
# no credentials or provider calls.
mock_provider "google" {}
mock_provider "google-beta" {}

variables {
  project_id                          = "everlast-test"
  environment                         = "dev"
  region                              = "europe-west4"
  api_image                           = "europe-west4-docker.pkg.dev/everlast-test/everlast/api:test"
  worker_image                        = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  api_service_account_email           = "api@everlast-test.iam.gserviceaccount.com"
  worker_service_account_email        = "worker@everlast-test.iam.gserviceaccount.com"
  tasks_invoker_service_account_email = "tasks@everlast-test.iam.gserviceaccount.com"
  sql_connection_name                 = "everlast-test:europe-west4:everlast"
  database_name                       = "everlast"
  api_db_iam_username                 = "api@everlast-test.iam"
  worker_db_iam_username              = "worker@everlast-test.iam"
  workspace_bucket_name               = "everlast-test-workspace"
  ingestion_queue_name                = "everlast-dev-ingestion-queue"
  studio_queue_name                   = "everlast-dev-studio-queue"
  document_ai_layout_processor_name   = "projects/everlast-test/locations/eu/processors/123"
  secret_ids                          = {}
  web_image                           = "europe-west4-docker.pkg.dev/everlast-test/everlast/web:test"
  web_service_account_email           = "web@everlast-test.iam.gserviceaccount.com"
  api_origin                          = "https://everlast-dev-api-123456789012.europe-west4.run.app"
  web_origin                          = "https://everlast-dev-web-123456789012.europe-west4.run.app"
  render_image                        = "europe-west4-docker.pkg.dev/everlast-test/everlast/render:test"
}

run "content_mode_defaults_to_redacted_on_every_service" {
  command = plan
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "EVERLAST_TELEMETRY_CONTENT"]) == "redacted"
    error_message = "FR-037: api runs the content mode redacted unless the environment sets full."
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).env : e.value if e.name == "EVERLAST_TELEMETRY_CONTENT"]) == "redacted"
    error_message = "FR-037: worker runs the content mode redacted unless the environment sets full."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_job.render[0].template[0].template[0].containers[0].env : e.value if e.name == "EVERLAST_TELEMETRY_CONTENT"]) == "redacted"
    error_message = "FR-037: render runs the content mode redacted unless the environment sets full."
  }
}

run "dev_may_run_full_content" {
  command = plan
  variables {
    telemetry_content_mode = "full"
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "EVERLAST_TELEMETRY_CONTENT"]) == "full" && one([for e in google_cloud_run_v2_job.render[0].template[0].template[0].containers[0].env : e.value if e.name == "EVERLAST_TELEMETRY_CONTENT"]) == "full"
    error_message = "DEV-10: dev passes the content mode full to every service."
  }
  assert {
    condition     = output.telemetry_content_mode == "full"
    error_message = "The module reports the content mode it deployed."
  }
}

run "staging_rejects_full_content" {
  command = plan
  variables {
    environment            = "staging"
    telemetry_content_mode = "full"
  }
  expect_failures = [google_cloud_run_v2_service.api]
}

run "prod_rejects_full_content" {
  command = plan
  variables {
    environment            = "prod"
    telemetry_content_mode = "full"
  }
  expect_failures = [google_cloud_run_v2_service.api]
}

run "unknown_content_modes_are_rejected" {
  command = plan
  variables {
    telemetry_content_mode = "verbose"
  }
  expect_failures = [var.telemetry_content_mode]
}
