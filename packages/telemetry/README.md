# Telemetry (`@everlast-lm/telemetry`)

The OpenTelemetry instrumentation, content-free export filter, structured Cloud Logging helper, and Weaver-generated signal definitions for Everlast LM (`NFR-OBS-01..05`, `D28`, `D29`).

It imports **no workspace packages**, keeping the observability layer strictly at the bottom of the dependency graph so every shared package and service can depend on it safely.

## Purpose and responsibilities

- **Vendor-neutral signal API (`.`):** Depends only on `@opentelemetry/api` at runtime and never boots the SDK. Exposes Weaver-generated signal names/enums/metric definitions (`src/generated/`), async telemetry context (`src/context.ts`), trace-correlated Cloud Logging JSON writer (`src/logger.ts`), job spans (`src/jobs.ts`), GenAI spans and token usage helpers (`src/genai.ts`, `src/usage.ts`), Google request classification (`src/gcp-services.ts`), and content-mode helpers (`src/content-mode.ts`).
- **SDK bootstrap (`./sdk`):** Configures Node OpenTelemetry tracing, metrics, OTLP gRPC/HTTP exporters, W3C trace context propagation, `http`/`express`/`pg`/`undici` auto-instrumentation, the privacy-redacting export filter (`src/filter.ts`), bounded shutdown, and explicit flush (`forceFlushTelemetry`).
- **Preload hook (`./register`):** Loaded via `node --import ./packages/telemetry/src/register.ts` by `apps/api` and `apps/worker` before application modules load so ESM import hooks instrument `pg`, `express`, and `node:http`. Forces GenAI content capture off before starting the SDK; registers nothing when `OTEL_EXPORTER_OTLP_ENDPOINT` is unset.
- **Privacy by default (`D29`):** Redacts user content and secrets before export via the allowlist generated from [`telemetry/registry/everlast.yaml`](../../telemetry/registry/everlast.yaml). Full-content telemetry is restricted to explicit development-only mode (`DEV-10`).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | `.` (`src/index.ts`, API-only), `./sdk` (`src/sdk.ts`, composition roots and tests), `./register` (`src/register.ts`, `--import` preload). |
| Allowed dependencies | OpenTelemetry API/SDK/instrumentation packages and `import-in-the-middle`. **Zero workspace dependencies.** |
| Forbidden dependencies | Must never import any `@everlast-lm/*` package or `apps/*`. |
| Generated files | `src/generated/*` is derived from the Weaver registry — regenerate with `pnpm telemetry:generate` rather than editing by hand. |

## Structure

| Path | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Vendor-neutral public API (safe for shared packages) |
| [`src/sdk.ts`](src/sdk.ts) | OpenTelemetry SDK setup, exporters, instrumentations, flush and shutdown |
| [`src/register.ts`](src/register.ts) | Node `--import` preload entrypoint for `api` and `worker` |
| [`src/filter.ts`](src/filter.ts) | Content-free attribute filter using the generated Weaver allowlist |
| [`src/content-mode.ts`](src/content-mode.ts) | Standard vs. development full-content mode (`DEV-10` / `D29`) and credential masking |
| [`src/context.ts`](src/context.ts), [`src/jobs.ts`](src/jobs.ts), [`src/scope.ts`](src/scope.ts) | Telemetry context propagation, traceparent helpers and job spans |
| [`src/genai.ts`](src/genai.ts), [`src/usage.ts`](src/usage.ts), [`src/gcp-services.ts`](src/gcp-services.ts) | GenAI spans, Gemini token usage extraction and Google Cloud service classification |
| [`src/logger.ts`](src/logger.ts) | Single-line JSON Cloud Logging writer with trace correlation |
| [`src/generated/`](src/generated/) | Weaver-generated `allowlist.ts`, `enums.ts`, `helpers.ts` and `names.ts` |

## Build, check and test

From the repository root:

```sh
pnpm --filter @everlast-lm/telemetry typecheck
pnpm --filter @everlast-lm/telemetry test
pnpm telemetry:check
pnpm telemetry:diff
```

## Related documents

- [Observability architecture (`D28`)](../../docs/solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14)
- [Development content mode (`D29`)](../../docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15)
- [Telemetry catalog](../../docs/TELEMETRY_CATALOG.md)
- [Weaver registry](../../telemetry/registry/everlast.yaml)
- [ADR-001](../../docs/adr/ADR-001-observability-architecture-nestjs-cloud-run.md)
