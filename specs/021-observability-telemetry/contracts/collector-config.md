# Contract: Collector sidecar configuration (`NFR-OBS-01..03`, `D28`)

Rendered by OpenTofu from `infra/modules/compute/otel/collector.yaml.tftpl`; delivered as env var `OTELCOL_CONFIG`;
container args `--config=env:OTELCOL_CONFIG` (the image entrypoint keeps its feature gates). Research: R1, R2, R3, R12.

## Image

`us-docker.pkg.dev/cloud-ops-agents-artifacts/google-cloud-opentelemetry-collector/otelcol-google@sha256:0636f9e9b777de1ac52107ee3d527ba01ac58667b609638cccaa80d7e9c916f8`
(tag `0.166.0`). Upgrades change the digest in one variable and rerun `validate`.

## Template variables

| Variable | Values | `api` | `worker` |
| :- | :- | :- | :- |
| `project_id` | GCP project | dev project | dev project |
| `batching` | `true` / `false` | `true` | `false` (synchronous export, R3) |
| `metrics_backend` | `telemetry_api` / `managed_prometheus` | `telemetry_api` (default) | same |

## Required elements

| Element | Setting |
| :- | :- |
| `extensions` | `health_check` (`0.0.0.0:13133`), `googleclientauth` |
| `receivers.otlp` | `grpc` on `127.0.0.1:4317`, `http` on `127.0.0.1:4318` (IPv4 loopback; Node may resolve `localhost` to `::1`) |
| `processors` | `memory_limiter` (`check_interval: 1s`, `limit_mib: 128`, `spike_limit_mib: 32`); `resourcedetection` (`detectors: [gcp]`); `resource/gcp_project_id`; `metricstarttime`; Google's `transform/collision` and `transform/prometheus_unknown_types`; `batch` only when `batching = true` |
| `connectors.spanmetrics` | `namespace: traces.span.metrics`; `histogram.unit: s`; explicit buckets `[5ms, 10ms, 25ms, 50ms, 100ms, 250ms, 500ms, 1s, 2500ms, 5s, 10s, 20s, 30s, 60s, 120s]` (the connector takes durations; = 0.005…120 s, flow-back T071); `exemplars.enabled: true`, `max_per_data_point: 5`; `aggregation_cardinality_limit: 500`; `metrics_flush_interval: 15s`; dimensions `http.request.method`, `http.route`, `http.response.status_code`, `gcp.client.service`, `everlast.gcp.operation`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.operation.name`, `everlast.feature`, `error.type` |
| `exporters` | `otlp_grpc/traces` and `otlp_grpc/metrics` → `telemetry.googleapis.com:443`, `auth.authenticator: googleclientauth`; `sending_queue.enabled: false` when `batching = false`. `googlemanagedprometheus` replaces `otlp_grpc/metrics` for the **derived** pipeline only when `metrics_backend = managed_prometheus` |
| `pipelines` | `traces`: `otlp` → memory_limiter, resourcedetection, resource/gcp_project_id, [batch] → `otlp_grpc/traces`, `spanmetrics`. `metrics`: `otlp` → memory_limiter, resourcedetection, resource/gcp_project_id, metricstarttime, transforms, [batch] → `otlp_grpc/metrics`. `metrics/derived`: `spanmetrics` → the same processors → `otlp_grpc/metrics`, or `googlemanagedprometheus` with `metrics_backend = managed_prometheus` (flow-back T071: two pipelines, so only the derived metrics switch backend) |
| `service.telemetry` | collector's own logs at `warn` |

## Forbidden

`code.*`, `url.*`, `everlast.notebook.id`, `user.id` and any other ID in `spanmetrics.dimensions`; `:latest` image
tags; exporters to anything but Google endpoints.

## Verification

- CI: both rendered variants (`batching` true/false) pass `otelcol-google validate --config=…` in Docker.
- `tftest`: the sidecar has `startup_probe` on `13133`; `api` also a liveness probe, `worker` none; ingress container
  depends on the collector (`depends_on`); dimensions exclude forbidden keys (string assertions on the rendered YAML).
