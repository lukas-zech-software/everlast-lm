# Error alerting rules, EU bucket-scoped log metrics, and declarative maintenance snoozes.
# Traceability: D1, D3, D4, D24, D28, NFR-OBS-01..03, NFR-SEC-01.
#
# Design notes:
# - Application logs live exclusively in the EU bucket everlast-<env>-logs (excluded from _Default).
#   Direct log-based alerts do not evaluate logs excluded from _Default, so error counting uses
#   bucket-scoped log-based metrics (google_logging_metric with bucket_name) extracting only bounded,
#   content-free labels (service_name, job_name, severity).
# - Scale-to-zero Cloud Run services stop emitting delta metrics when idle; auto_close defaults to
#   3600s (1 hour) so resolved incidents close cleanly instead of lingering for 7 days.
# - The Cloud SQL availability policy automatically disables itself when db_active = false
#   (e.g., during intentional FinOps pauses via `pnpm infra:pause`).

locals {
  app_logs_bucket_resource = "projects/${var.project_id}/locations/${var.region}/buckets/${google_logging_project_bucket_config.app_logs.bucket_id}"

  alert_base_labels = {
    app         = "everlast-lm"
    environment = var.environment
    managed_by  = "opentofu"
    category    = "error-alerting"
  }

  console_logs_url       = "https://console.cloud.google.com/logs/query;query=severity%3E%3DERROR?project=${var.project_id}&storageScope=storage,projects/${var.project_id}/locations/${var.region}/buckets/${local.app_logs_bucket}"
  console_traces_url     = "https://console.cloud.google.com/traces/explorer?project=${var.project_id}"
  console_incidents_url  = "https://console.cloud.google.com/monitoring/alerting/incidents?project=${var.project_id}"
  console_dashboards_url = "https://console.cloud.google.com/monitoring/dashboards?project=${var.project_id}"

  # PromQL query for Rule 4 adapts to the active derived-metrics backend (D28 research R2).
  gcp_dependency_error_promql = (
    var.metrics_backend == "managed_prometheus"
    ? "sum by (gcp_client_service) (increase(traces_span_metrics_calls_total{gcp_client_service!=\"\", status_code=\"STATUS_CODE_ERROR\"}[${var.alert_thresholds.alignment_period}])) >= ${var.alert_thresholds.gcp_dependency_error_count}"
    : "sum by (\"gcp.client.service\") (increase({\"traces.span.metrics.calls\", \"gcp.client.service\"!=\"\", \"status.code\"=\"STATUS_CODE_ERROR\"}[${var.alert_thresholds.alignment_period}])) >= ${var.alert_thresholds.gcp_dependency_error_count}"
  )

  alert_policy_meta = {
    critical_logs = {
      name     = google_monitoring_alert_policy.app_critical_logs.name
      severity = var.alert_severities.critical_logs
    }
    error_logs = {
      name     = google_monitoring_alert_policy.app_error_logs.name
      severity = var.alert_severities.error_logs
    }
    http_5xx = {
      name     = google_monitoring_alert_policy.cloud_run_5xx.name
      severity = var.alert_severities.http_5xx
    }
    gcp_dependency_error = {
      name     = google_monitoring_alert_policy.gcp_dependency_errors.name
      severity = var.alert_severities.gcp_dependency_error
    }
    async_failures = {
      name     = google_monitoring_alert_policy.async_task_failures.name
      severity = var.alert_severities.async_failures
    }
    database_unavailable = {
      name     = google_monitoring_alert_policy.database_unavailable.name
      severity = var.alert_severities.database_unavailable
    }
  }

  all_alert_policy_names = [for k in sort(keys(local.alert_policy_meta)) : local.alert_policy_meta[k].name]
  non_critical_alert_policy_names = [
    for k in sort(keys(local.alert_policy_meta)) : local.alert_policy_meta[k].name
    if local.alert_policy_meta[k].severity != "CRITICAL"
  ]
}

# ---------------------------------------------------------------------------
# 1. Bucket-Scoped Log-Based Error Counters (EU bucket everlast-<env>-logs)
# ---------------------------------------------------------------------------

