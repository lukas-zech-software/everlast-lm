import type { Attributes } from "@opentelemetry/api";
import { DataPointType, MetricReader } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter, type ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { shutdownTelemetry, startTelemetry } from "../../src/sdk.ts";

/**
 * In-package SDK harness for `packages/telemetry` tests ([021-observability-telemetry] T040, T055). The package imports
 * no workspace package, so it cannot use `@everlast-lm/testkit/telemetry`; this is the same idea, minus the OTLP tee.
 */

class PullReader extends MetricReader {
  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

export interface MetricPoint {
  name: string;
  attributes: Attributes;
  value?: number;
  sum?: number | undefined;
  count?: number;
}

export interface MemorySdk {
  spans: () => ReadableSpan[];
  /** Cumulative totals so far. */
  metricPoints: () => Promise<MetricPoint[]>;
  /** A fresh SDK (shutdown stops the exporter), so cumulative metrics start from zero. */
  restart: () => Promise<void>;
  stop: () => Promise<void>;
}

export function memorySdk(serviceName: string): MemorySdk {
  let exporter = new InMemorySpanExporter();
  let reader = new PullReader();
  return {
    spans: () => exporter.getFinishedSpans(),
    metricPoints: async () => {
      const { resourceMetrics } = await reader.collect();
      const points: MetricPoint[] = [];
      for (const scope of resourceMetrics.scopeMetrics) {
        for (const metric of scope.metrics) {
          for (const point of metric.dataPoints) {
            const value = point.value as number | { sum?: number; count: number };
            const base = { name: metric.descriptor.name, attributes: point.attributes };
            points.push(
              metric.dataPointType === DataPointType.HISTOGRAM && typeof value === "object"
                ? { ...base, sum: value.sum, count: value.count }
                : { ...base, value: value as number },
            );
          }
        }
      }
      return points;
    },
    restart: async () => {
      await shutdownTelemetry();
      exporter = new InMemorySpanExporter();
      reader = new PullReader();
      startTelemetry({ serviceName, env: {}, spanExporter: exporter, metricReader: reader });
    },
    stop: () => shutdownTelemetry(),
  };
}
