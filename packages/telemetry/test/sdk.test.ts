import type { AddressInfo } from "node:net";
import {
  context,
  propagation,
  ROOT_CONTEXT,
  trace,
  TraceFlags,
  type SpanContext,
} from "@opentelemetry/api";
import { OTLPMetricExporter as GrpcMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { OTLPMetricExporter as HttpMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter as GrpcTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";
import { OTLPTraceExporter as HttpTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { AggregationTemporality, InMemoryMetricExporter } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createExporters,
  forceFlushTelemetry,
  METRIC_EXPORT_INTERVAL_MS,
  SHUTDOWN_TIMEOUT_MS,
  shutdownTelemetry,
  startTelemetry,
} from "../src/sdk.ts";

/**
 * [021-observability-telemetry] T010 — SDK bootstrap behaviour (FR-002, FR-010, FR-011, FR-019, NFR-SEC-01).
 */

afterEach(async () => {
  if (vi.isFakeTimers()) {
    // sdk-metrics' periodic reader settles its last export only on timer ticks, so shut down on fake time.
    const done = shutdownTelemetry();
    await vi.advanceTimersByTimeAsync(SHUTDOWN_TIMEOUT_MS);
    await done;
  }
  vi.useRealTimers();
  await shutdownTelemetry();
  vi.restoreAllMocks();
});

const remote = (flags: TraceFlags): SpanContext => ({
  traceId: "0af7651916cd43dd8448eb211c80319c",
  spanId: "b7ad6b7169203331",
  traceFlags: flags,
  isRemote: true,
});

describe("startTelemetry", () => {
  it("(a) without an endpoint and without overrides is a no-op and registers no provider (FR-010)", () => {
    const handle = startTelemetry({ serviceName: "everlast-api", env: {} });
    expect(handle.enabled).toBe(false);
    const span = trace.getTracer("t").startSpan("x");
    expect(span.isRecording()).toBe(false);
    span.end();
  });

  it("(b) continues remote parents and samples always on, even when the parent says unsampled (FR-002, FR-011)", () => {
    const exporter = new InMemorySpanExporter();
    startTelemetry({ serviceName: "everlast-api", env: {}, spanExporter: exporter });
    const tracer = trace.getTracer("t");

    const sampledParent = trace.setSpanContext(ROOT_CONTEXT, remote(TraceFlags.SAMPLED));
    const continued = tracer.startSpan("continued", {}, sampledParent);
    expect(continued.spanContext().traceId).toBe("0af7651916cd43dd8448eb211c80319c");
    expect(continued.isRecording()).toBe(true);
    continued.end();

    const root = tracer.startSpan("root", {}, ROOT_CONTEXT);
    expect(root.isRecording()).toBe(true);
    expect(root.spanContext().traceFlags & TraceFlags.SAMPLED).toBe(TraceFlags.SAMPLED);
    root.end();

    // An untrusted client must not be able to switch tracing off for its requests (security review 2026-12-15).
    const unsampledParent = trace.setSpanContext(ROOT_CONTEXT, remote(TraceFlags.NONE));
    const forced = tracer.startSpan("forced", {}, unsampledParent);
    expect(forced.spanContext().traceId).toBe("0af7651916cd43dd8448eb211c80319c");
    expect(forced.isRecording()).toBe(true);
    expect(forced.spanContext().traceFlags & TraceFlags.SAMPLED).toBe(TraceFlags.SAMPLED);
    forced.end();
  });

  it("(b) propagates W3C trace context", () => {
    startTelemetry({
      serviceName: "everlast-api",
      env: {},
      spanExporter: new InMemorySpanExporter(),
    });
    const carrier: Record<string, string> = {};
    const span = trace.getTracer("t").startSpan("x");
    propagation.inject(trace.setSpan(context.active(), span), carrier);
    expect(carrier.traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    span.end();
  });

  it("(c) forces GenAI content capture off and warns once (NFR-SEC-01, R6)", () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const env: NodeJS.ProcessEnv = {
      OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "SPAN_ONLY",
    };
    startTelemetry({ serviceName: "everlast-api", env, spanExporter: new InMemorySpanExporter() });
    expect(env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT).toBe("NO_CONTENT");
    expect(env.ADK_TELEMETRY_IGNORE_RUN_CONFIG).toBe("true");
    const warnings = lines
      .map((l) => JSON.parse(l) as { severity: string })
      .filter((l) => l.severity === "WARNING");
    expect(warnings).toHaveLength(1);
  });

  it("(c) leaves NO_CONTENT silent", () => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const env: NodeJS.ProcessEnv = {};
    startTelemetry({ serviceName: "everlast-api", env, spanExporter: new InMemorySpanExporter() });
    expect(env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT).toBe("NO_CONTENT");
    expect(write).not.toHaveBeenCalled();
  });

  it("(d) inbound /healthz and /readyz create no span (FR-011)", async () => {
    const exporter = new InMemorySpanExporter();
    startTelemetry({ serviceName: "everlast-worker", env: {}, spanExporter: exporter });
    const { createServer } = await import("node:http");
    const server = createServer((_req, res) => res.end("ok"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await fetch(`${base}/healthz`);
      await fetch(`${base}/readyz`);
      await fetch(`${base}/tasks/drain`);
      await forceFlushTelemetry();
      const servers = exporter
        .getFinishedSpans()
        .filter((s) => s.instrumentationScope.name.includes("instrumentation-http"));
      expect(servers).toHaveLength(1);
    } finally {
      server.close();
    }
  });

  it("(e) OTEL_EXPORTER_OTLP_PROTOCOL=grpc selects the gRPC exporters; HTTP otherwise (R13)", () => {
    const grpc = createExporters({ OTEL_EXPORTER_OTLP_PROTOCOL: "grpc" });
    expect(grpc.spanExporter).toBeInstanceOf(GrpcTraceExporter);
    expect(grpc.metricExporter).toBeInstanceOf(GrpcMetricExporter);
    const json = createExporters({ OTEL_EXPORTER_OTLP_PROTOCOL: "http/json" });
    expect(json.spanExporter).toBeInstanceOf(HttpTraceExporter);
    expect(json.metricExporter).toBeInstanceOf(HttpMetricExporter);
    const fallback = createExporters({});
    expect(fallback.spanExporter).toBeInstanceOf(HttpTraceExporter);
  });

  it("appends both OTLP paths once after a collector prefix with trailing slashes (NFR-OBS-01)", async () => {
    const { createServer } = await import("node:http");
    const paths = new Set<string>();
    const server = createServer((request, response) => {
      paths.add(request.url ?? "");
      request.resume();
      response.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/collector///`;
      startTelemetry({ serviceName: "test", env: { OTEL_EXPORTER_OTLP_ENDPOINT: endpoint } });
      trace.getTracer("test").startSpan("example").end();
      const { metrics } = await import("@opentelemetry/api");
      metrics.getMeter("test").createCounter("everlast.test.counter").add(1);
      await forceFlushTelemetry();
      expect(paths).toEqual(new Set(["/collector/v1/traces", "/collector/v1/metrics"]));
    } finally {
      await shutdownTelemetry();
      server.close();
    }
  });

  it("(f) the periodic metric reader exports every 60 s (FR-019)", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    expect(METRIC_EXPORT_INTERVAL_MS).toBe(60_000);
    const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    startTelemetry({
      serviceName: "everlast-api",
      env: {},
      spanExporter: new InMemorySpanExporter(),
      metricExporter: metrics,
    });
    const { metrics: api } = await import("@opentelemetry/api");
    api.getMeter("t").createCounter("everlast.test.counter").add(1);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(metrics.getMetrics()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(metrics.getMetrics().length).toBeGreaterThan(0);
  });
});