resource "google_logging_metric" "critical_log_count" {
  project     = var.project_id
  name        = "everlast_${var.environment}_critical_log_count"
  bucket_name = local.app_logs_bucket_resource
  description = "Counts CRITICAL/ALERT/EMERGENCY log entries stored in ${local.app_logs_bucket} (D3/D28 content-free labels)."
  filter      = "severity >= CRITICAL"

  metric_descriptor {
    metric_kind  = "DELTA"
    value_type   = "INT64"
    unit         = "1"
    display_name = "Everlast LM (${var.environment}) Critical Log Count"

    labels {
      key         = "service_name"
      value_type  = "STRING"
      description = "Cloud Run service name (everlast-<env>-api|worker|web)."
    }
    labels {
      key         = "job_name"
      value_type  = "STRING"
      description = "Cloud Run job name (everlast-<env>-render)."
    }
    labels {
      key         = "severity"
      value_type  = "STRING"
      description = "Cloud Logging severity level (CRITICAL, ALERT, EMERGENCY)."
    }
  }

  label_extractors = {
    service_name = "EXTRACT(resource.labels.service_name)"
    job_name     = "EXTRACT(resource.labels.job_name)"
    severity     = "EXTRACT(severity)"
  }

  depends_on = [google_logging_project_bucket_config.app_logs]
}

resource "google_logging_metric" "error_log_count" {
  project     = var.project_id
  name        = "everlast_${var.environment}_error_log_count"
  bucket_name = local.app_logs_bucket_resource
  description = "Counts ERROR log entries stored in ${local.app_logs_bucket} (D3/D28 content-free labels)."
  filter      = "severity = ERROR"

  metric_descriptor {
    metric_kind  = "DELTA"
    value_type   = "INT64"
    unit         = "1"
    display_name = "Everlast LM (${var.environment}) Error Log Count"

    labels {
      key         = "service_name"
      value_type  = "STRING"
      description = "Cloud Run service name (everlast-<env>-api|worker|web)."
    }
    labels {
      key         = "job_name"
      value_type  = "STRING"
      description = "Cloud Run job name (everlast-<env>-render)."
    }
    labels {
      key         = "severity"
      value_type  = "STRING"
      description = "Cloud Logging severity level (ERROR)."
    }
  }

  label_extractors = {
    service_name = "EXTRACT(resource.labels.service_name)"
    job_name     = "EXTRACT(resource.labels.job_name)"
    severity     = "EXTRACT(severity)"
  }

  depends_on = [google_logging_project_bucket_config.app_logs]
}

# ---------------------------------------------------------------------------
# 2. Alerting Policies
# ---------------------------------------------------------------------------

# Rule 1: Critical / fatal application logs (default: >= 1 in 5 min, CRITICAL)
resource "google_monitoring_alert_policy" "app_critical_logs" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Critical application log errors"
  combiner              = "OR"
  enabled               = var.alerting_enabled
  severity              = var.alert_severities.critical_logs
  notification_channels = local.severity_channels[var.alert_severities.critical_logs]
  user_labels = merge(local.alert_base_labels, {
    rule     = "critical-logs"
    severity = lower(var.alert_severities.critical_logs)
  })

  conditions {
    display_name = "CRITICAL+ log entries >= ${var.alert_thresholds.critical_log_count} in ${var.alert_thresholds.alignment_period}"

    condition_threshold {
      filter          = "metric.type = \"logging.googleapis.com/user/${google_logging_metric.critical_log_count.name}\" AND resource.type = \"logging_bucket\" AND resource.labels.bucket_id = \"${google_logging_project_bucket_config.app_logs.bucket_id}\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = var.alert_thresholds.critical_log_count - 1

      aggregations {
        alignment_period     = var.alert_thresholds.alignment_period
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["metric.label.service_name", "metric.label.job_name"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close           = var.alert_strategy.auto_close
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.critical_logs] && local.severity_renotify_interval[var.alert_severities.critical_logs] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.critical_logs]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.critical_logs]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.critical_logs}][everlast-${var.environment}] Critical application log error"
    content   = <<-EOT
      ### Summary
      At least **${var.alert_thresholds.critical_log_count}** `CRITICAL` (or higher) log entry was written to the EU log bucket `${local.app_logs_bucket}` within `${var.alert_thresholds.alignment_period}`.

      - **Environment:** `${var.environment}`
      - **Service / Job:** `$${metric.label.service_name}` / `$${metric.label.job_name}`
      - **Severity:** `${var.alert_severities.critical_logs}`

      ### Triage Steps
      1. Open **Logs Explorer** scoped to `${local.app_logs_bucket}` and filter `severity>=CRITICAL`.
      2. Follow `logging.googleapis.com/trace` into **Cloud Trace** to inspect the failing request or job waterfall and `code.*` source location.
      3. Check recent Cloud Run revisions (`everlast-${var.environment}-api`, `worker`, `web`, `render`) and database health (`everlast-${var.environment}-pg`).
      4. Acknowledge the incident in Cloud Monitoring; if maintenance is planned, create a snooze.
    EOT

    links {
      display_name = "Logs Explorer (EU bucket)"
      url          = local.console_logs_url
    }
    links {
      display_name = "Cloud Trace Explorer"
      url          = local.console_traces_url
    }
    links {
      display_name = "Alerting Incidents"
      url          = local.console_incidents_url
    }
  }

  depends_on = [google_logging_metric.critical_log_count]
}

