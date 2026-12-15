import { Module, type OnApplicationShutdown } from "@nestjs/common";
import { shutdownTelemetry } from "@everlast-lm/telemetry/sdk";

/**
 * Flushes and stops telemetry when the application shuts down (FR-008, NFR-OBS-01; [021-observability-telemetry]
 * T033). Cloud Run sends SIGTERM before it stops an instance; `enableShutdownHooks` turns that into this hook, and
 * `shutdownTelemetry` is bounded (5 s) so shutdown never hangs on an unreachable collector.
 */
@Module({})
export class TelemetryModule implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await shutdownTelemetry();
  }
}
