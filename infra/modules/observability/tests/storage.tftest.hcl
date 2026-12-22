# [021-observability-telemetry] T069 — EU telemetry storage and the dashboard (FR-033, FR-035, D3, D28;
# contracts/infrastructure.md, research R4). Mocked plans only: no credentials or provider calls.
mock_provider "google" {}

variables {
  project_id  = "everlast-disposable-test"
  environment = "dev"
  region      = "europe-west4"
}

run "traces_and_logs_are_stored_in_the_eu" {
  command = plan
  assert {
    condition     = google_observability_project_settings.global.location == "global" && google_observability_project_settings.global.default_storage_location == "eu"
    error_message = "R4: new observability buckets default to the EU."
  }
  assert {
    condition     = google_observability_bucket.trace.bucket_id == "_Trace" && google_observability_bucket.trace.location == "europe-west4"
    error_message = "R4 / D3: the _Trace bucket is pinned to europe-west4 before the first span."
  }
  assert {
    condition     = google_logging_project_bucket_config.app_logs.bucket_id == "everlast-dev-logs" && google_logging_project_bucket_config.app_logs.location == "europe-west4" && google_logging_project_bucket_config.app_logs.enable_analytics == true && google_logging_project_bucket_config.app_logs.retention_days == 30
    error_message = "R4: application logs go to everlast-dev-logs in europe-west4 with Log Analytics and 30 days retention."
  }
}

run "application_logs_are_routed_to_the_eu_bucket_once" {
  command = plan
  assert {
    condition     = google_logging_project_sink.app_logs.name == "everlast-dev-app-logs" && google_logging_project_sink.app_logs.destination == "logging.googleapis.com/projects/everlast-disposable-test/locations/europe-west4/buckets/everlast-dev-logs"
    error_message = "R4: the sink writes into the EU bucket."
  }
  assert {
    condition = alltrue([
      strcontains(google_logging_project_sink.app_logs.filter, "resource.type=\"cloud_run_revision\""),
      strcontains(google_logging_project_sink.app_logs.filter, "resource.labels.service_name=~\"^everlast-dev-(api|worker|web)$\""),
      strcontains(google_logging_project_sink.app_logs.filter, "resource.type=\"cloud_run_job\""),
      strcontains(google_logging_project_sink.app_logs.filter, "resource.labels.job_name=\"everlast-dev-render\""),
    ])
    error_message = "The sink covers the api, worker and web services and the render job."
  }
  assert {
    condition     = google_logging_project_exclusion.default_app_logs.filter == google_logging_project_sink.app_logs.filter && google_logging_project_exclusion.default_app_logs.disabled != true
    error_message = "The _Default sink excludes the same logs, so they are stored once, in the EU bucket."
  }
}

run "dashboard_uses_the_telemetry_api_queries_by_default" {
  command = plan
  assert {
    condition     = jsondecode(google_monitoring_dashboard.observability.dashboard_json).mosaicLayout == jsondecode(file("${path.module}/dashboards/telemetry_api.json")).mosaicLayout
    error_message = "R2: the dashboard is generated for the selected metrics backend (default telemetry_api)."
  }
  assert {
    condition     = jsondecode(google_monitoring_dashboard.observability.dashboard_json).displayName == "everlast-dev-observability"
    error_message = "The dashboard is named per environment."
  }
}

run "dashboard_switches_with_the_backend" {
  command = plan
  variables {
    metrics_backend = "managed_prometheus"
  }
  assert {
    condition     = jsondecode(google_monitoring_dashboard.observability.dashboard_json).mosaicLayout == jsondecode(file("${path.module}/dashboards/managed_prometheus.json")).mosaicLayout
    error_message = "R2: with managed_prometheus the derived-metric widgets query the MSP series names."
  }
}

# [021-observability-telemetry] T104 · NFR-OBS-01, NFR-SEC-01, D28, D29
run "reject_us_storage" {
  command = plan
  variables {
    region = "us"
  }
  expect_failures = [google_observability_bucket.trace, google_logging_project_bucket_config.app_logs]
}

run "reject_multiregion_for_regional_storage" {
  command = plan
  variables {
    region = "eu"
  }
  expect_failures = [google_observability_bucket.trace, google_logging_project_bucket_config.app_logs]
}

run "bi_log_analytics_dashboard_is_created_and_bigquery_is_opt_in" {
  command = plan
  assert {
    condition     = jsondecode(google_monitoring_dashboard.bi_log_analytics.dashboard_json).displayName == "everlast-dev-bi-log-analytics"
    error_message = "The companion Log Analytics BI dashboard is named per environment."
  }
  assert {
    condition     = length(google_bigquery_dataset.bi) == 0 && length(google_logging_linked_dataset.app_logs) == 0
    error_message = "BigQuery BI dataset and log link stay opt-in (enable_bi_bigquery = false by default)."
  }
}

run "bi_bigquery_data_product_creates_eu_linked_dataset_and_curated_views" {
  command = plan
  variables {
    enable_bi_bigquery         = true
    bi_billing_export_table    = "billing_export.gcp_billing_export_v1_000000"
    bi_trace_linked_dataset_id = "everlast_dev_trace_linked"
  }
  assert {
    condition     = google_bigquery_dataset.bi[0].dataset_id == "everlast_bi_dev" && google_bigquery_dataset.bi[0].location == "europe-west4"
    error_message = "BI BigQuery dataset is named everlast_bi_<env> and pinned to europe-west4 (D3, D28)."
  }
  assert {
    condition     = google_logging_linked_dataset.app_logs[0].link_id == "everlast_dev_logs_linked" && google_logging_linked_dataset.app_logs[0].location == "europe-west4"
    error_message = "Zero-copy Log Analytics link stays in europe-west4."
  }
  assert {
    condition     = length(google_bigquery_table.v_errors_daily) == 1 && length(google_bigquery_table.v_api_web_health_daily) == 1 && length(google_bigquery_table.v_product_usage_daily) == 1 && length(google_bigquery_table.v_ai_usage_daily) == 1 && length(google_bigquery_table.v_cloud_costs_daily) == 1
    error_message = "All five curated BI views are planned when trace and billing inputs are configured."
  }
}
