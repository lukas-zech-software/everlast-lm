# Offline mocked-provider tests for Cloud Monitoring error alerting rules,
# EU bucket-scoped log metrics, notification channels, escalation routing, and snoozes.
# Traceability: D1, D3, D4, D24, D28, NFR-OBS-01..03, NFR-SEC-01.

mock_provider "google" {
  mock_resource "google_monitoring_notification_channel" {
    defaults = {
      name = "projects/everlast-disposable-test/notificationChannels/mock-channel"
    }
  }
  mock_resource "google_monitoring_alert_policy" {
    defaults = {
      name = "projects/everlast-disposable-test/alertPolicies/mock-policy"
    }
  }
}

variables {
  project_id  = "everlast-disposable-test"
  environment = "dev"
  region      = "europe-west4"
}

run "defaults_create_eu_bucket_log_metrics_and_six_alert_policies" {
  command = plan

  assert {
    condition     = google_logging_metric.critical_log_count.name == "everlast_dev_critical_log_count" && google_logging_metric.critical_log_count.bucket_name == "projects/everlast-disposable-test/locations/europe-west4/buckets/everlast-dev-logs" && google_logging_metric.critical_log_count.filter == "severity >= CRITICAL"
    error_message = "Critical log counter must be scoped to the EU application-log bucket."
  }
  assert {
    condition     = google_logging_metric.error_log_count.name == "everlast_dev_error_log_count" && google_logging_metric.error_log_count.bucket_name == "projects/everlast-disposable-test/locations/europe-west4/buckets/everlast-dev-logs" && google_logging_metric.error_log_count.filter == "severity = ERROR"
    error_message = "Error log counter must be scoped to the EU application-log bucket."
  }
  assert {
    condition     = google_monitoring_alert_policy.app_critical_logs.severity == "CRITICAL" && google_monitoring_alert_policy.app_critical_logs.conditions[0].condition_threshold[0].threshold_value == 0 && google_monitoring_alert_policy.app_critical_logs.enabled == true
    error_message = "Critical log alert defaults to >= 1 critical log (threshold > 0) with CRITICAL severity."
  }
  assert {
    condition     = google_monitoring_alert_policy.app_error_logs.severity == "ERROR" && google_monitoring_alert_policy.app_error_logs.conditions[0].condition_threshold[0].threshold_value == 4 && google_monitoring_alert_policy.app_error_logs.enabled == true
    error_message = "Error log alert defaults to >= 5 ERROR logs (threshold > 4) with ERROR severity."
  }
  assert {
    condition     = google_monitoring_alert_policy.cloud_run_5xx.severity == "ERROR" && google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].threshold_value == 4 && strcontains(google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].filter, "response_code_class = \"5xx\"")
    error_message = "Cloud Run 5xx alert defaults to >= 5 responses with ERROR severity."
  }
  assert {
    condition     = google_monitoring_alert_policy.gcp_dependency_errors.severity == "WARNING" && strcontains(google_monitoring_alert_policy.gcp_dependency_errors.conditions[0].condition_prometheus_query_language[0].query, "traces.span.metrics.calls") && strcontains(google_monitoring_alert_policy.gcp_dependency_errors.conditions[0].condition_prometheus_query_language[0].query, ">= 5")
    error_message = "GCP dependency error alert defaults to Telemetry API PromQL with >= 5 errors and WARNING severity."
  }
  assert {
    condition     = google_monitoring_alert_policy.async_task_failures.severity == "WARNING" && length(google_monitoring_alert_policy.async_task_failures.conditions) == 2 && google_monitoring_alert_policy.async_task_failures.conditions[0].condition_threshold[0].threshold_value == 2 && google_monitoring_alert_policy.async_task_failures.conditions[1].condition_threshold[0].threshold_value == 1
    error_message = "Async failure alert defaults to >= 3 Cloud Task failures OR >= 2 render job failures with WARNING severity."
  }
  assert {
    condition     = google_monitoring_alert_policy.database_unavailable.severity == "CRITICAL" && google_monitoring_alert_policy.database_unavailable.conditions[0].condition_threshold[0].duration == "120s" && google_monitoring_alert_policy.database_unavailable.conditions[0].condition_threshold[0].aggregations[0].per_series_aligner == "ALIGN_FRACTION_TRUE"
    error_message = "Database availability alert uses ALIGN_FRACTION_TRUE on database/up for 120s with CRITICAL severity."
  }
  assert {
    condition     = length(google_monitoring_alert_policy.app_critical_logs.alert_strategy[0].notification_channel_strategy) == 0 && google_monitoring_alert_policy.app_critical_logs.alert_strategy[0].auto_close == "3600s"
    error_message = "When no notification channels are configured, notification_channel_strategy is omitted and auto_close is 3600s."
  }
}

