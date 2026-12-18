# [020-active-learning-cutover] T031 — FR-PL-02, FR-SI-01, NFR-SEC-01, D11, D26.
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
run "web_identity_may_only_write_logs" {
  command = plan
  assert {
    condition     = google_service_account.web.account_id == "everlast-dev-web-sa" && toset(keys(google_project_iam_member.web_roles)) == toset(["roles/logging.logWriter"])
    error_message = "FR-PL-02: the web service account may only write logs."
  }
}
run "delegated_tokens_are_created_by_the_backend_and_read_by_both" {
  command = plan
  assert {
    condition     = toset(google_project_iam_custom_role.delegated_secret_creator[0].permissions) == toset(["secretmanager.secrets.create"])
    error_message = "IAM checks secret creation on the project, so that grant must hold nothing else."
  }
  assert {
    condition     = toset(keys(google_project_iam_member.delegated_secrets)) == toset(["api-add", "api-read", "worker-read"])
    error_message = "Only the backend adds versions; backend and worker read them."
  }
  assert {
    condition     = alltrue([for b in google_project_iam_member.delegated_secrets : b.condition[0].expression == "resource.name.startsWith(\"projects/123456789012/secrets/delegated-google-\")"])
    error_message = "NFR-SEC-01: access stays limited to delegated-google-* secrets."
  }
}
run "no_delegated_grants_without_ingestion" {
  command = plan
  variables { enable_v3_ingestion = false }
  assert {
    condition     = length(google_project_iam_member.delegated_secrets) == 0 && length(google_project_iam_custom_role.delegated_secret_creator) == 0
    error_message = "Delegated Drive is part of the approved ingestion scope."
  }
}
