# Business Intelligence Data Product & Log Analytics Dashboard (business-intelligence/README.md).
# All BI storage stays in the EU (`europe-west4`, D3/D28) with zero idle compute cost (D4/CC-08).
# The BigQuery dataset, linked log dataset, and curated SQL views are opt-in (`enable_bi_bigquery = true`).

locals {
  logs_linked_dataset_id = "everlast_${var.environment}_logs_linked"
  bi_dataset_id          = "everlast_bi_${var.environment}"
  log_analytics_view     = "`${var.project_id}.${var.region}.${local.app_logs_bucket}._AllLogs`"

  bi_log_analytics_dashboard = {
    displayName = "everlast-${var.environment}-bi-log-analytics"
    mosaicLayout = {
      columns = 48
      tiles = [
        {
          xPos   = 0
          yPos   = 0
          width  = 48
          height = 4
          widget = {
            title = "Everlast LM — Business Intelligence (Log Analytics SQL)"
            sectionHeader = {
              subtitle     = "Error counts by severity, product usage actions, and Cloud Run HTTP breakdown queried directly from the EU log bucket (${local.app_logs_bucket})"
              dividerBelow = true
            }
          }
        },
        {
          xPos   = 0
          yPos   = 4
          width  = 24
          height = 16
          widget = {
            title = "Errors & Warnings by Severity and Service (Count)"
            xyChart = {
              dataSets = [
                {
                  timeSeriesQuery = {
                    opsAnalyticsQuery = {
                      sql = <<-SQL
                        SELECT
                          TIMESTAMP_TRUNC(timestamp, HOUR) AS bucket_time,
                          COALESCE(
                            JSON_VALUE(resource.labels, '$.service_name'),
                            JSON_VALUE(resource.labels, '$.job_name'),
                            'unknown'
                          ) AS service_name,
                          severity,
                          COUNT(*) AS error_count
                        FROM ${local.log_analytics_view}
                        WHERE severity IN ('WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')
                        GROUP BY bucket_time, service_name, severity
                        ORDER BY bucket_time
                      SQL
                    }
                  }
                  plotType   = "STACKED_BAR"
                  targetAxis = "Y1"
                }
              ]
              yAxis = { scale = "LINEAR" }
            }
          }
        },
        {
          xPos   = 24
          yPos   = 4
          width  = 24
          height = 16
          widget = {
            title = "Error Summary Table by Service & Severity"
            timeSeriesTable = {
              dataSets = [
                {
                  timeSeriesQuery = {
                    opsAnalyticsQuery = {
                      sql = <<-SQL
                        SELECT
                          COALESCE(
                            JSON_VALUE(resource.labels, '$.service_name'),
                            JSON_VALUE(resource.labels, '$.job_name'),
                            'unknown'
                          ) AS service_name,
                          severity,
                          COUNT(*) AS entry_count,
                          COUNT(DISTINCT trace) AS affected_traces
                        FROM ${local.log_analytics_view}
                        WHERE severity IN ('WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')
                        GROUP BY service_name, severity
                        ORDER BY entry_count DESC
                      SQL
                    }
                  }
                }
              ]
            }
          }
        },
        {
          xPos   = 0
          yPos   = 20
          width  = 24
          height = 16
          widget = {
            title = "Product Usage Actions by Action & Outcome (everlast.usage)"
            xyChart = {
              dataSets = [
                {
                  timeSeriesQuery = {
                    opsAnalyticsQuery = {
                      sql = <<-SQL
                        SELECT
                          TIMESTAMP_TRUNC(timestamp, DAY) AS usage_day,
                          JSON_VALUE(json_payload, '$."everlast.action"') AS action,
                          JSON_VALUE(json_payload, '$."everlast.outcome"') AS outcome,
                          COUNT(*) AS action_count
                        FROM ${local.log_analytics_view}
                        WHERE JSON_VALUE(json_payload, '$.event_name') = 'everlast.usage'
                        GROUP BY usage_day, action, outcome
                        ORDER BY usage_day
                      SQL
                    }
                  }
                  plotType   = "STACKED_BAR"
                  targetAxis = "Y1"
                }
              ]
              yAxis = { scale = "LINEAR" }
            }
          }
        },
        {
          xPos   = 24
          yPos   = 20
          width  = 24
          height = 16
          widget = {
            title = "API & Web HTTP Requests by Service & Status Class (Log Analytics)"
            timeSeriesTable = {
              dataSets = [
                {
                  timeSeriesQuery = {
                    opsAnalyticsQuery = {
                      sql = <<-SQL
                        SELECT
                          JSON_VALUE(resource.labels, '$.service_name') AS service_name,
                          CONCAT(CAST(DIV(http_request.status, 100) AS STRING), 'xx') AS status_class,
                          COUNT(*) AS total_requests,
                          ROUND(APPROX_QUANTILES(http_request.latency.seconds * 1000.0 + http_request.latency.nanos / 1000000.0, 100)[OFFSET(95)], 1) AS p95_latency_ms
                        FROM ${local.log_analytics_view}
                        WHERE resource.type = 'cloud_run_revision' AND http_request.status IS NOT NULL
                        GROUP BY service_name, status_class
                        ORDER BY total_requests DESC
                      SQL
                    }
                  }
                }
              ]
            }
          }
        }
      ]
    }
  }
}

