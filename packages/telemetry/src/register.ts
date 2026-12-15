/**
 * `--import` preload for `api` and `worker` (FR-001, research R5/R6; [021-observability-telemetry] T018):
 *
 *   node --enable-source-maps --import ./packages/telemetry/src/register.ts apps/api/dist/main.js
 *
 * Runs before the application is imported, so the import hooks see `pg`, `express` and `node:http` load.
 * `startTelemetry` first forces GenAI content capture off, then registers the hooks and the providers; without
 * `OTEL_EXPORTER_OTLP_ENDPOINT` it registers nothing (FR-010). The applications own shutdown (`shutdownTelemetry`).
 */
import { startTelemetry } from "./sdk.ts";

const serviceVersion = process.env.SERVICE_VERSION;
startTelemetry({
  serviceName: process.env.OTEL_SERVICE_NAME ?? "everlast",
  ...(serviceVersion ? { serviceVersion } : {}),
});