# Rule 2: Elevated ERROR application logs (default: >= 5 per service/job in 5 min, ERROR)
resource "google_monitoring_alert_policy" "app_error_logs" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Elevated application error logs"
  combiner              = "OR"
  enabled               = var.alerting_enabled
  severity              = var.alert_severities.error_logs
  notification_channels = local.severity_channels[var.alert_severities.error_logs]
  user_labels = merge(local.alert_base_labels, {
    rule     = "error-logs"
    severity = lower(var.alert_severities.error_logs)
  })

  conditions {
    display_name = "ERROR log entries >= ${var.alert_thresholds.error_log_count} in ${var.alert_thresholds.alignment_period}"

    condition_threshold {
      filter          = "metric.type = \"logging.googleapis.com/user/${google_logging_metric.error_log_count.name}\" AND resource.type = \"logging_bucket\" AND resource.labels.bucket_id = \"${google_logging_project_bucket_config.app_logs.bucket_id}\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = var.alert_thresholds.error_log_count - 1

      aggregations {
        alignment_period     = var.alert_thresholds.alignment_period
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["metric.label.service_name", "metric.label.job_name"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close           = var.alert_strategy.auto_close
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.error_logs] && local.severity_renotify_interval[var.alert_severities.error_logs] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.error_logs]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.error_logs]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.error_logs}][everlast-${var.environment}] Elevated application error logs"
    content   = <<-EOT
      ### Summary
      At least **${var.alert_thresholds.error_log_count}** `ERROR` log entries were recorded in `${local.app_logs_bucket}` within `${var.alert_thresholds.alignment_period}`.

      - **Environment:** `${var.environment}`
      - **Service / Job:** `$${metric.label.service_name}` / `$${metric.label.job_name}`
      - **Severity:** `${var.alert_severities.error_logs}`

      ### Triage Steps
      1. Filter `${local.app_logs_bucket}` by `severity=ERROR` and inspect `logging.googleapis.com/sourceLocation` and `scope`.
      2. Open correlated traces in **Cloud Trace** to identify whether the fault originates in NestJS, Cloud SQL, or Vertex AI.
      3. Inspect the `everlast-${var.environment}-observability` dashboard for matching HTTP 5xx or Google Cloud error spikes.
    EOT

    links {
      display_name = "Logs Explorer (EU bucket)"
      url          = local.console_logs_url
    }
    links {
      display_name = "Observability Dashboards"
      url          = local.console_dashboards_url
    }
    links {
      display_name = "Alerting Incidents"
      url          = local.console_incidents_url
    }
  }

  depends_on = [google_logging_metric.error_log_count]
}

