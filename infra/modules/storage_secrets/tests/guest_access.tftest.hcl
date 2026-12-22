# [022-guest-invitation-access] T039 — Regional guest-session-secret in europe-west4, api-sa accessor only
# (FR-GA-01, D3, D31, CC-07). Mocked plans only.
mock_provider "google" {}

variables {
  project_id                        = "everlast-test"
  environment                       = "dev"
  region                            = "europe-west4"
  api_service_account_email         = "api@everlast-test.iam.gserviceaccount.com"
  worker_service_account_email      = "worker@everlast-test.iam.gserviceaccount.com"
  ci_deployer_service_account_email = "ci@everlast-test.iam.gserviceaccount.com"
}

run "guest_session_secret_absent_when_disabled" {
  command = plan
  assert {
    condition     = length(google_secret_manager_secret.guest_session_secret) == 0
    error_message = "guest-session-secret must not be created when guest_access_enabled = false."
  }
}

run "guest_session_secret_created_in_eu_for_api_only" {
  command = plan
  variables {
    guest_access_enabled = true
  }
  assert {
    condition     = length(google_secret_manager_secret.guest_session_secret) == 1 && google_secret_manager_secret.guest_session_secret[0].secret_id == "everlast-dev-guest-session-secret" && google_secret_manager_secret.guest_session_secret[0].replication[0].user_managed[0].replicas[0].location == "europe-west4"
    error_message = "guest-session-secret must use regional EU replication in europe-west4."
  }
  assert {
    condition     = length(google_secret_manager_secret_iam_member.api_guest_session_secret) == 1 && google_secret_manager_secret_iam_member.api_guest_session_secret[0].member == "serviceAccount:api@everlast-test.iam.gserviceaccount.com"
    error_message = "Only api-sa may access guest-session-secret."
  }
}
