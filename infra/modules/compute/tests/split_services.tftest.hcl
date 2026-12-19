# [020-active-learning-cutover] T031 — FR-PL-01, FR-PL-02, FR-SI-01, NFR-SEC-01, D26, D27.
# Mocked plans only: no credentials, provider calls or infrastructure changes.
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
}

run "backend_uses_its_own_image_and_allows_only_the_web_origin" {
  command = plan
  assert {
    condition     = google_cloud_run_v2_service.api.template[0].containers[0].image == var.api_image
    error_message = "FR-PL-01: the backend service must run the backend image."
  }
  assert {
    condition     = !contains([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name], "SERVICE_ROLE")
    error_message = "The backend image has no SERVICE_ROLE."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "CORS_ORIGIN"]) == var.web_origin
    error_message = "FR-PL-02: the backend must allow the web origin."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "PUBLIC_BASE_URL"]) == var.api_origin
    error_message = "FR-SI-01: the backend needs its public origin for the OAuth redirect URI."
  }
  assert {
    condition     = alltrue([for name in ["WORKER_INTERNAL_URL", "CLOUD_TASKS_INGESTION_QUEUE", "CLOUD_TASKS_INVOKER_SA_EMAIL", "CLOUD_TASKS_LOCATION"] : contains([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name], name)])
    error_message = "FR-SI-01: the backend must be able to wake the worker."
  }
  assert {
    condition     = length([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name if startswith(e.name, "BENCHMARK_")]) == 0
    error_message = "D27: no private-benchmark setting may remain."
  }
}

run "web_scales_to_zero_with_its_own_identity" {
  command = plan
  assert {
    condition     = google_cloud_run_v2_service.web.name == "everlast-dev-web" && google_cloud_run_v2_service.web.template[0].scaling[0].min_instance_count == 0
    error_message = "D26: the web service must scale to zero."
  }
  assert {
    condition     = google_cloud_run_v2_service.web.template[0].containers[0].image == var.web_image && google_cloud_run_v2_service.web.template[0].service_account == var.web_service_account_email
    error_message = "FR-PL-02: the web service runs the frontend image as its own identity."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.web.template[0].containers[0].env : e.value if e.name == "API_BASE_URL"]) == var.api_origin && length(google_cloud_run_v2_service.web.template[0].containers[0].env) == 1
    error_message = "The frontend reads only the backend URL."
  }
  assert {
    condition     = google_cloud_run_v2_service_iam_member.web_public_invoker.member == "allUsers"
    error_message = "The single-page app must be reachable by browsers."
  }
}

run "no_delegated_secret_until_its_version_exists" {
  command = plan
  assert {
    condition     = !contains([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.name], "DELEGATED_OAUTH_CLIENT_SECRET") && !contains([for e in google_cloud_run_v2_service.worker.template[0].containers[0].env : e.name], "DELEGATED_OAUTH_CLIENT_SECRET")
    error_message = "A secret without a version must not be mounted."
  }
}

run "delegated_secret_reaches_backend_and_worker" {
  command = plan
  variables { delegated_oauth_secret_id = "everlast-dev-delegated-oauth-client-secret" }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value_source[0].secret_key_ref[0].secret if e.name == "DELEGATED_OAUTH_CLIENT_SECRET"]) == var.delegated_oauth_secret_id
    error_message = "FR-SI-01: the backend needs the OAuth client secret from Secret Manager."
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.worker.template[0].containers[0].env : e.value_source[0].secret_key_ref[0].secret if e.name == "DELEGATED_OAUTH_CLIENT_SECRET"]) == var.delegated_oauth_secret_id
    error_message = "FR-SI-01: without the client secret the worker registers no Drive adapter."
  }
}

run "additional_web_origins_are_added_to_api_cors" {
  command = plan
  variables {
    additional_web_origins = ["https://everlast-lm.lukas-zech-software.de"]
  }
  assert {
    condition     = one([for e in google_cloud_run_v2_service.api.template[0].containers[0].env : e.value if e.name == "CORS_ORIGIN"]) == "${var.web_origin},https://everlast-lm.lukas-zech-software.de"
    error_message = "FR-PL-02: additional_web_origins must be appended to everlast-api CORS_ORIGIN."
  }
}
