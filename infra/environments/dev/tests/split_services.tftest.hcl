# [020-active-learning-cutover] T031 — FR-PL-02, D26. Mocked plans only: no credentials or provider calls.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      email = "runtime@everlast-test.iam.gserviceaccount.com"
      name  = "projects/everlast-test/serviceAccounts/runtime@everlast-test.iam.gserviceaccount.com"
    }
  }
  mock_data "google_project" {
    defaults = { number = "123456789012" }
  }
}
mock_provider "google-beta" {}

variables {
  project_id              = "everlast-test"
  api_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/api:test"
  worker_image            = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  web_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/web:test"
  mount_secrets           = true
  authorized_domains      = ["localhost"]
  cors_allowed_origins    = ["http://localhost:3000"]
  enable_project_services = false
}

run "web_origin_is_deterministic_and_allowed_everywhere" {
  command = plan

  assert {
    condition     = output.web_origin == "https://everlast-dev-web-123456789012.europe-west4.run.app" && output.api_origin == "https://everlast-dev-api-123456789012.europe-west4.run.app"
    error_message = "Service URLs must be known before the services exist."
  }
  assert {
    condition     = contains(output.browser_origins.upload_cors, output.web_origin) && contains(output.browser_origins.upload_cors, "http://localhost:3000")
    error_message = "FR-PL-02: the upload bucket must allow the web origin and keep the configured ones."
  }
  assert {
    condition     = contains(output.browser_origins.authorized_domains, "everlast-dev-web-123456789012.europe-west4.run.app") && contains(output.browser_origins.authorized_domains, "localhost")
    error_message = "FR-PL-02: Identity Platform must authorise the web host."
  }
}

run "additional_web_origins_flow_into_all_browser_origin_lists" {
  command = plan
  variables {
    additional_web_origins = ["https://everlast-lm.lukas-zech-software.de"]
  }

  assert {
    condition     = contains(output.browser_origins.api_cors_origins, output.web_origin) && contains(output.browser_origins.api_cors_origins, "https://everlast-lm.lukas-zech-software.de")
    error_message = "FR-PL-02: everlast-api CORS must allow the custom web origin alongside the Cloud Run URL."
  }
  assert {
    condition     = contains(output.browser_origins.upload_cors, "https://everlast-lm.lukas-zech-software.de")
    error_message = "FR-PL-02: the upload bucket must allow the custom web origin."
  }
  assert {
    condition     = contains(output.browser_origins.authorized_domains, "everlast-lm.lukas-zech-software.de")
    error_message = "FR-PL-02: Identity Platform must authorize the custom web domain."
  }
}