run "managed_prometheus_backend_adapts_promql_dependency_alert" {
  command = plan
  variables {
    metrics_backend = "managed_prometheus"
  }
  assert {
    condition     = strcontains(google_monitoring_alert_policy.gcp_dependency_errors.conditions[0].condition_prometheus_query_language[0].query, "traces_span_metrics_calls_total")
    error_message = "With managed_prometheus backend, the PromQL dependency alert queries traces_span_metrics_calls_total."
  }
}

run "paused_db_and_disabled_otel_automatically_disable_dependent_policies" {
  command = plan
  variables {
    db_active    = false
    otel_enabled = false
  }
  assert {
    condition     = google_monitoring_alert_policy.database_unavailable.enabled == false && google_monitoring_alert_policy.gcp_dependency_errors.enabled == false
    error_message = "Paused Cloud SQL and disabled OTel disable their dependent policies to prevent false alarms."
  }
  assert {
    condition     = google_monitoring_alert_policy.app_critical_logs.enabled == true && google_monitoring_alert_policy.cloud_run_5xx.enabled == true
    error_message = "Core log and Cloud Run 5xx policies remain enabled when only DB or OTel is inactive."
  }
}

run "tiered_notification_channels_route_by_severity_and_renotify_cadence" {
  command = plan
  variables {
    alert_notification_channels = {
      primary_emails         = ["ops@example.com"]
      escalation_emails      = ["oncall@example.com"]
      slack_channel_name     = "#everlast-alerts"
      enable_pagerduty       = true
      primary_webhooks       = ["ops-bridge"]
      escalation_webhooks    = ["urgent-bridge"]
      pubsub_topic           = "projects/everlast-disposable-test/topics/alerts"
      primary_channel_ids    = ["projects/everlast-disposable-test/notificationChannels/101"]
      escalation_channel_ids = ["projects/everlast-disposable-test/notificationChannels/202"]
    }
    alert_notification_secrets = {
      slack_auth_token      = "synthetic-slack-token-fixture"
      pagerduty_service_key = "synthetic-pagerduty-key-fixture"
      webhook_urls = {
        "ops-bridge"    = "https://hooks.example.com/primary"
        "urgent-bridge" = "https://hooks.example.com/escalation"
      }
    }
  }

  assert {
    condition     = output.alerting_summary.channel_counts.primary == 5 && output.alerting_summary.channel_counts.escalation == 4
    error_message = "Primary tier has 5 channels (email, slack, webhook, pubsub, external); escalation tier has 4 (email, pagerduty, webhook, external)."
  }
  assert {
    condition     = length(google_monitoring_alert_policy.gcp_dependency_errors.notification_channels) == 5 && length(google_monitoring_alert_policy.app_error_logs.notification_channels) == 5 && length(google_monitoring_alert_policy.app_critical_logs.notification_channels) == 9
    error_message = "By default, WARNING and ERROR route to Primary (5) only while CRITICAL routes to Primary + Escalation (9)."
  }
  assert {
    condition     = google_monitoring_alert_policy.app_critical_logs.alert_strategy[0].notification_channel_strategy[0].renotify_interval == "1800s" && google_monitoring_alert_policy.app_error_logs.alert_strategy[0].notification_channel_strategy[0].renotify_interval == "3600s" && google_monitoring_alert_policy.gcp_dependency_errors.alert_strategy[0].notification_channel_strategy[0].renotify_interval == "14400s"
    error_message = "Re-notification intervals follow severity tiers: 1800s (CRITICAL), 3600s (ERROR), 14400s (WARNING)."
  }
}

