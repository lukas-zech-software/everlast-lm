import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import {
  AggregationTemporality,
  DataPointType,
  MetricReader,
  type ResourceMetrics,
} from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  type ReadableSpan,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import {
  AllowlistSpanExporter,
  createExporters,
  shutdownTelemetry,
  startTelemetry,
} from "@everlast-lm/telemetry/sdk";

/**
 * Telemetry test harness ([021-observability-telemetry] T003, T019; NFR-OBS-01..05, CC-02). Test-only: production
 * code never imports `@everlast-lm/testkit` (`no-production-testkit`).
 *
 * `startOtlpJsonReceiver()` is the child-process half: an OTLP/HTTP JSON endpoint on an ephemeral `127.0.0.1` port.
 * Point a spawned service at it with `OTEL_EXPORTER_OTLP_ENDPOINT=<endpoint>` and
 * `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`; it decodes `/v1/traces` and `/v1/metrics` into plain objects.
 *
 * `createInMemoryTelemetry()` is the in-process half (the harness mode T007 chose for span-tree tests): it starts the
 * real SDK pipeline, export filter included, with in-memory exporters. Start it before the code under test imports
 * `pg` or `node:http`. `captureLogLines()` captures the structured stdout lines.
 */

export type TelemetryValue = string | number | boolean | null | TelemetryValue[];
export type TelemetryAttributes = Record<string, TelemetryValue>;

export interface ReceivedSpanEvent {
  name: string;
  attributes: TelemetryAttributes;
}

export interface ReceivedSpan {
  traceId: string;
  spanId: string;
  /** Absent for a root span. */
  parentSpanId?: string;
  name: string;
  /** OTLP span kind: 1 internal, 2 server, 3 client, 4 producer, 5 consumer. */
  kind: number;
  attributes: TelemetryAttributes;
  events: ReceivedSpanEvent[];
  /** OTLP status code: 0 unset, 1 ok, 2 error. */
  status: { code: number; message?: string };
  resource: TelemetryAttributes;
  scope: string;
}

export interface ReceivedMetricPoint {
  name: string;
  unit: string;
  kind: "sum" | "gauge" | "histogram" | "exponentialHistogram" | "summary";
  attributes: TelemetryAttributes;
  /** Sum and gauge points. */
  value?: number;
  /** Histogram points. */
  count?: number;
  sum?: number;
  resource: TelemetryAttributes;
  scope: string;
}

export interface OtlpJsonReceiver {
  /** Base URL for `OTEL_EXPORTER_OTLP_ENDPOINT` (the exporters append `/v1/traces`, `/v1/metrics`). */
  readonly endpoint: string;
  spans: () => ReceivedSpan[];
  metricPoints: () => ReceivedMetricPoint[];
  /** Resolves with all spans once `predicate` holds; rejects after `timeoutMs`. */
  waitForSpans: (
    predicate: (spans: ReceivedSpan[]) => boolean,
    timeoutMs?: number,
  ) => Promise<ReceivedSpan[]>;
  reset: () => void;
  close: () => Promise<void>;
}

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const asString = (value: unknown): string => (typeof value === "string" ? value : "");