# Companion Cloud Monitoring dashboard backed by Log Analytics SQL on the EU application log bucket.
resource "google_monitoring_dashboard" "bi_log_analytics" {
  project        = var.project_id
  dashboard_json = jsonencode(local.bi_log_analytics_dashboard)

  depends_on = [google_logging_project_bucket_config.app_logs]
}

# Zero-copy BigQuery linked dataset over the EU Log Analytics bucket (opt-in).
resource "google_logging_linked_dataset" "app_logs" {
  count = var.enable_bi_bigquery ? 1 : 0

  link_id     = local.logs_linked_dataset_id
  bucket      = google_logging_project_bucket_config.app_logs.bucket_id
  parent      = "projects/${var.project_id}"
  location    = var.region
  description = "Zero-copy BigQuery link for ${local.app_logs_bucket} (${var.environment}, EU per D3/D28)."

  depends_on = [google_logging_project_bucket_config.app_logs]
}

# Curated product-owned BI dataset published for internal dashboards and future company data lake subscriptions.
resource "google_bigquery_dataset" "bi" {
  count = var.enable_bi_bigquery ? 1 : 0

  project       = var.project_id
  dataset_id    = local.bi_dataset_id
  friendly_name = "Everlast LM Business Intelligence (${var.environment})"
  description   = "Curated, content-free Business Intelligence data product views governed by OpenTelemetry Weaver (business-intelligence/contracts/data-product.yaml)."
  location      = var.region
  labels = merge(var.labels, {
    data_product = "everlast-lm-bi"
  })

  lifecycle {
    postcondition {
      condition     = self.location == "europe-west4"
      error_message = "BI BigQuery dataset must stay in europe-west4 (D3, D28)."
    }
  }
}

resource "google_bigquery_table" "v_errors_daily" {
  count = var.enable_bi_bigquery ? 1 : 0

  project             = var.project_id
  dataset_id          = google_bigquery_dataset.bi[0].dataset_id
  table_id            = "v_errors_daily"
  description         = "Daily application error and warning counts grouped by severity and Everlast LM service/job."
  deletion_protection = false

  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT
        DATE(timestamp) AS usage_date,
        COALESCE(
          JSON_VALUE(resource.labels, '$.service_name'),
          JSON_VALUE(resource.labels, '$.job_name'),
          'unknown'
        ) AS service_name,
        severity,
        COUNT(*) AS entry_count,
        COUNT(DISTINCT trace) AS affected_traces
      FROM `${var.project_id}.${local.logs_linked_dataset_id}._AllLogs`
      WHERE severity IN ('WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')
      GROUP BY 1, 2, 3
    SQL
  }

  depends_on = [google_logging_linked_dataset.app_logs]
}

resource "google_bigquery_table" "v_api_web_health_daily" {
  count = var.enable_bi_bigquery ? 1 : 0

  project             = var.project_id
  dataset_id          = google_bigquery_dataset.bi[0].dataset_id
  table_id            = "v_api_web_health_daily"
  description         = "Daily HTTP request volume, status classes, and P50/P95 response times across everlast-web, everlast-api, and everlast-worker."
  deletion_protection = false

  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT
        DATE(timestamp) AS usage_date,
        JSON_VALUE(resource.labels, '$.service_name') AS service_name,
        http_request.request_method AS http_method,
        CONCAT(CAST(DIV(http_request.status, 100) AS STRING), 'xx') AS status_class,
        COUNT(*) AS total_requests,
        COUNTIF(http_request.status >= 500) AS server_error_requests,
        APPROX_QUANTILES(http_request.latency.seconds * 1000.0 + http_request.latency.nanos / 1000000.0, 100)[OFFSET(50)] AS p50_latency_ms,
        APPROX_QUANTILES(http_request.latency.seconds * 1000.0 + http_request.latency.nanos / 1000000.0, 100)[OFFSET(95)] AS p95_latency_ms
      FROM `${var.project_id}.${local.logs_linked_dataset_id}._AllLogs`
      WHERE
        resource.type = 'cloud_run_revision'
        AND http_request IS NOT NULL
        AND http_request.status IS NOT NULL
      GROUP BY 1, 2, 3, 4
    SQL
  }

  depends_on = [google_logging_linked_dataset.app_logs]
}