run "escalate_on_error_routes_error_policies_to_escalation_tier" {
  command = plan
  variables {
    alert_strategy = {
      escalate_on_error         = true
      warning_renotify_interval = ""
    }
    alert_notification_channels = {
      primary_emails    = ["ops@example.com"]
      escalation_emails = ["oncall@example.com"]
    }
  }
  assert {
    condition     = length(google_monitoring_alert_policy.app_error_logs.notification_channels) == 2 && length(google_monitoring_alert_policy.cloud_run_5xx.notification_channels) == 2 && length(google_monitoring_alert_policy.async_task_failures.notification_channels) == 1
    error_message = "When escalate_on_error = true, ERROR policies notify both tiers while WARNING stays on Primary only."
  }
  assert {
    condition     = length(google_monitoring_alert_policy.async_task_failures.alert_strategy[0].notification_channel_strategy) == 0
    error_message = "Setting warning_renotify_interval = \"\" disables reminder re-notifications for WARNING policies."
  }
}

run "custom_severity_override_updates_policy_routing_and_cadence" {
  command = plan
  variables {
    alert_severities = {
      http_5xx = "CRITICAL"
    }
    alert_notification_channels = {
      primary_emails    = ["ops@example.com"]
      escalation_emails = ["oncall@example.com"]
    }
  }
  assert {
    condition     = google_monitoring_alert_policy.cloud_run_5xx.severity == "CRITICAL" && length(google_monitoring_alert_policy.cloud_run_5xx.notification_channels) == 2 && google_monitoring_alert_policy.cloud_run_5xx.alert_strategy[0].notification_channel_strategy[0].renotify_interval == "1800s"
    error_message = "Promoting http_5xx to CRITICAL automatically routes to escalation channels and 1800s re-notify."
  }
}

run "declarative_maintenance_snoozes_select_expected_policies" {
  command = plan
  variables {
    alert_maintenance_snoozes = {
      cutover = {
        display_name = "Planned v4.5 cutover"
        start_time   = "2026-12-23T02:00:00Z"
        end_time     = "2026-12-23T03:00:00Z"
        scope        = "non_critical"
      }
      db_migration = {
        display_name = "Cloud SQL maintenance"
        start_time   = "2026-12-24T02:00:00Z"
        end_time     = "2026-12-24T02:30:00Z"
        policy_keys  = ["database_unavailable"]
      }
    }
  }
  assert {
    condition     = length(google_monitoring_snooze.maintenance["cutover"].criteria[0].policies) == 4 && length(google_monitoring_snooze.maintenance["db_migration"].criteria[0].policies) == 1
    error_message = "non_critical snooze targets the 4 non-CRITICAL policies; policy_keys targets the exact specified policies."
  }
}

run "reject_invalid_severity" {
  command = plan
  variables {
    alert_severities = {
      error_logs = "HIGH"
    }
  }
  expect_failures = [var.alert_severities]
}

run "reject_zero_error_count_threshold" {
  command = plan
  variables {
    alert_thresholds = {
      error_log_count = 0
    }
  }
  expect_failures = [var.alert_thresholds]
}

run "reject_renotify_interval_below_gcp_minimum" {
  command = plan
  variables {
    alert_strategy = {
      critical_renotify_interval = "600s"
    }
  }
  expect_failures = [var.alert_strategy]
}

run "reject_overlapping_primary_and_escalation_emails" {
  command = plan
  variables {
    alert_notification_channels = {
      primary_emails    = ["same@example.com"]
      escalation_emails = ["same@example.com"]
    }
  }
  expect_failures = [var.alert_notification_channels]
}

run "reject_slack_without_auth_token" {
  command = plan
  variables {
    alert_notification_channels = {
      slack_channel_name = "#everlast-alerts"
    }
  }
  expect_failures = [google_monitoring_notification_channel.slack]
}

run "reject_pagerduty_without_service_key" {
  command = plan
  variables {
    alert_notification_channels = {
      enable_pagerduty = true
    }
  }
  expect_failures = [google_monitoring_notification_channel.pagerduty]
}

run "reject_webhook_without_https_url" {
  command = plan
  variables {
    alert_notification_channels = {
      primary_webhooks = ["ops-bridge"]
    }
    alert_notification_secrets = {
      webhook_urls = {
        "ops-bridge" = "http://insecure.example.com/hook"
      }
    }
  }
  expect_failures = [google_monitoring_notification_channel.primary_webhook]
}
