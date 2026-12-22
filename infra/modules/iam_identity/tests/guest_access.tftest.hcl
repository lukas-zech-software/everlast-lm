# [022-guest-invitation-access] T039 — Least-privilege SQL lifecycle IAM custom role
# (FR-GA-04, D31, CC-07, CC-09). Mocked plans only.
mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      name  = "projects/everlast-test/serviceAccounts/fixture@everlast-test.iam.gserviceaccount.com"
      email = "fixture@everlast-test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_project_iam_custom_role" {
    defaults = {
      name = "projects/everlast-test/roles/everlast_dev_sql_lifecycle"
    }
  }
}

variables {
  project_id  = "everlast-test"
  environment = "dev"
  region      = "europe-west4"
}

run "disabled_guest_access_creates_no_sql_lifecycle_role" {
  command = plan
  assert {
    condition     = length(google_project_iam_custom_role.sql_lifecycle) == 0 && length(google_project_iam_member.api_sql_lifecycle) == 0
    error_message = "Disabled guest access must create zero SQL lifecycle custom roles or bindings."
  }
  assert {
    condition     = toset(keys(google_project_iam_member.web_roles)) == toset(["roles/logging.logWriter"])
    error_message = "web-sa must retain only roles/logging.logWriter."
  }
}

run "enabled_guest_access_grants_only_get_and_update_to_api" {
  command = plan
  variables {
    guest_access_enabled = true
  }
  assert {
    condition     = length(google_project_iam_custom_role.sql_lifecycle) == 1 && toset(google_project_iam_custom_role.sql_lifecycle[0].permissions) == toset(["cloudsql.instances.get", "cloudsql.instances.update"])
    error_message = "SQL lifecycle custom role must grant ONLY cloudsql.instances.get and cloudsql.instances.update."
  }
  assert {
    condition     = length(google_project_iam_member.api_sql_lifecycle) == 1
    error_message = "api-sa must be bound to the SQL lifecycle custom role when guest_access_enabled = true."
  }
  assert {
    condition     = toset(keys(google_project_iam_member.web_roles)) == toset(["roles/logging.logWriter"])
    error_message = "web-sa must gain zero new IAM roles when guest_access_enabled = true."
  }
}
