import { readFileSync } from "node:fs";
import { trace } from "@opentelemetry/api";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureRenderLogging, logRenderFailure, logRenderSuccess } from "../src/main.ts";

/**
 * [021-observability-telemetry] T027 — render job logs join the originating trace through `TRACEPARENT`; render
 * exports no telemetry itself (FR-006, FR-003, edge case "Rendering job", research R10).
 */

const TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";
const SPAN_ID = "00f067aa0ba902b7";
const request = { operationId: "op-1", command: "office-to-pdf" } as const;

let capture: CapturedLogLines;
beforeEach(() => {
  capture = captureLogLines();
});
afterEach(() => {
  capture.restore();
  configureRenderLogging({});
  vi.unstubAllEnvs();
});

function logBoth(): Array<Record<string, unknown>> {
  logRenderSuccess(request, { bytes: 42 });
  logRenderFailure(request, Object.assign(new Error("Command failed"), { code: 1 }));
  return capture.entries();
}

describe("render job logging", () => {
  it("adds the TRACEPARENT trace and span fields to every line", () => {
    configureRenderLogging({
      TRACEPARENT: `00-${TRACE_ID}-${SPAN_ID}-01`,
      GCP_PROJECT_ID: "everlast-test",
    });
    const entries = logBoth();
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        "logging.googleapis.com/trace": `projects/everlast-test/traces/${TRACE_ID}`,
        "logging.googleapis.com/spanId": SPAN_ID,
        "logging.googleapis.com/trace_sampled": true,
      });
    }
    expect(entries[0]).toMatchObject({ severity: "INFO", operation_id: "op-1", bytes: 42 });
    expect(entries[1]).toMatchObject({
      severity: "ERROR",
      scope: "render.execution",
      exit_code: 1,
    });
  });

  it("adds no trace fields without TRACEPARENT or with an invalid one", () => {
    configureRenderLogging({ GCP_PROJECT_ID: "everlast-test" });
    configureRenderLogging({ TRACEPARENT: "garbage", GCP_PROJECT_ID: "everlast-test" });
    for (const entry of logBoth()) {
      expect(entry).not.toHaveProperty("logging.googleapis.com/trace");
      expect(entry).not.toHaveProperty("logging.googleapis.com/spanId");
    }
  });

  it("registers no telemetry exporter: no tracer provider, no --import hook in the image", () => {
    configureRenderLogging({ TRACEPARENT: `00-${TRACE_ID}-${SPAN_ID}-01` });
    expect(trace.getTracer("render").startSpan("probe").isRecording()).toBe(false);
    const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
    expect(dockerfile).not.toMatch(/--import|register\.ts/);
    const main = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
    expect(main).not.toMatch(/@everlast-lm\/telemetry\/(sdk|register)|@opentelemetry\/sdk/);
  });
});