# Rule 3: Cloud Run HTTP 5xx server errors (default: >= 5 per service in 5 min, ERROR)
resource "google_monitoring_alert_policy" "cloud_run_5xx" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Cloud Run HTTP 5xx server errors"
  combiner              = "OR"
  enabled               = var.alerting_enabled
  severity              = var.alert_severities.http_5xx
  notification_channels = local.severity_channels[var.alert_severities.http_5xx]
  user_labels = merge(local.alert_base_labels, {
    rule     = "cloud-run-5xx"
    severity = lower(var.alert_severities.http_5xx)
  })

  conditions {
    display_name = "Cloud Run 5xx responses >= ${var.alert_thresholds.http_5xx_count} in ${var.alert_thresholds.alignment_period}"

    condition_threshold {
      filter          = "metric.type = \"run.googleapis.com/request_count\" AND resource.type = \"cloud_run_revision\" AND resource.labels.service_name = monitoring.regex.full_match(\"everlast-${var.environment}-(api|worker|web)\") AND metric.labels.response_code_class = \"5xx\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = var.alert_thresholds.http_5xx_count - 1

      aggregations {
        alignment_period     = var.alert_thresholds.alignment_period
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close           = var.alert_strategy.auto_close
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.http_5xx] && local.severity_renotify_interval[var.alert_severities.http_5xx] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.http_5xx]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.http_5xx]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.http_5xx}][everlast-${var.environment}] Cloud Run HTTP 5xx errors"
    content   = <<-EOT
      ### Summary
      Cloud Run service `$${resource.label.service_name}` returned at least **${var.alert_thresholds.http_5xx_count}** HTTP `5xx` responses within `${var.alert_thresholds.alignment_period}`.

      This rule detects both application-level 500s and infrastructure-level 502/503/504 responses (container crash, OOM, startup probe failure, or Cloud Run proxy timeouts).

      ### Triage Steps
      1. Inspect **HTTP 5xx by route** on `everlast-${var.environment}-observability` and click an exemplar to jump to Cloud Trace.
      2. Check Cloud Run revision logs in `${local.app_logs_bucket}` for OOM kills, startup failures, or database connection errors.
      3. Roll back to the previous healthy Cloud Run revision if the spike started right after a deployment.
    EOT

    links {
      display_name = "Observability Dashboards"
      url          = local.console_dashboards_url
    }
    links {
      display_name = "Logs Explorer (EU bucket)"
      url          = local.console_logs_url
    }
    links {
      display_name = "Cloud Trace Explorer"
      url          = local.console_traces_url
    }
  }
}

# Rule 4: Outbound Google Cloud & Vertex AI dependency errors via OTel spanmetrics (default: >= 5 in 5 min, WARNING)
# Automatically disabled when otel_enabled = false (D28 rollback). PromQL manages its own auto-close.
resource "google_monitoring_alert_policy" "gcp_dependency_errors" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Google Cloud and Vertex AI dependency errors"
  combiner              = "OR"
  enabled               = var.alerting_enabled && var.otel_enabled
  severity              = var.alert_severities.gcp_dependency_error
  notification_channels = local.severity_channels[var.alert_severities.gcp_dependency_error]
  user_labels = merge(local.alert_base_labels, {
    rule     = "gcp-dependency-errors"
    severity = lower(var.alert_severities.gcp_dependency_error)
  })

  conditions {
    display_name = "OTel outbound GCP/Vertex AI errors >= ${var.alert_thresholds.gcp_dependency_error_count} in ${var.alert_thresholds.alignment_period}"

    condition_prometheus_query_language {
      query                     = local.gcp_dependency_error_promql
      duration                  = "60s"
      evaluation_interval       = "60s"
      disable_metric_validation = true
      labels = {
        environment = var.environment
        severity    = lower(var.alert_severities.gcp_dependency_error)
      }
    }
  }

  alert_strategy {
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.gcp_dependency_error] && local.severity_renotify_interval[var.alert_severities.gcp_dependency_error] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.gcp_dependency_error]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.gcp_dependency_error]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.gcp_dependency_error}][everlast-${var.environment}] Google Cloud / Vertex AI dependency errors"
    content   = <<-EOT
      ### Summary
      At least **${var.alert_thresholds.gcp_dependency_error_count}** outbound Google Cloud client spans ended with `STATUS_CODE_ERROR` within `${var.alert_thresholds.alignment_period}` (evaluated over the `${var.metrics_backend}` backend).

      This rule covers Vertex AI (Gemini/embeddings/sandbox), Cloud SQL, Cloud Storage, Document AI, Model Armor, Cloud Tasks, Identity Platform, Secret Manager, and Drive calls (`NFR-OBS-02`).

      ### Triage Steps
      1. Open **Google Cloud errors by service** on `everlast-${var.environment}-observability` to see which `gcp.client.service` is failing.
      2. Follow an exemplar into **Cloud Trace** and check `error.type`, `everlast.gcp.operation`, and `http.response.status_code` (for example Vertex AI `429` quota exhaustion or IAM `403`).
      3. Check Google Cloud Service Health and project quotas in `europe-west4` / `eu`.
    EOT

    links {
      display_name = "Observability Dashboards"
      url          = local.console_dashboards_url
    }
    links {
      display_name = "Cloud Trace Explorer"
      url          = local.console_traces_url
    }
    links {
      display_name = "Alerting Incidents"
      url          = local.console_incidents_url
    }
  }
}