function anyValue(value: unknown): TelemetryValue {
  if (!isRecord(value)) return null;
  if ("stringValue" in value) return asString(value.stringValue);
  if ("boolValue" in value) return value.boolValue === true;
  if ("intValue" in value) return Number(value.intValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("arrayValue" in value) {
    const array = isRecord(value.arrayValue) ? value.arrayValue.values : undefined;
    return asArray(array).map(anyValue);
  }
  return null;
}

function attributesOf(list: unknown): TelemetryAttributes {
  const out: TelemetryAttributes = {};
  for (const item of asArray(list)) {
    if (isRecord(item) && typeof item.key === "string") out[item.key] = anyValue(item.value);
  }
  return out;
}

/** OTLP JSON carries IDs as hex strings; tolerate base64 from other encoders. */
function hexId(value: unknown): string {
  const text = asString(value);
  if (text === "" || /^[0-9a-f]+$/i.test(text)) return text.toLowerCase();
  return Buffer.from(text, "base64").toString("hex");
}

const records = (value: unknown): Json[] => asArray(value).filter(isRecord);
const resourceOf = (entry: Json): TelemetryAttributes =>
  attributesOf(isRecord(entry.resource) ? entry.resource.attributes : undefined);
const scopeOf = (entry: Json): string => (isRecord(entry.scope) ? asString(entry.scope.name) : "");

function decodeSpan(span: Json, resource: TelemetryAttributes, scope: string): ReceivedSpan {
  const parent = hexId(span.parentSpanId);
  const status = isRecord(span.status) ? span.status : {};
  return {
    traceId: hexId(span.traceId),
    spanId: hexId(span.spanId),
    ...(parent ? { parentSpanId: parent } : {}),
    name: asString(span.name),
    kind: Number(span.kind ?? 0),
    attributes: attributesOf(span.attributes),
    events: records(span.events).map((event) => ({
      name: asString(event.name),
      attributes: attributesOf(event.attributes),
    })),
    status: {
      code: Number(status.code ?? 0),
      ...(typeof status.message === "string" ? { message: status.message } : {}),
    },
    resource,
    scope,
  };
}

function decodeSpans(body: Json): ReceivedSpan[] {
  return records(body.resourceSpans).flatMap((resourceSpans) => {
    const resource = resourceOf(resourceSpans);
    return records(resourceSpans.scopeSpans).flatMap((scopeSpans) =>
      records(scopeSpans.spans).map((span) => decodeSpan(span, resource, scopeOf(scopeSpans))),
    );
  });
}

const METRIC_KINDS = ["sum", "gauge", "histogram", "exponentialHistogram", "summary"] as const;

function decodeMetricPoints(
  metric: Json,
  resource: TelemetryAttributes,
  scope: string,
): ReceivedMetricPoint[] {
  const kind = METRIC_KINDS.find((k) => isRecord(metric[k]));
  if (!kind) return [];
  return records((metric[kind] as Json).dataPoints).map((point) => {
    const value = point.asInt ?? point.asDouble;
    return {
      name: asString(metric.name),
      unit: asString(metric.unit),
      kind,
      attributes: attributesOf(point.attributes),
      ...(value === undefined ? {} : { value: Number(value) }),
      ...(point.count === undefined ? {} : { count: Number(point.count) }),
      ...(point.sum === undefined ? {} : { sum: Number(point.sum) }),
      resource,
      scope,
    };
  });
}

function decodeMetrics(body: Json): ReceivedMetricPoint[] {
  return records(body.resourceMetrics).flatMap((resourceMetrics) => {
    const resource = resourceOf(resourceMetrics);
    return records(resourceMetrics.scopeMetrics).flatMap((scopeMetrics) =>
      records(scopeMetrics.metrics).flatMap((metric) =>
        decodeMetricPoints(metric, resource, scopeOf(scopeMetrics)),
      ),
    );
  });
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks);
  return req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw;
}

