# End-to-end mocked dev environment tests for error alerting wiring and FinOps / OTel coordination.
# Traceability: D3, D4, D24, D28, NFR-OBS-01..03, NFR-SEC-01.

mock_provider "google" {
  mock_resource "google_service_account" {
    defaults = {
      email = "runtime@everlast-test.iam.gserviceaccount.com"
      name  = "projects/everlast-test/serviceAccounts/runtime@everlast-test.iam.gserviceaccount.com"
    }
  }
  mock_resource "google_monitoring_notification_channel" {
    defaults = {
      name = "projects/everlast-test/notificationChannels/mock-channel"
    }
  }
  mock_resource "google_monitoring_alert_policy" {
    defaults = {
      name = "projects/everlast-test/alertPolicies/mock-policy"
    }
  }
}
mock_provider "google-beta" {}

variables {
  project_id              = "everlast-test"
  api_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  worker_image            = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  web_image               = "europe-west4-docker.pkg.dev/everlast-test/everlast/web:test"
  mount_secrets           = true
  authorized_domains      = ["everlast-test.web.app"]
  cors_allowed_origins    = ["https://everlast-test.web.app"]
  enable_project_services = false
}

run "dev_alerting_enabled_by_default_with_reasonable_thresholds" {
  command = plan
  assert {
    condition     = output.alerting.summary.enabled.master == true && output.alerting.summary.enabled.database_unavailable == true && output.alerting.summary.enabled.gcp_dependency_error == true
    error_message = "Dev enables all 6 error alerting policies by default without requiring new inputs."
  }
  assert {
    condition     = output.alerting.summary.thresholds.critical_log_count == 1 && output.alerting.summary.thresholds.error_log_count == 5 && output.alerting.summary.thresholds.http_5xx_count == 5 && output.alerting.summary.strategy.escalate_on_error == false
    error_message = "Dev uses reasonable defaults (1 critical, 5 errors, 5 HTTP 5xx; escalate only on CRITICAL)."
  }
  assert {
    condition     = output.alerting.log_metric_names.critical_logs == "everlast_dev_critical_log_count" && output.alerting.log_metric_names.error_logs == "everlast_dev_error_log_count"
    error_message = "EU bucket-scoped log metrics are named for the dev environment."
  }
}

run "pausing_cloud_sql_disables_database_unavailable_alert" {
  command = plan
  variables {
    db_activation_policy = "NEVER"
  }
  assert {
    condition     = output.alerting.summary.enabled.database_unavailable == false && output.alerting.summary.enabled.master == true
    error_message = "FinOps pause (db_activation_policy = NEVER) automatically disables the Cloud SQL down alert."
  }
}

run "disabling_otel_disables_gcp_dependency_promql_alert" {
  command = plan
  variables {
    otel_enabled = false
  }
  assert {
    condition     = output.alerting.summary.enabled.gcp_dependency_error == false && output.alerting.summary.enabled.master == true
    error_message = "OTel rollback (otel_enabled = false) automatically disables the spanmetrics dependency error alert."
  }
}

run "dev_notification_channels_wire_through_foundation_stack" {
  command = plan
  variables {
    alert_notification_channels = {
      primary_emails    = ["dev-ops@example.com"]
      escalation_emails = ["dev-oncall@example.com"]
    }
  }
  assert {
    condition     = output.alerting.summary.channel_counts.primary == 1 && output.alerting.summary.channel_counts.escalation == 1 && output.alerting.summary.channel_counts.critical == 2 && output.alerting.summary.channel_counts.error == 1
    error_message = "Primary and escalation channels wire cleanly through v1_foundation into observability."
  }
}