# Rule 5: Asynchronous pipeline failures (Cloud Tasks queue attempts OR Cloud Run render job attempts, WARNING)
resource "google_monitoring_alert_policy" "async_task_failures" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Async Cloud Tasks and render job failures"
  combiner              = "OR"
  enabled               = var.alerting_enabled
  severity              = var.alert_severities.async_failures
  notification_channels = local.severity_channels[var.alert_severities.async_failures]
  user_labels = merge(local.alert_base_labels, {
    rule     = "async-failures"
    severity = lower(var.alert_severities.async_failures)
  })

  conditions {
    display_name = "Cloud Tasks failed attempts >= ${var.alert_thresholds.task_failure_count} in ${var.alert_thresholds.alignment_period}"

    condition_threshold {
      filter          = "metric.type = \"cloudtasks.googleapis.com/queue/task_attempt_count\" AND resource.type = \"cloud_tasks_queue\" AND resource.labels.queue_id = monitoring.regex.full_match(\"everlast-${var.environment}-(ingestion|studio)-queue\") AND metric.labels.response_code != \"OK\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = var.alert_thresholds.task_failure_count - 1

      aggregations {
        alignment_period     = var.alert_thresholds.alignment_period
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.queue_id", "metric.label.response_code"]
      }

      trigger {
        count = 1
      }
    }
  }

  conditions {
    display_name = "Render job failed task attempts >= ${var.alert_thresholds.render_failure_count} in ${var.alert_thresholds.alignment_period}"

    condition_threshold {
      filter          = "metric.type = \"run.googleapis.com/job/completed_task_attempt_count\" AND resource.type = \"cloud_run_job\" AND resource.labels.job_name = \"everlast-${var.environment}-render\" AND metric.labels.result = \"failed\""
      duration        = "0s"
      comparison      = "COMPARISON_GT"
      threshold_value = var.alert_thresholds.render_failure_count - 1

      aggregations {
        alignment_period     = var.alert_thresholds.alignment_period
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.job_name"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close           = var.alert_strategy.auto_close
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.async_failures] && local.severity_renotify_interval[var.alert_severities.async_failures] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.async_failures]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.async_failures]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.async_failures}][everlast-${var.environment}] Async Cloud Tasks / render job failures"
    content   = <<-EOT
      ### Summary
      Background ingestion or Studio processing encountered repeated failures within `${var.alert_thresholds.alignment_period}`:
      - Cloud Tasks non-`OK` attempts >= **${var.alert_thresholds.task_failure_count}** on `everlast-${var.environment}-(ingestion|studio)-queue`, OR
      - Cloud Run Job failed attempts >= **${var.alert_thresholds.render_failure_count}** on `everlast-${var.environment}-render`.

      ### Triage Steps
      1. Inspect `everlast-${var.environment}-worker` and `everlast-${var.environment}-render` logs in `${local.app_logs_bucket}`.
      2. Check Cloud Tasks queue retry counts and gRPC `response_code` (`UNAVAILABLE`, `INTERNAL`, `DEADLINE_EXCEEDED`, `PERMISSION_DENIED`).
      3. Verify worker OIDC invoker permissions and render job memory/timeout limits.
    EOT

    links {
      display_name = "Logs Explorer (EU bucket)"
      url          = local.console_logs_url
    }
    links {
      display_name = "Cloud Trace Explorer"
      url          = local.console_traces_url
    }
    links {
      display_name = "Alerting Incidents"
      url          = local.console_incidents_url
    }
  }
}