resource "google_bigquery_table" "v_product_usage_daily" {
  count = var.enable_bi_bigquery ? 1 : 0

  project             = var.project_id
  dataset_id          = google_bigquery_dataset.bi[0].dataset_id
  table_id            = "v_product_usage_daily"
  description         = "Daily Everlast LM notebook actions, outcomes, and active notebooks/users (Weaver event everlast.usage)."
  deletion_protection = false

  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT
        DATE(timestamp) AS usage_date,
        JSON_VALUE(json_payload, '$."everlast.action"') AS everlast_action,
        JSON_VALUE(json_payload, '$."everlast.outcome"') AS everlast_outcome,
        JSON_VALUE(json_payload, '$."everlast.studio.artifact_type"') AS everlast_studio_artifact_type,
        JSON_VALUE(json_payload, '$."everlast.source.media_type"') AS everlast_source_media_type,
        COUNT(*) AS action_count,
        COUNT(DISTINCT JSON_VALUE(json_payload, '$."everlast.notebook.id"')) AS active_notebooks,
        COUNT(DISTINCT JSON_VALUE(json_payload, '$."user.id"')) AS active_users
      FROM `${var.project_id}.${local.logs_linked_dataset_id}._AllLogs`
      WHERE JSON_VALUE(json_payload, '$.event_name') = 'everlast.usage'
      GROUP BY 1, 2, 3, 4, 5
    SQL
  }

  depends_on = [google_logging_linked_dataset.app_logs]
}

resource "google_bigquery_table" "v_ai_usage_daily" {
  count = var.enable_bi_bigquery && var.bi_trace_linked_dataset_id != "" ? 1 : 0

  project             = var.project_id
  dataset_id          = google_bigquery_dataset.bi[0].dataset_id
  table_id            = "v_ai_usage_daily"
  description         = "Daily Gemini inference and embedding calls, token totals, and P50/P95 latency by model and Everlast feature."
  deletion_protection = false

  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT
        DATE(start_time) AS usage_date,
        JSON_VALUE(resource.attributes, '$."service.name"') AS service_name,
        JSON_VALUE(attributes, '$."gen_ai.provider.name"') AS gen_ai_provider_name,
        JSON_VALUE(attributes, '$."gen_ai.request.model"') AS gen_ai_request_model,
        JSON_VALUE(attributes, '$."gen_ai.operation.name"') AS gen_ai_operation_name,
        JSON_VALUE(attributes, '$."everlast.feature"') AS everlast_feature,
        COUNT(*) AS total_calls,
        COUNTIF(status.code = 2) AS failed_calls,
        SUM(COALESCE(SAFE_CAST(JSON_VALUE(attributes, '$."gen_ai.usage.input_tokens"') AS INT64), 0)) AS input_tokens,
        SUM(COALESCE(SAFE_CAST(JSON_VALUE(attributes, '$."gen_ai.usage.output_tokens"') AS INT64), 0)) AS output_tokens,
        SUM(COALESCE(SAFE_CAST(JSON_VALUE(attributes, '$."gen_ai.usage.cache_read.input_tokens"') AS INT64), 0)) AS cache_read_input_tokens,
        SUM(COALESCE(SAFE_CAST(JSON_VALUE(attributes, '$."gen_ai.usage.reasoning.output_tokens"') AS INT64), 0)) AS reasoning_output_tokens,
        APPROX_QUANTILES(duration_nano / 1000000.0, 100)[OFFSET(50)] AS p50_latency_ms,
        APPROX_QUANTILES(duration_nano / 1000000.0, 100)[OFFSET(95)] AS p95_latency_ms
      FROM `${var.project_id}.${var.bi_trace_linked_dataset_id}._AllSpans`
      WHERE JSON_VALUE(attributes, '$."gen_ai.request.model"') IS NOT NULL
      GROUP BY 1, 2, 3, 4, 5, 6
    SQL
  }
}

resource "google_bigquery_table" "v_cloud_costs_daily" {
  count = var.enable_bi_bigquery && var.bi_billing_export_table != "" ? 1 : 0

  project             = var.project_id
  dataset_id          = google_bigquery_dataset.bi[0].dataset_id
  table_id            = "v_cloud_costs_daily"
  description         = "Daily net Google Cloud cost for Everlast LM grouped by service, SKU, and environment label."
  deletion_protection = false

  view {
    use_legacy_sql = false
    query          = <<-SQL
      SELECT
        DATE(usage_start_time) AS usage_date,
        project.id AS project_id,
        service.description AS service_description,
        sku.description AS sku_description,
        COALESCE(
          (SELECT value FROM UNNEST(labels) WHERE key = 'app' LIMIT 1),
          'unlabeled-project-level'
        ) AS product_label,
        COALESCE(
          (SELECT value FROM UNNEST(labels) WHERE key = 'environment' LIMIT 1),
          '${var.environment}'
        ) AS environment_label,
        currency,
        ROUND(SUM(cost), 6) AS gross_cost,
        ROUND(SUM(cost) + IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(credits) AS c)), 0), 6) AS net_cost
      FROM `${var.project_id}.${var.bi_billing_export_table}`
      WHERE
        project.id = '${var.project_id}'
        AND (
          EXISTS (SELECT 1 FROM UNNEST(labels) WHERE key = 'app' AND value = 'everlast-lm')
          OR service.description IN ('Vertex AI', 'Cloud Document AI', 'Cloud Speech-to-Text')
        )
      GROUP BY 1, 2, 3, 4, 5, 6, 7
    SQL
  }
}
