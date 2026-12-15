import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T023 — NestJS logging through the structured logger and bounded telemetry shutdown
 * (FR-006, FR-007, FR-008, NFR-OBS-01).
 */

const sdk = vi.hoisted(() => ({ events: [] as string[] }));
vi.mock("@everlast-lm/telemetry/sdk", () => ({
  shutdownTelemetry: vi.fn(async () => {
    sdk.events.push("shutdown:start");
    await new Promise((resolve) => setTimeout(resolve, 20));
    sdk.events.push("shutdown:done");
  }),
}));

const { TelemetryNestLogger } = await import("../../src/telemetry/nest-logger.ts");
const { TelemetryModule } = await import("../../src/telemetry/telemetry.module.ts");

let capture: CapturedLogLines;
beforeEach(() => {
  capture = captureLogLines();
  sdk.events.length = 0;
});
afterEach(() => capture.restore());

describe("TelemetryNestLogger", () => {
  it("maps every Nest level to a Cloud Logging severity and the context to scope", () => {
    const logger = new TelemetryNestLogger();
    logger.verbose("v", "Scope");
    logger.debug("d", "Scope");
    logger.log("l", "Scope");
    logger.warn("w", "Scope");
    logger.error("e", undefined, "Scope");
    logger.fatal("f", "Scope");
    const records = capture.records().map((r) => ({
      stream: r.stream,
      ...(JSON.parse(r.line) as { severity: string; message: string; scope: string }),
    }));
    expect(records.map((r) => [r.message, r.severity, r.scope, r.stream])).toEqual([
      ["v", "DEBUG", "Scope", "stdout"],
      ["d", "DEBUG", "Scope", "stdout"],
      ["l", "INFO", "Scope", "stdout"],
      ["w", "WARNING", "Scope", "stdout"],
      ["e", "ERROR", "Scope", "stderr"],
      ["f", "CRITICAL", "Scope", "stderr"],
    ]);
  });

  it("logs error stacks as frame lines only, never the error message", () => {
    const err = new Error("SECRET-PROMPT quoted by an upstream error");
    new TelemetryNestLogger().error(err.message, err.stack, "ExceptionsHandler");
    const [entry] = capture.entries();
    expect(entry).toMatchObject({ severity: "ERROR", scope: "ExceptionsHandler" });
    expect(String(entry!.stack)).toMatch(/^\s+at /);
    expect(JSON.stringify(entry)).not.toContain("SECRET-PROMPT");
  });

  it("points the source location at the caller, not at the adapter", () => {
    function serviceMethod() {
      new TelemetryNestLogger().warn("located", "ChatService");
    }
    serviceMethod();
    expect(capture.entries()[0]!["logging.googleapis.com/sourceLocation"]).toMatchObject({
      file: "apps/api/test/telemetry/nest-logger.test.ts",
      function: "serviceMethod",
    });
  });
});

describe("TelemetryModule", () => {
  it("awaits shutdownTelemetry() on application shutdown (FR-008)", async () => {
    await new TelemetryModule().onApplicationShutdown();
    expect(sdk.events).toEqual(["shutdown:start", "shutdown:done"]);
  });
});