# Rule 6: Cloud SQL PostgreSQL unavailable (default: down for 120s, CRITICAL)
# Automatically disabled when db_active = false (e.g. `pnpm infra:pause` sets db_activation_policy = "NEVER").
resource "google_monitoring_alert_policy" "database_unavailable" {
  project               = var.project_id
  display_name          = "[everlast-${var.environment}] Cloud SQL PostgreSQL unavailable"
  combiner              = "OR"
  enabled               = var.alerting_enabled && var.db_active
  severity              = var.alert_severities.database_unavailable
  notification_channels = local.severity_channels[var.alert_severities.database_unavailable]
  user_labels = merge(local.alert_base_labels, {
    rule     = "database-unavailable"
    severity = lower(var.alert_severities.database_unavailable)
  })

  conditions {
    display_name = "Cloud SQL database/up < 1 for ${var.alert_thresholds.db_down_duration}"

    condition_threshold {
      filter          = "metric.type = \"cloudsql.googleapis.com/database/up\" AND resource.type = \"cloudsql_database\" AND resource.labels.database_id = \"${var.project_id}:everlast-${var.environment}-pg\""
      duration        = var.alert_thresholds.db_down_duration
      comparison      = "COMPARISON_LT"
      threshold_value = 1

      aggregations {
        alignment_period     = "60s"
        # The metric is a number (0 or 1). Cloud Monitoring rejects ALIGN_FRACTION_TRUE, which needs a boolean one.
        per_series_aligner   = "ALIGN_MIN"
        cross_series_reducer = "REDUCE_MIN"
        group_by_fields      = ["resource.label.database_id"]
      }

      trigger {
        count = 1
      }
    }
  }

  alert_strategy {
    auto_close           = var.alert_strategy.auto_close
    notification_prompts = ["OPENED", "CLOSED"]

    dynamic "notification_channel_strategy" {
      for_each = local.severity_has_channels[var.alert_severities.database_unavailable] && local.severity_renotify_interval[var.alert_severities.database_unavailable] != "" ? [1] : []
      content {
        notification_channel_names = local.severity_channels[var.alert_severities.database_unavailable]
        renotify_interval          = local.severity_renotify_interval[var.alert_severities.database_unavailable]
      }
    }
  }

  documentation {
    mime_type = "text/markdown"
    subject   = "[${var.alert_severities.database_unavailable}][everlast-${var.environment}] Cloud SQL PostgreSQL unavailable"
    content   = <<-EOT
      ### Summary
      Cloud SQL PostgreSQL instance `everlast-${var.environment}-pg` reported `database/up < 1` continuously for `${var.alert_thresholds.db_down_duration}`.

      PostgreSQL is the single relational, `pgvector`, and full-text search datastore for Everlast LM (`D1`, `D4`); all API and worker operations depend on it.

      ### Triage Steps
      1. Check Cloud SQL instance status (`pnpm infra:status` or Cloud SQL Console) — confirm this is not an intentional pause (`db_activation_policy = "NEVER"`).
      2. Inspect Cloud SQL operations, disk utilization, and failover / maintenance window logs.
      3. Escalate immediately if the instance failed to recover automatically.
    EOT

    links {
      display_name = "Alerting Incidents"
      url          = local.console_incidents_url
    }
    links {
      display_name = "Logs Explorer (EU bucket)"
      url          = local.console_logs_url
    }
  }
}

# ---------------------------------------------------------------------------
# 3. Declarative Maintenance Snoozes (optional)
# ---------------------------------------------------------------------------

resource "google_monitoring_snooze" "maintenance" {
  for_each = var.alert_maintenance_snoozes

  project      = var.project_id
  display_name = each.value.display_name

  interval {
    start_time = each.value.start_time
    end_time   = each.value.end_time
  }

  criteria {
    policies = (
      length(each.value.policy_keys) > 0
      ? [for key in each.value.policy_keys : local.alert_policy_meta[key].name]
      : (each.value.scope == "non_critical" ? local.non_critical_alert_policy_names : local.all_alert_policy_names)
    )
  }
}
