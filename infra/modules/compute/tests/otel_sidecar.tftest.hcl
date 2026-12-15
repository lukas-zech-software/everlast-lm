# [021-observability-telemetry] T067 — collector sidecars on api and worker (FR-013, FR-033, FR-034, D16, D28;
# contracts/infrastructure.md, contracts/collector-config.md). Mocked plans only: no credentials or provider calls.
mock_provider "google" {}
mock_provider "google-beta" {}

variables {
  project_id                          = "everlast-test"
  environment                         = "dev"
  region                              = "europe-west4"
  api_image                           = "europe-west4-docker.pkg.dev/everlast-test/everlast/api:test"
  worker_image                        = "europe-west4-docker.pkg.dev/everlast-test/everlast/everlast:test"
  api_service_account_email           = "api@everlast-test.iam.gserviceaccount.com"
  worker_service_account_email        = "worker@everlast-test.iam.gserviceaccount.com"
  tasks_invoker_service_account_email = "tasks@everlast-test.iam.gserviceaccount.com"
  sql_connection_name                 = "everlast-test:europe-west4:everlast"
  database_name                       = "everlast"
  api_db_iam_username                 = "api@everlast-test.iam"
  worker_db_iam_username              = "worker@everlast-test.iam"
  workspace_bucket_name               = "everlast-test-workspace"
  ingestion_queue_name                = "everlast-dev-ingestion-queue"
  studio_queue_name                   = "everlast-dev-studio-queue"
  document_ai_layout_processor_name   = "projects/everlast-test/locations/eu/processors/123"
  secret_ids                          = {}
  web_image                           = "europe-west4-docker.pkg.dev/everlast-test/everlast/web:test"
  web_service_account_email           = "web@everlast-test.iam.gserviceaccount.com"
  api_origin                          = "https://everlast-dev-api-123456789012.europe-west4.run.app"
  web_origin                          = "https://everlast-dev-web-123456789012.europe-west4.run.app"
}

run "api_and_worker_run_a_pinned_collector_sidecar" {
  command = plan
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).image == var.otel_collector_image && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).image == var.otel_collector_image
    error_message = "FR-033: both services run the collector image pinned by the variable."
  }
  assert {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.otel_collector_image)) && !can(regex(":latest", var.otel_collector_image))
    error_message = "The default collector image is pinned by digest (research R1)."
  }
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).args == tolist(["--config=env:OTELCOL_CONFIG"]) && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).args == tolist(["--config=env:OTELCOL_CONFIG"])
    error_message = "The collector reads its rendered configuration from OTELCOL_CONFIG; the entrypoint keeps its feature gates."
  }
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).resources[0].limits.cpu == "0.5" && one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).resources[0].limits.memory == "256Mi" && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).resources[0].limits.cpu == "0.5" && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).resources[0].limits.memory == "256Mi"
    error_message = "Sidecar resources are cpu 0.5 and memory 256Mi."
  }
  assert {
    condition     = google_cloud_run_v2_service.api.template[0].containers[0].name == "api" && google_cloud_run_v2_service.worker.template[0].containers[0].name == "worker"
    error_message = "The ingress container stays first."
  }
}

run "probes_follow_the_billing_mode" {
  command = plan
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).startup_probe[0].http_get[0].port == 13133 && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).startup_probe[0].http_get[0].port == 13133
    error_message = "Both sidecars have a startup probe on the health_check port 13133."
  }
  assert {
    condition     = length(one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).liveness_probe) == 1 && one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).liveness_probe[0].http_get[0].port == 13133
    error_message = "The api sidecar has a liveness probe (instance-based billing, D16)."
  }
  assert {
    condition     = length(one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).liveness_probe) == 0
    error_message = "The worker sidecar has no liveness probe (request-based billing, research R3)."
  }
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).resources[0].cpu_idle == false && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).resources[0].cpu_idle == true
    error_message = "D16 / R3: api keeps CPU allocated, worker stays on request-based billing."
  }
}

run "ingress_containers_wait_for_the_collector_and_export_to_it" {
  command = plan
  assert {
    condition     = one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).depends_on == tolist(["otel-collector"]) && one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).depends_on == tolist(["otel-collector"])
    error_message = "FR-034: the ingress container starts after the collector is healthy."
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "OTEL_EXPORTER_OTLP_ENDPOINT"]) == "http://127.0.0.1:4318" && one([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).env : e.value if e.name == "OTEL_EXPORTER_OTLP_ENDPOINT"]) == "http://127.0.0.1:4318"
    error_message = "The SDK exports to the sidecar over IPv4 loopback (Node may resolve localhost to ::1)."
  }
  assert {
    condition     = one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.value if e.name == "OTEL_SERVICE_NAME"]) == "everlast-api" && one([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).env : e.value if e.name == "OTEL_SERVICE_NAME"]) == "everlast-worker"
    error_message = "Each service exports under its own service.name."
  }
}

