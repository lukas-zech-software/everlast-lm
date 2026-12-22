-- generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`.
--
-- Everlast LM Business Intelligence — Curated BigQuery Views (EU / europe-west4)
--
-- Replace placeholders before running manually, or deploy via OpenTofu (`enable_bi_bigquery = true`):
--              e.g. lukas-gcloud-playground
--                     e.g. dev
--     e.g. everlast_dev_logs_linked
--    e.g. everlast_dev_trace_linked  (linked from `_Trace` observability bucket)
--    e.g. billing_export.gcp_billing_export_v1_XXXXXX
--
-- Privacy guarantee (NFR-SEC-01, D28): every view exposes content-free counts, durations,
-- models, features, severities, and internal IDs only — never prompts, source text, or emails.

-- ============================================================================
-- Section 1: Cloud Costs by Service & Product (Authoritative Cloud Billing)
-- ============================================================================
CREATE OR REPLACE VIEW `.everlast_bi_.v_cloud_costs_daily`
OPTIONS (
  description = "Daily net Google Cloud cost for Everlast LM grouped by service, SKU, and environment label."
) AS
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
    ''
  ) AS environment_label,
  currency,
  ROUND(SUM(cost), 6) AS gross_cost,
  ROUND(SUM(cost) + IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(credits) AS c)), 0), 6) AS net_cost
FROM `.`
WHERE
  project.id = ''
  AND (
    EXISTS (SELECT 1 FROM UNNEST(labels) WHERE key = 'app' AND value = 'everlast-lm')
    -- Project-level AI API charges (e.g. Vertex AI / Document AI) may not carry resource labels.
    OR service.description IN ('Vertex AI', 'Cloud Document AI', 'Cloud Speech-to-Text')
  )
GROUP BY 1, 2, 3, 4, 5, 6, 7;

-- ============================================================================
-- Section 2a: AI Usage — Gemini Tokens & Latency (from Linked `_Trace` Bucket)
-- ============================================================================
CREATE OR REPLACE VIEW `.everlast_bi_.v_ai_usage_daily`
OPTIONS (
  description = "Daily Gemini inference and embedding calls, token totals, and P50/P95 latency by model and Everlast feature (Weaver span.everlast.gen_ai.inference)."
) AS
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
FROM `.._AllSpans`
WHERE JSON_VALUE(attributes, '$."gen_ai.request.model"') IS NOT NULL
GROUP BY 1, 2, 3, 4, 5, 6;

-- ============================================================================
-- Section 2b: Product Usage Actions (from Linked `everlast-<env>-logs` Bucket)
-- ============================================================================
CREATE OR REPLACE VIEW `.everlast_bi_.v_product_usage_daily`
OPTIONS (
  description = "Daily Everlast LM notebook actions, outcomes, and active notebooks/users (Weaver event everlast.usage)."
) AS
SELECT
  DATE(timestamp) AS usage_date,
  JSON_VALUE(json_payload, '$."everlast.action"') AS everlast_action,
  JSON_VALUE(json_payload, '$."everlast.outcome"') AS everlast_outcome,
  JSON_VALUE(json_payload, '$."everlast.studio.artifact_type"') AS everlast_studio_artifact_type,
  JSON_VALUE(json_payload, '$."everlast.source.media_type"') AS everlast_source_media_type,
  COUNT(*) AS action_count,
  COUNT(DISTINCT JSON_VALUE(json_payload, '$."everlast.notebook.id"')) AS active_notebooks,
  COUNT(DISTINCT JSON_VALUE(json_payload, '$."user.id"')) AS active_users
FROM `.._AllLogs`
WHERE JSON_VALUE(json_payload, '$.event_name') = 'everlast.usage'
GROUP BY 1, 2, 3, 4, 5;

-- ============================================================================
-- Section 3: API & Web Health, Latency & Request Totals (Cloud Run Request Logs)
-- ============================================================================
CREATE OR REPLACE VIEW `.everlast_bi_.v_api_web_health_daily`
OPTIONS (
  description = "Daily HTTP request volume, status classes, and P50/P95 response times across everlast-web, everlast-api, and everlast-worker."
) AS
SELECT
  DATE(timestamp) AS usage_date,
  JSON_VALUE(resource.labels, '$.service_name') AS service_name,
  http_request.request_method AS http_method,
  CONCAT(CAST(DIV(http_request.status, 100) AS STRING), 'xx') AS status_class,
  COUNT(*) AS total_requests,
  COUNTIF(http_request.status >= 500) AS server_error_requests,
  APPROX_QUANTILES(http_request.latency.seconds * 1000.0 + http_request.latency.nanos / 1000000.0, 100)[OFFSET(50)] AS p50_latency_ms,
  APPROX_QUANTILES(http_request.latency.seconds * 1000.0 + http_request.latency.nanos / 1000000.0, 100)[OFFSET(95)] AS p95_latency_ms
FROM `.._AllLogs`
WHERE
  resource.type = 'cloud_run_revision'
  AND http_request IS NOT NULL
  AND http_request.status IS NOT NULL
GROUP BY 1, 2, 3, 4;

-- ============================================================================
-- Section 4: Errors — Count & Severity (from Linked `everlast-<env>-logs` Bucket)
-- ============================================================================
CREATE OR REPLACE VIEW `.everlast_bi_.v_errors_daily`
OPTIONS (
  description = "Daily application error and warning counts grouped by severity and Everlast LM service/job."
) AS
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
FROM `.._AllLogs`
WHERE severity IN ('WARNING', 'ERROR', 'CRITICAL', 'ALERT', 'EMERGENCY')
GROUP BY 1, 2, 3;