# [022-guest-invitation-access] T039 — Guest access compute wiring & fail-closed preconditions
# (FR-GA-04, FR-GA-06, D29, D31, CC-07, CC-08). Mocked plans only.
mock_provider "google" {}
mock_provider "google-beta" {}

variables {
  project_id                          = "everlast-test"
  environment                         = "dev"
  region                              = "europe-west4"
  api_image                           = "europe-west4-docker.pkg.dev/everlast-test/everlast/api:test"
  worker_image                        = "europe-west4-docker.pkg.dev/everlast-test/everlast/worker:test"
  api_service_account_email           = "api@everlast-test.iam.gserviceaccount.com"
  worker_service_account_email        = "worker@everlast-test.iam.gserviceaccount.com"
  tasks_invoker_service_account_email = "tasks@everlast-test.iam.gserviceaccount.com"
  sql_connection_name                 = "everlast-test:europe-west4:everlast-dev-pg"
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
}

run "guest_access_disabled_by_default" {
  command = plan
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "GUEST_ACCESS_ENABLED"]) == "false"
    error_message = "GUEST_ACCESS_ENABLED must default to false."
  }
}

run "guest_access_enabled_requires_contact_email" {
  command = plan
  variables {
    guest_access_enabled = true
    guest_contact_email  = ""
  }
  expect_failures = [google_cloud_run_v2_service.api]
}

run "guest_access_enabled_wires_api_worker_and_web_env" {
  command = plan
  variables {
    guest_access_enabled     = true
    guest_contact_email      = "owner@example.com"
    guest_idle_pause_minutes = 30
    guest_session_secret_id  = "everlast-dev-guest-session-secret"
    mount_secrets            = true
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "GUEST_ACCESS_ENABLED"]) == "true"
    error_message = "everlast-api must receive GUEST_ACCESS_ENABLED=true."
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "GUEST_CONTACT_EMAIL"]) == "owner@example.com"
    error_message = "everlast-api must receive GUEST_CONTACT_EMAIL."
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "CLOUD_SQL_INSTANCE_NAME"]) == "everlast-dev-pg"
    error_message = "everlast-api must receive CLOUD_SQL_INSTANCE_NAME."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.web.template[0].containers[0].env : e.value if e.name == "GUEST_CONTACT_EMAIL"]) == "owner@example.com"
    error_message = "everlast-web must receive GUEST_CONTACT_EMAIL."
  }
  # The secret signs guest sessions. Only everlast-api may read it, so only everlast-api may mount it (T053).
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value_source[0].secret_key_ref[0].secret if e.name == "GUEST_SESSION_SECRET"]) == "everlast-dev-guest-session-secret"
    error_message = "everlast-api must mount GUEST_SESSION_SECRET."
  }
  assert {
    condition = length(concat(
      [for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).env : e if e.name == "GUEST_SESSION_SECRET"],
      [for e in google_cloud_run_v2_service.web.template[0].containers[0].env : e if e.name == "GUEST_SESSION_SECRET"],
    )) == 0
    error_message = "everlast-worker and everlast-web must not mount GUEST_SESSION_SECRET: their service accounts cannot read it."
  }
}
