# [009-multimodal-ingestion-sync] T071, FR-SI-01, NFR-SEC-01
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

run "worker_can_read_operations_without_run_viewer" {
  command = plan
  assert {
    condition = (
      toset(google_project_iam_custom_role.render_operation_reader[0].permissions) == toset(["run.operations.get"]) &&
      google_project_iam_member.worker_render_operation_reader[0].member == "serviceAccount:${var.worker_service_account_email}" &&
      google_cloud_run_v2_job_iam_member.worker_render_executor[0].role == "roles/run.jobsExecutorWithOverrides"
    )
    error_message = "Polling by ID needs only operation get. Execution must remain job-scoped."
  }
}

run "no_polling_grant_without_render" {
  command = plan
  variables { render_image = "" }
  assert {
    condition     = length(google_project_iam_custom_role.render_operation_reader) == 0 && length(google_project_iam_member.worker_render_operation_reader) == 0
    error_message = "Omit the polling role and binding when render is disabled."
  }
}
