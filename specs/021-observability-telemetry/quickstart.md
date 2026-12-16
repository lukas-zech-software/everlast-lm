# Quickstart & Validation: Observability & Telemetry (Package 4.5.7)

Runnable checks proving `NFR-OBS-01..05` and Gate v4.5 #5. §1–§3 are local and CI checks at `$0` without cloud
access; §4 is the one-off, owner-run `dev` check during the 4.5.5 cut-over (`D24`). Contracts:
[telemetry-signals](contracts/telemetry-signals.md), [log entry](contracts/log-entry.schema.json),
[collector](contracts/collector-config.md), [infrastructure](contracts/infrastructure.md).

## Prerequisites

- Worktree on `021-observability-telemetry`, `pnpm install`, local PostgreSQL as for the existing integration suite.
- Docker (for Weaver and the collector `validate` step).

## 1. Unit and integration suites (SC-001…SC-006, SC-009)

```bash
pnpm test:unit                 # telemetry package: classifier, logger, token processor, usage helpers, filter
pnpm test:integration          # api/worker span trees, redaction markers, collector outage, routes, usage, propagation
pnpm test:scripts              # includes the hand-typed-name check
```

Expected: all green; the redaction test reports 0 markers; the outage test shows unchanged responses and ≤ 1
export-failure warning per minute; the existing Gate v1.0–v4.0 suites stay green.

Development content mode (`DEV-10`, `D29`; FR-036–FR-041):

```bash
pnpm test:unit-full            # *.full.test.ts with EVERLAST_TELEMETRY_CONTENT=full: complete content, masked credentials
```

`test:unit` and `test:integration` run in mode `redacted` and keep proving FR-030.

## 2. Governance (SC-007, Gate v4.5 #5a)

```bash
pnpm telemetry:check           # weaver registry check (pinned v0.29.0, Docker)
pnpm telemetry:generate        # regenerate code, docs/TELEMETRY_CATALOG.md and the dashboards; then (empty = no drift):
git status --porcelain packages/telemetry/src/generated docs/TELEMETRY_CATALOG.md infra/modules/observability/dashboards
pnpm telemetry:diff            # weaver registry diff against origin/release/v4.5
pnpm telemetry:live-check      # starts weaver live-check (OTLP gRPC :4317, admin :4320), runs the telemetry
                               # integration tests with TELEMETRY_ATTRIBUTE_FILTER=off, stops, prints the report
```

Expected: no violations; 100 % of observed custom signals declared. Negative proofs (run once, then revert): add an
undeclared attribute → live-check fails naming it; edit the registry without regenerating → drift check fails; rename a
metric without `deprecated` → diff check fails.

## 3. Collector and infrastructure (FR-033)

```bash
pnpm telemetry:collector-validate   # renders both template variants and runs otelcol-google validate in Docker
tofu -chdir=infra/modules/compute test
tofu -chdir=infra/modules/iam_identity test
tofu -chdir=infra/modules/observability test
tofu -chdir=infra/modules/project_services test
tofu -chdir=infra/environments/dev test
tofu -chdir=infra/environments/dev validate
```

Expected: both collector variants valid; `tftest` asserts probes, `depends_on`, IAM, buckets, sink/exclusion and that
`spanmetrics` dimensions exclude `code.*`, URLs and IDs.

## 4. Live check on `dev` (Gate v4.5 #5b/#5c, SC-008) — owner-run during the cut-over

Follow `docs/deploy-v4.5-cutover.md` §2a (APIs, `_Trace` check and import, plan, rollback). Before the first deploy
with sidecars, confirm the trace bucket location: `gcloud observability buckets list --location=- --project=$PROJECT`
lists `_Trace` in `europe-west4`, or nothing yet (otherwise stop before cut-over and follow the residency procedure).

1. Sign in on the `dev` web origin, open a notebook with Ready sources and submit one grounded chat turn. Note the
   `X-Request-Id` and time.
2. **Cloud Trace** → Trace Explorer, filter `service.name = everlast-api`, `http.route` of the chat endpoint: the waterfall
   shows HTTP server → `invoke_agent …` → inference/`generate_content` (provider `gcp.vertex_ai`) → Cloud SQL spans;
   the GenAI spans carry `code.file.path`, `code.line.number`, `code.function.name`. `dev` runs the content mode
   `full` (`DEV-10`): the resource shows `everlast.telemetry.content_mode = full` and the GenAI spans carry
   `gen_ai.input.messages`/`gen_ai.output.messages`. With `telemetry_content_mode = "redacted"`, no prompt or answer
   text appears.
3. Click **View logs**: entries for that trace with `severity` and `sourceLocation` pointing at `.ts` files.
4. **Cloud Monitoring** → dashboard `everlast-dev-observability`: the GenAI latency P50/P95, token usage (M3/M4), HTTP
   route metrics (M1/M2 server), Google Cloud service metrics (M1/M2 client) and notebook actions (M5) show a point
   for that notebook. **Exemplar**: in Metrics Explorer (menu-driven, not PromQL) chart `traces.span.metrics.duration`
   as a heatmap; an exemplar dot opens the same trace. (Implementation flow-back T074: the dashboard charts PromQL
   quantile lines; Cloud Monitoring offers heatmaps for distributions only in the menu-driven editor.)
5. Check storage: `_Trace` in `europe-west4`; app logs in `everlast-dev-logs` (`europe-west4`, Log Analytics enabled);
   Cloud Monitoring global = approved exception in the region map.
6. Record trace ID, screenshots or links and the results in the validation record (`specs/020-active-learning-cutover/validation.md`
   Gate v4.5 section), and tick #5 in the release PR checklist.

If step 4 shows no exemplars: set `otel_metrics_backend = "managed_prometheus"`, re-apply (both dashboard variants are
already generated) and retry once; in Metrics Explorer the series is then `traces_span_metrics_duration_seconds`. If
still none: stop and propose the `DEV-xx` recalibration (research R2).
