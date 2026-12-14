import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

/**
 * Telemetry test harness ([021-observability-telemetry] T003, T019; NFR-OBS-01..05, CC-02). Test-only: production
 * code never imports `@everlast-lm/testkit` (`no-production-testkit`).
 *
 * `startOtlpJsonReceiver()` is the child-process half: an OTLP/HTTP JSON endpoint on an ephemeral `127.0.0.1` port.
 * Point a spawned service at it with `OTEL_EXPORTER_OTLP_ENDPOINT=<endpoint>` and
 * `OTEL_EXPORTER_OTLP_PROTOCOL=http/json`; it decodes `/v1/traces` and `/v1/metrics` into plain objects.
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
  spans(): ReceivedSpan[];
  metricPoints(): ReceivedMetricPoint[];
  /** Resolves with all spans once `predicate` holds; rejects after `timeoutMs`. */
  waitForSpans(
    predicate: (spans: ReceivedSpan[]) => boolean,
    timeoutMs?: number,
  ): Promise<ReceivedSpan[]>;
  reset(): void;
  close(): Promise<void>;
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

function decodeSpans(body: Json): ReceivedSpan[] {
  const spans: ReceivedSpan[] = [];
  for (const resourceSpans of asArray(body.resourceSpans)) {
    if (!isRecord(resourceSpans)) continue;
    const resource = attributesOf(
      isRecord(resourceSpans.resource) ? resourceSpans.resource.attributes : undefined,
    );
    for (const scopeSpans of asArray(resourceSpans.scopeSpans)) {
      if (!isRecord(scopeSpans)) continue;
      const scope = isRecord(scopeSpans.scope) ? asString(scopeSpans.scope.name) : "";
      for (const span of asArray(scopeSpans.spans)) {
        if (!isRecord(span)) continue;
        const parent = hexId(span.parentSpanId);
        const status = isRecord(span.status) ? span.status : {};
        spans.push({
          traceId: hexId(span.traceId),
          spanId: hexId(span.spanId),
          ...(parent ? { parentSpanId: parent } : {}),
          name: asString(span.name),
          kind: Number(span.kind ?? 0),
          attributes: attributesOf(span.attributes),
          events: asArray(span.events)
            .filter(isRecord)
            .map((event) => ({
              name: asString(event.name),
              attributes: attributesOf(event.attributes),
            })),
          status: {
            code: Number(status.code ?? 0),
            ...(typeof status.message === "string" ? { message: status.message } : {}),
          },
          resource,
          scope,
        });
      }
    }
  }
  return spans;
}

const METRIC_KINDS = ["sum", "gauge", "histogram", "exponentialHistogram", "summary"] as const;

function decodeMetrics(body: Json): ReceivedMetricPoint[] {
  const points: ReceivedMetricPoint[] = [];
  for (const resourceMetrics of asArray(body.resourceMetrics)) {
    if (!isRecord(resourceMetrics)) continue;
    const resource = attributesOf(
      isRecord(resourceMetrics.resource) ? resourceMetrics.resource.attributes : undefined,
    );
    for (const scopeMetrics of asArray(resourceMetrics.scopeMetrics)) {
      if (!isRecord(scopeMetrics)) continue;
      const scope = isRecord(scopeMetrics.scope) ? asString(scopeMetrics.scope.name) : "";
      for (const metric of asArray(scopeMetrics.metrics)) {
        if (!isRecord(metric)) continue;
        const kind = METRIC_KINDS.find((k) => isRecord(metric[k]));
        if (!kind) continue;
        const data = metric[kind] as Json;
        for (const point of asArray(data.dataPoints)) {
          if (!isRecord(point)) continue;
          const value = point.asInt ?? point.asDouble;
          points.push({
            name: asString(metric.name),
            unit: asString(metric.unit),
            kind,
            attributes: attributesOf(point.attributes),
            ...(value === undefined ? {} : { value: Number(value) }),
            ...(point.count === undefined ? {} : { count: Number(point.count) }),
            ...(point.sum === undefined ? {} : { sum: Number(point.sum) }),
            resource,
            scope,
          });
        }
      }
    }
  }
  return points;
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
