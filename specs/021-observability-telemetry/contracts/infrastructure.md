# Contract: Infrastructure (`D28`, FR-033, FR-035, `D3`)

`dev` only. All changes are OpenTofu in `infra/`; applying them is owner-run during the 4.5.5 cut-over
(`docs/deploy-v4.5-cutover.md`). Research: R4, R12, R14.

## Project services (`infra/modules/project_services`)

Add `telemetry.googleapis.com` and `observability.googleapis.com` to the required APIs (owner approval: `D28`).
`cloudtrace`, `monitoring`, `logging` are already enabled.

## IAM (`infra/modules/iam_identity`)

| Principal | Role | Condition |
| :- | :- | :- |
| `api` service account | `roles/telemetry.writer` | always |
| `worker` service account | `roles/telemetry.writer` | always |
| `api`, `worker` service accounts | `roles/monitoring.metricWriter` | only `otel_metrics_backend = "managed_prometheus"` |

No `roles/serviceusage.serviceUsageConsumer` unless the cut-over shows `USER_PROJECT_DENIED` (then a recorded follow-up).

## Compute (`infra/modules/compute`)

| Item | `api` | `worker` |
| :- | :- | :- |
| Sidecar container `otel-collector` | image digest (R1); args `--config=env:OTELCOL_CONFIG`; env `OTELCOL_CONFIG` = rendered template; resources `cpu = "0.5"`, `memory = "256Mi"` (plan default; tune after cut-over) | same |
| Startup probe | HTTP `13133` `/` | HTTP `13133` `/` |
| Liveness probe | HTTP `13133` `/` | none (request-based billing, R3) |
| Ingress container | `depends_on = ["otel-collector"]`; env `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318`, `OTEL_SERVICE_NAME=everlast-api`, `GCP_PROJECT_ID` | same with `everlast-worker` |
| CPU allocation | unchanged `cpu_idle = false` (`D16`) | unchanged `cpu_idle = true` |
| Variables | `otel_collector_image`, `otel_metrics_backend` (default `telemetry_api`), `otel_enabled` (default `true`; `false` removes sidecars and the endpoint env var) | |

`render` (job) and `web`: no sidecar. The worker passes the job's `traceparent` to `render` executions as an env override.

## Observability storage (new `infra/modules/observability`)

| Resource | Setting |
| :- | :- |
| `google_observability_project_settings` (`location = "global"`) | `default_storage_location = "eu"` |
| `google_observability_bucket` `_Trace` | `location = "europe-west4"`; created before the first span; if it already exists elsewhere, the plan records the exception instead of forcing replacement |
| `google_logging_project_bucket_config` `everlast-<env>-logs` | `location = "europe-west4"`, `enable_analytics = true`, `retention_days = 30` |
| `google_logging_project_sink` `everlast-<env>-app-logs` | destination: the bucket above; filter: `resource.type="cloud_run_revision" AND resource.labels.service_name=~"^everlast-<env>-(api|worker|web)$"` OR `resource.type="cloud_run_job" AND resource.labels.job_name="everlast-<env>-render"` |
| `_Default` sink exclusion | same filter, so these logs are stored once, in the EU bucket |
| `google_monitoring_dashboard` `everlast-<env>-observability` | widgets from catalog queries: GenAI latency P50/P95 with exemplars, tokens by model/feature, Google Cloud service calls/errors/latency, HTTP rate/errors/latency by route, notebook actions and tokens by notebook |

## Region map (`docs/gemini-model-region-map.md`)

New section "Telemetry storage": traces `europe-west4`; application logs `europe-west4`; Cloud Monitoring time series
`global` — **approved exception** (`D28`, 2026-12-14) for content-free telemetry; pre-switch logs remain in `global`.

## Verification

`tftest` for each module (plan-only, mocked provider) and `tofu validate` for `infra/environments/dev`; the live check
is Gate v4.5 #5 ([quickstart.md](../quickstart.md) §4).
