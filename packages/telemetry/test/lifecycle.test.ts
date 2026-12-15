import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import { trace } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  type ReadableSpan,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  forceFlushTelemetry,
  SHUTDOWN_TIMEOUT_MS,
  shutdownTelemetry,
  SPAN_QUEUE_SIZE,
  startTelemetry,
} from "../src/sdk.ts";

/**
 * [021-observability-telemetry] T012 — flush, shutdown and export failures (FR-008, FR-009, FR-019).
 */

afterEach(async () => {
  await shutdownTelemetry(200);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

class HangingExporter implements SpanExporter {
  exported: ReadableSpan[] = [];
  private release: (() => void) | undefined;
  hang = true;
  export(spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    const finish = () => {
      this.exported.push(...spans);
      done({ code: ExportResultCode.SUCCESS });
    };
    if (this.hang) this.release = finish;
    else finish();
  }
  unblock(): void {
    this.hang = false;
    this.release?.();
    this.release = undefined;
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
  forceFlush(): Promise<void> {
    return this.hang ? new Promise(() => undefined) : Promise.resolve();
  }
}

class FailingExporter implements SpanExporter {
  calls = 0;
  export(_spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    this.calls += 1;
    done({
      code: ExportResultCode.FAILED,
      error: new Error("connect ECONNREFUSED 127.0.0.1:4318"),
    });
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

describe("telemetry lifecycle", () => {
  it("flush and shutdown are bounded at 5 s by default, even with a hanging exporter (FR-008)", async () => {
    expect(SHUTDOWN_TIMEOUT_MS).toBe(5_000);
    startTelemetry({ serviceName: "life", env: {}, spanExporter: new HangingExporter() });
    trace.getTracer("t").startSpan("x").end();
    const started = Date.now();
    await forceFlushTelemetry(300);
    await shutdownTelemetry(300);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it("buffered spans are exported on flush (FR-019)", async () => {
    const exporter = new InMemorySpanExporter();
    startTelemetry({
      serviceName: "life",
      env: { OTEL_BSP_SCHEDULE_DELAY: "600000" },
      spanExporter: exporter,
      batch: true,
    });
    trace.getTracer("t").startSpan("buffered").end();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    await forceFlushTelemetry();
    expect(exporter.getFinishedSpans().map((s) => s.name)).toEqual(["buffered"]);
  });

  it("logs at most one export-failure WARNING per 60 s (FR-009)", async () => {
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const exporter = new FailingExporter();
    startTelemetry({ serviceName: "life", env: {}, spanExporter: exporter });
    const warnings = () =>
      lines
        .map((l) => JSON.parse(l) as { severity: string; message: string })
        .filter((l) => l.severity === "WARNING" && l.message.startsWith("telemetry export failed"));
    for (let i = 0; i < 5; i += 1) {
      trace.getTracer("t").startSpan(`s${i}`).end();
      await forceFlushTelemetry();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(exporter.calls).toBeGreaterThanOrEqual(5);
    expect(warnings()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    trace.getTracer("t").startSpan("late").end();
    await forceFlushTelemetry();
    expect(warnings()).toHaveLength(2);
    expect(JSON.stringify(warnings())).not.toContain("127.0.0.1");
  });

  it("bounds the span queue at 2,048 and drops beyond (FR-009)", async () => {
    expect(SPAN_QUEUE_SIZE).toBe(2_048);
    const exporter = new HangingExporter();
    startTelemetry({
      serviceName: "life",
      env: { OTEL_BSP_SCHEDULE_DELAY: "600000" },
      spanExporter: exporter,
      batch: true,
    });
    const tracer = trace.getTracer("t");
    for (let i = 0; i < 3_000; i += 1) tracer.startSpan(`s${i}`).end();
    exporter.unblock();
    await forceFlushTelemetry();
    expect(exporter.exported.length).toBeGreaterThanOrEqual(SPAN_QUEUE_SIZE);
    expect(exporter.exported.length).toBeLessThan(3_000);
  });
});
