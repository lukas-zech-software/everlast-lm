/**
 * Minimal structured line writer for the SDK's own diagnostics ([021-observability-telemetry] T017). It writes one
 * Cloud Logging JSON line to stdout and carries no request data. Replaced by `writeLogEntry` in T031.
 */
export function writeSdkLine(
  severity: "INFO" | "WARNING",
  message: string,
  fields: Record<string, string> = {},
): void {
  process.stdout.write(
    `${JSON.stringify({ severity, message, time: new Date().toISOString(), component: "telemetry", ...fields })}\n`,
  );
}