export async function startOtlpJsonReceiver(): Promise<OtlpJsonReceiver> {
  let spans: ReceivedSpan[] = [];
  let points: ReceivedMetricPoint[] = [];
  const server: Server = createServer((req, res) => {
    readBody(req)
      .then((raw) => {
        const contentType = req.headers["content-type"] ?? "";
        if (!contentType.includes("json")) {
          res.writeHead(415).end();
          return;
        }
        const body: unknown = JSON.parse(raw.toString("utf8"));
        if (!isRecord(body)) {
          res.writeHead(400).end();
          return;
        }
        if (req.url === "/v1/traces") spans = [...spans, ...decodeSpans(body)];
        else if (req.url === "/v1/metrics") points = [...points, ...decodeMetrics(body)];
        else {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { "content-type": "application/json" }).end("{}");
      })
      .catch(() => res.writeHead(400).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${port}`,
    spans: () => [...spans],
    metricPoints: () => [...points],
    async waitForSpans(predicate, timeoutMs = 10_000) {
      const deadline = Date.now() + timeoutMs;
      while (!predicate(spans)) {
        if (Date.now() > deadline) {
          throw new Error(
            `waitForSpans timed out after ${timeoutMs} ms with ${spans.length} spans: ${spans
              .map((s) => s.name)
              .join(", ")}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return [...spans];
    },
    reset() {
      spans = [];
      points = [];
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// In-process harness (T019).

const LIVE_CHECK_ENDPOINT = "http://127.0.0.1:4317";

/** Exports to every inner exporter; fails when any of them fails. */
class TeeSpanExporter implements SpanExporter {
  readonly #exporters: SpanExporter[];
  constructor(exporters: SpanExporter[]) {
    this.#exporters = exporters;
  }
  export(spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    let pending = this.#exporters.length;
    let failure: ExportResult | undefined;
    for (const exporter of this.#exporters) {
      exporter.export(spans, (result) => {
        if (result.code !== ExportResultCode.SUCCESS) failure = result;
        pending -= 1;
        if (pending === 0) done(failure ?? { code: ExportResultCode.SUCCESS });
      });
    }
  }
  async shutdown(): Promise<void> {
    await Promise.all(this.#exporters.map((exporter) => exporter.shutdown()));
  }
  async forceFlush(): Promise<void> {
    await Promise.all(
      this.#exporters.map((exporter) => exporter.forceFlush?.() ?? Promise.resolve()),
    );
  }
}

/**
 * Collects on demand with delta temporality, so every collection holds only what changed since the last one.
 * `beforeShutdown` runs while the reader can still collect: an app's own shutdown hook may stop the SDK before the
 * test calls `stop()`, and live-check must still receive the last metrics.
 */
class PullMetricReader extends MetricReader {
  readonly #beforeShutdown: (() => Promise<void>) | undefined;
  constructor(beforeShutdown?: () => Promise<void>) {
    super({ aggregationTemporalitySelector: () => AggregationTemporality.DELTA });
    this.#beforeShutdown = beforeShutdown;
  }
  protected override onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected override async onShutdown(): Promise<void> {
    await this.#beforeShutdown?.();
  }
}

const DATA_POINT_KINDS: Record<DataPointType, ReceivedMetricPoint["kind"]> = {
  [DataPointType.HISTOGRAM]: "histogram",
  [DataPointType.EXPONENTIAL_HISTOGRAM]: "exponentialHistogram",
  [DataPointType.GAUGE]: "gauge",
  [DataPointType.SUM]: "sum",
};

function flattenMetrics(batch: ResourceMetrics): ReceivedMetricPoint[] {
  const resource = batch.resource.attributes as TelemetryAttributes;
  return batch.scopeMetrics.flatMap((scope) =>
    scope.metrics.flatMap((metric) =>
      metric.dataPoints.map((point): ReceivedMetricPoint => {
        const base = {
          name: metric.descriptor.name,
          unit: metric.descriptor.unit,
          kind: DATA_POINT_KINDS[metric.dataPointType],
          attributes: point.attributes as TelemetryAttributes,
          resource,
          scope: scope.scope.name,
        };
        const value = point.value as number | { count: number; sum?: number };
        return typeof value === "number"
          ? { ...base, value }
          : { ...base, count: value.count, ...(value.sum === undefined ? {} : { sum: value.sum }) };
      }),
    ),
  );
}

export interface InMemoryTelemetryOptions {
  readonly serviceName?: string;
  /** Environment handed to `startTelemetry` (default: empty, so no OTLP endpoint is read). */
  readonly env?: NodeJS.ProcessEnv;
}

export interface InMemoryTelemetry {
  /** Finished spans as exported, i.e. after the attribute allowlist. */
  spans: () => ReadableSpan[];
  /** Collects the metrics recorded since the previous collection and returns every point collected so far. */
  metricPoints: () => Promise<ReceivedMetricPoint[]>;
  /** Forgets spans and metric points recorded so far. */
  reset: () => Promise<void>;
  /** Shuts the SDK down (bounded); a later `createInMemoryTelemetry()` starts afresh. */
  stop: () => Promise<void>;
}

/**
 * Start the SDK in-process with in-memory exporters (NFR-OBS-01..04, CC-02). With `TELEMETRY_LIVE_CHECK=1` (the
 * live-check CI job, T063) spans and metrics are also exported over OTLP gRPC to `127.0.0.1:4317`.
 */
export async function createInMemoryTelemetry(
  options: InMemoryTelemetryOptions = {},
): Promise<InMemoryTelemetry> {
  await shutdownTelemetry();
  const memory = new InMemorySpanExporter();
  const live =
    process.env.TELEMETRY_LIVE_CHECK === "1"
      ? createExporters({
          OTEL_EXPORTER_OTLP_PROTOCOL: "grpc",
          OTEL_EXPORTER_OTLP_ENDPOINT: LIVE_CHECK_ENDPOINT,
        })
      : undefined;
  const reader: PullMetricReader = new PullMetricReader(
    live
      ? async () => {
          await collect();
        }
      : undefined,
  );
  // Live-check with `TELEMETRY_ATTRIBUTE_FILTER=off` (T063): Weaver receives the raw spans, so it reports any
  // undeclared attribute the code sets, while the in-memory copy stays filtered exactly as production exports it.
  const raw = live !== undefined && process.env.TELEMETRY_ATTRIBUTE_FILTER === "off";
  const env = options.env ?? {};
  startTelemetry({
    serviceName: options.serviceName ?? "everlast-test",
    env: raw ? { ...env, TELEMETRY_ATTRIBUTE_FILTER: "off" } : env,
    spanExporter: live
      ? new TeeSpanExporter([
          raw ? new AllowlistSpanExporter(memory, { env }) : memory,
          live.spanExporter,
        ])
      : memory,
    metricReader: reader,
  });
  let points: ReceivedMetricPoint[] = [];
  const collect = async (): Promise<ReceivedMetricPoint[]> => {
    const { resourceMetrics } = await reader.collect();
    if (live && resourceMetrics.scopeMetrics.length > 0) {
      await new Promise<void>((resolve) =>
        live.metricExporter.export(resourceMetrics, () => resolve()),
      );
    }
    return flattenMetrics(resourceMetrics);
  };
  return {
    spans: () => memory.getFinishedSpans(),
    metricPoints: async () => {
      points = [...points, ...(await collect())];
      return [...points];
    },
    reset: async () => {
      memory.reset();
      await collect();
      points = [];
    },
    stop: async () => {
      // Shutting the SDK down runs the reader's final live export (see `PullMetricReader`).
      await shutdownTelemetry();
      if (live) await live.metricExporter.shutdown();
    },
  };
}

const SPAN_KIND_NAMES = ["INTERNAL", "SERVER", "CLIENT", "PRODUCER", "CONSUMER"] as const;
export type SpanKindName = (typeof SPAN_KIND_NAMES)[number];

/** The kind of an in-memory span by name (`SpanKind` values 0–4), so tests need no enum comparison. */
export function kindOf(span: Pick<ReadableSpan, "kind">): SpanKindName {
  return SPAN_KIND_NAMES[span.kind];
}

export interface CapturedLogLine {
  readonly stream: "stdout" | "stderr";
  readonly line: string;
}

export interface CapturedLogLines {
  /** Complete lines written to stdout and stderr since capture started, in write order. */
  lines: () => string[];
  /** The same lines with the stream each was written to. */
  records: () => CapturedLogLine[];
  /** The lines that parse as JSON objects (structured log entries). */
  entries: () => Array<Record<string, unknown>>;
  /** Restore `process.stdout.write` and `process.stderr.write`. */
  restore: () => void;
}

/**
 * Capture (and swallow) stdout and stderr lines, e.g. the structured log entries of `writeLogEntry`, which writes
 * ERROR and CRITICAL to stderr and everything else to stdout (NFR-OBS-01, FR-006).
 */
export function captureLogLines(): CapturedLogLines {
  const captured: CapturedLogLine[] = [];
  const restorers = (["stdout", "stderr"] as const).map((stream) => {
    const target = process[stream];
    const original = target.write.bind(target);
    let buffer = "";
    const write = (chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
      buffer +=
        typeof chunk === "string" ? chunk : Buffer.from(chunk as Uint8Array).toString("utf8");
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      captured.push(...parts.map((line) => ({ stream, line })));
      const done = typeof encoding === "function" ? encoding : callback;
      if (typeof done === "function") (done as () => void)();
      return true;
    };
    target.write = write;
    return () => {
      target.write = original;
    };
  });
  const lines = () => captured.map((record) => record.line);
  return {
    lines,
    records: () => [...captured],
    entries: () =>
      lines().flatMap((line) => {
        try {
          const parsed: unknown = JSON.parse(line);
          return isRecord(parsed) ? [parsed] : [];
        } catch {
          return [];
        }
      }),
    restore: () => {
      for (const restore of restorers) restore();
    },
  };
}
