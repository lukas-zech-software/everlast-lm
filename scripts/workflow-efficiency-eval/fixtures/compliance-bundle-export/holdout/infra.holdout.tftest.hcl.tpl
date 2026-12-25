# Author-blind holdout OpenTofu test for FR-WM-09 (CC-07, CC-08, D3, NFR-SEC-01).
# Runs 100% offline with mocked Google providers ($0 cloud cost, zero credentials).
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

run "compliance_archive_is_disabled_by_default_with_zero_extra_resources" {
  command = plan

  assert {
    condition     = output.compliance_archive.enabled == false && output.compliance_archive.bucket_name == null && output.compliance_archive.writer_member == null
    error_message = "CC-08: compliance archive must default to disabled with null bucket and IAM bindings."
  }
  assert {
    condition     = output.compliance_archive.api_export_enabled == false && output.compliance_archive.web_export_enabled == false
    error_message = "FR-WM-09: api and web compliance export flags must stay false when disabled."
  }
}

run "compliance_archive_provisions_eu_bucket_least_privilege_iam_and_cloud_run_wiring" {
  command = plan
  variables {
    enable_compliance_archive         = true
    compliance_archive_retention_days = 90
  }

  assert {
    condition     = output.compliance_archive.enabled == true && output.compliance_archive.bucket_name == "everlast-test-everlast-dev-compliance-archive"
    error_message = "FR-WM-09: deterministic GCS bucket name must follow project-everlast-env-compliance-archive."
  }
  assert {
    condition     = output.compliance_archive.bucket_location == "EUROPE-WEST4" && output.compliance_archive.retention_days == 90
    error_message = "CC-07, D3: compliance archive bucket must reside in EUROPE-WEST4 with configured retention days."
  }
  assert {
    condition     = output.compliance_archive.writer_role == "roles/storage.objectCreator" && output.compliance_archive.writer_member == "serviceAccount:runtime@everlast-test.iam.gserviceaccount.com"
    error_message = "Principle VI: only the API runtime service account receives least-privilege objectCreator."
  }
  assert {
    condition     = output.compliance_archive.api_export_enabled == true && output.compliance_archive.web_export_enabled == true
    error_message = "FR-WM-09: Cloud Run api and web services must receive enabled compliance export configuration."
  }
}

run "compliance_archive_rejects_out_of_range_retention_days" {
  command = plan
  variables {
    enable_compliance_archive         = true
    compliance_archive_retention_days = 0
  }
  expect_failures = [
    var.compliance_archive_retention_days,
  ]
}