run "collector_config_follows_the_contract" {
  command = plan
  assert {
    condition     = contains(keys(yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).processors), "batch") && !contains(keys(yamldecode(one([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).processors), "batch")
    error_message = "R3: only api batches; the worker exports synchronously."
  }
  assert {
    condition     = alltrue([for name, exporter in yamldecode(one([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).exporters : exporter.sending_queue.enabled == false]) && alltrue([for name, exporter in yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).exporters : try(exporter.sending_queue.enabled, true) != false])
    error_message = "R3: the worker's exporters return only after Google accepted the data (sending_queue disabled)."
  }
  assert {
    condition     = toset([for d in yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.dimensions : d.name]) == toset(["http.request.method", "http.route", "http.response.status_code", "gcp.client.service", "everlast.gcp.operation", "gen_ai.provider.name", "gen_ai.request.model", "gen_ai.operation.name", "everlast.feature", "error.type"])
    error_message = "FR-013 / research R12: spanmetrics dimensions are exactly the bounded list."
  }
  assert {
    condition     = length([for d in yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.dimensions : d.name if startswith(d.name, "code.") || startswith(d.name, "url.") || contains(["everlast.notebook.id", "user.id"], d.name)]) == 0
    error_message = "NFR-SEC-01: no code location, URL, notebook or user ID becomes a metric dimension."
  }
  assert {
    condition     = yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.histogram.unit == "s" && yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.histogram.explicit.buckets == ["5ms", "10ms", "25ms", "50ms", "100ms", "250ms", "500ms", "1s", "2500ms", "5s", "10s", "20s", "30s", "60s", "120s"]
    error_message = "FR-013: seconds with the buckets 0.005 … 120 s."
  }
  assert {
    condition     = yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.aggregation_cardinality_limit == 500 && yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.exemplars.enabled == true && yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).connectors.spanmetrics.exemplars.max_per_data_point == 5
    error_message = "FR-013: cardinality limit 500 and up to 5 exemplars per data point."
  }
  assert {
    condition     = yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).receivers.otlp.protocols.grpc.endpoint == "127.0.0.1:4317" && yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).receivers.otlp.protocols.http.endpoint == "127.0.0.1:4318"
    error_message = "The OTLP receivers listen on IPv4 loopback only."
  }
  assert {
    condition     = alltrue([for name, exporter in yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).exporters : exporter.endpoint == "telemetry.googleapis.com:443" if startswith(name, "otlp")])
    error_message = "Exporters send only to Google endpoints."
  }
  assert {
    condition     = contains(yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).service.pipelines["metrics/derived"].exporters, "otlp_grpc/metrics") && !contains(keys(yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).exporters), "googlemanagedprometheus")
    error_message = "R2: the default backend sends derived metrics to the Telemetry API."
  }
}

run "managed_prometheus_routes_only_the_derived_pipeline" {
  command = plan
  variables {
    otel_metrics_backend = "managed_prometheus"
  }
  assert {
    condition     = yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).service.pipelines["metrics/derived"].exporters == ["googlemanagedprometheus"] && yamldecode(one([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]).env : e.value if e.name == "OTELCOL_CONFIG"])).service.pipelines.metrics.exporters == ["otlp_grpc/metrics"]
    error_message = "R2: only the derived pipeline switches to googlemanagedprometheus."
  }
}

run "an_unknown_metrics_backend_is_rejected" {
  command = plan
  variables {
    otel_metrics_backend = "stackdriver"
  }
  expect_failures = [var.otel_metrics_backend]
}

run "otel_disabled_removes_sidecars_and_endpoint" {
  command = plan
  variables {
    otel_enabled = false
  }
  assert {
    condition     = length([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "otel-collector"]) == 0 && length([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "otel-collector"]) == 0
    error_message = "FR-033 rollback: otel_enabled = false removes both sidecars."
  }
  assert {
    condition     = length([for e in one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).env : e.name if startswith(e.name, "OTEL_")]) == 0 && length([for e in one([for c in google_cloud_run_v2_service.worker.template[0].containers : c if c.name == "worker"]).env : e.name if startswith(e.name, "OTEL_")]) == 0
    error_message = "Without a collector the SDK stays a no-op (FR-010): no OTEL_* variables."
  }
  assert {
    condition     = length(coalesce(one([for c in google_cloud_run_v2_service.api.template[0].containers : c if c.name == "api"]).depends_on, [])) == 0
    error_message = "Without a collector nothing waits for it."
  }
}
