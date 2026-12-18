import type { IncomingMessage } from "node:http";
import { createRequire } from "node:module";
import { context, metrics, propagation, trace } from "@opentelemetry/api";
import {
  ExportResultCode,
  getRPCMetadata,
  RPCType,
  W3CTraceContextPropagator,
  type ExportResult,
} from "@opentelemetry/core";
import { OTLPMetricExporter as GrpcMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { OTLPMetricExporter as HttpMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter as GrpcTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";
import { OTLPTraceExporter as HttpTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import type { Attributes, Span } from "@opentelemetry/api";
import { registerInstrumentations, type Instrumentation } from "@opentelemetry/instrumentation";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { defaultResource, resourceFromAttributes, type Resource } from "@opentelemetry/resources";
import {
  AggregationType,
  MeterProvider,
  PeriodicExportingMetricReader,
  type MetricReader,
  type PushMetricExporter,
  type ResourceMetrics,
  type ViewOptions,
} from "@opentelemetry/sdk-metrics";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  ParentBasedSampler,
  SimpleSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  register as registerImportHooks,
  supportsSyncHooks,
} from "import-in-the-middle/register-hooks.mjs";
import {
  FULL_CONTENT_LIMIT,
  FULL_TELEMETRY_CONTENT,
  maskCredentialText,
  TELEMETRY_CONTENT_MODE,
} from "./content-mode.ts";
import { AllowlistSpanExporter } from "./filter.ts";
/** Test harnesses keep production filtering on their in-memory copy while live-check receives the raw stream. */
export { AllowlistSpanExporter } from "./filter.ts";
import { classifyGoogleRequest, type GoogleRequest } from "./gcp-services.ts";
import {
  CodeLocationSpanProcessor,
  GenAiTokenSpanProcessor,
  GuardedSpanProcessor,
} from "./genai.ts";
import {
  ATTR_EVERLAST_GCP_OPERATION,
  ATTR_EVERLAST_TELEMETRY_CONTENT_MODE,
  ATTR_GCP_CLIENT_SERVICE,
} from "./generated/names.ts";
import { announceContentMode, setLogProject, writeLogEntry } from "./logger.ts";

/**
 * OpenTelemetry bootstrap for `api` and `worker` (FR-001, FR-002, FR-008–FR-011, FR-019, NFR-SEC-01, research R5/R6;
 * [021-observability-telemetry] T017). `register.ts` calls `startTelemetry` before the application is imported;
 * tests call it in-process with in-memory exporters.
 *
 * Without `OTEL_EXPORTER_OTLP_ENDPOINT` (and without exporter overrides) nothing is registered: the API stays a no-op
 * and the application runs unchanged (FR-010).
 */

export const METRIC_EXPORT_INTERVAL_MS = 60_000;
export const SHUTDOWN_TIMEOUT_MS = 5_000;
export const SPAN_QUEUE_SIZE = 2_048;
const EXPORT_WARNING_INTERVAL_MS = 60_000;
const DEFAULT_BSP_DELAY_MS = 1_000;

/** Untraced inbound paths: Cloud Run probes (FR-011). */
const UNTRACED_PATHS = new Set(["/healthz", "/readyz"]);
/** Never traced outbound hosts: the metadata server (token and project lookups; research R9). */
const UNTRACED_HOSTS = new Set(["metadata.google.internal", "169.254.169.254"]);
/** Modules the import hooks may wrap; an unrestricted hook breaks ESM re-exports (research R5). */
const HOOKED_MODULES = ["pg", "pg-pool", "express", "http", "https"];
/** Instrumentation metrics already covered by spanmetrics M1/M2 (research R12). */
const DROPPED_METER_SCOPES = [
  "@opentelemetry/instrumentation-http",
  "@opentelemetry/instrumentation-undici",
  "@opentelemetry/instrumentation-pg",
];

export interface StartTelemetryOptions {
  readonly serviceName: string;
  readonly serviceVersion?: string;
  /** Defaults to `process.env`; GenAI content-capture variables are forced off in this object. */
  readonly env?: NodeJS.ProcessEnv;
  /** Test override: export spans here (synchronously unless `batch`). */
  readonly spanExporter?: SpanExporter;
  /** Test override: export metrics here through the 60 s periodic reader. */
  readonly metricExporter?: PushMetricExporter;
  /** Test override: use this reader instead of the periodic one. */
  readonly metricReader?: MetricReader;
  /** Use the batch span processor with an override exporter (as production does). */
  readonly batch?: boolean;
  /** Test override: extra span processors, run (guarded, FR-031) before the exporting one. */
  readonly spanProcessors?: readonly SpanProcessor[];
}

export interface TelemetryHandle {
  readonly enabled: boolean;
}

interface Running {
  readonly tracerProvider: NodeTracerProvider;
  readonly meterProvider: MeterProvider;
  readonly unregisterInstrumentations: () => void;
}

let running: Running | undefined;
let lastExportWarningAt = Number.NEGATIVE_INFINITY;

/** Throttled export-failure warning: at most one line per 60 s, never with an address (FR-009). */
function warnExportFailure(error: unknown): void {
  const now = Date.now();
  if (now - lastExportWarningAt < EXPORT_WARNING_INTERVAL_MS) return;
  lastExportWarningAt = now;
  writeLogEntry(
    "WARNING",
    "telemetry export failed; the application continues and drops the batch",
    {
      component: "telemetry",
      "error.type": exportErrorType(error),
      // DEV-10 R16: the message only in the development content mode (D29); remove with the deviation.
      ...(FULL_TELEMETRY_CONTENT && error instanceof Error
        ? { error_message: maskCredentialText(error.message) }
        : {}),
    },
  );
}

/** A bounded error class (`ECONNREFUSED`, `TimeoutError`); never the message, which may hold the collector address. */
function exportErrorType(error: unknown): string {
  const code = (error as { code?: unknown } | undefined)?.code;
  if (typeof code === "string" && /^[A-Z_]+$/.test(code)) return code;
  return error instanceof Error ? error.name : "unknown";
}

class FailureReportingSpanExporter implements SpanExporter {
  readonly #inner: SpanExporter;
  constructor(inner: SpanExporter) {
    this.#inner = inner;
  }
  export(spans: ReadableSpan[], done: (result: ExportResult) => void): void {
    this.#inner.export(spans, (result) => {
      if (result.code === ExportResultCode.FAILED) warnExportFailure(result.error);
      done(result);
    });
  }
  shutdown(): Promise<void> {
    return this.#inner.shutdown();
  }
  forceFlush(): Promise<void> {
    return this.#inner.forceFlush?.() ?? Promise.resolve();
  }
}

class FailureReportingMetricExporter implements PushMetricExporter {
  readonly #inner: PushMetricExporter;
  readonly selectAggregationTemporality?: NonNullable<
    PushMetricExporter["selectAggregationTemporality"]
  >;
  readonly selectAggregation?: NonNullable<PushMetricExporter["selectAggregation"]>;
  constructor(inner: PushMetricExporter) {
    this.#inner = inner;
    if (inner.selectAggregationTemporality) {
      this.selectAggregationTemporality = inner.selectAggregationTemporality.bind(inner);
    }
    if (inner.selectAggregation) this.selectAggregation = inner.selectAggregation.bind(inner);
  }
  export(batch: ResourceMetrics, done: (result: ExportResult) => void): void {
    this.#inner.export(batch, (result) => {
      if (result.code === ExportResultCode.FAILED) warnExportFailure(result.error);
      done(result);
    });
  }
  forceFlush(): Promise<void> {
    return this.#inner.forceFlush();
  }
  shutdown(): Promise<void> {
    return this.#inner.shutdown();
  }
}

function stripTrailingSlashes(endpoint: string | undefined): string | undefined {
  if (endpoint === undefined) return undefined;
  let end = endpoint.length;
  while (end > 0 && endpoint[end - 1] === "/") end--;
  return endpoint.slice(0, end);
}

/** OTLP exporters for `OTEL_EXPORTER_OTLP_ENDPOINT`: gRPC when the protocol is `grpc`, HTTP otherwise (R13). */
export function createExporters(env: NodeJS.ProcessEnv = process.env): {
  spanExporter: SpanExporter;
  metricExporter: PushMetricExporter;
} {
  const endpoint = stripTrailingSlashes(env.OTEL_EXPORTER_OTLP_ENDPOINT);
  if (env.OTEL_EXPORTER_OTLP_PROTOCOL === "grpc") {
    const options = endpoint === undefined ? {} : { url: endpoint };
    return {
      spanExporter: new GrpcTraceExporter(options),
      metricExporter: new GrpcMetricExporter(options),
    };
  }
  return {
    spanExporter: new HttpTraceExporter(
      endpoint === undefined ? {} : { url: `${endpoint}/v1/traces` },
    ),
    metricExporter: new HttpMetricExporter(
      endpoint === undefined ? {} : { url: `${endpoint}/v1/metrics` },
    ),
  };
}

/**
 * Force GenAI message content capture off (NFR-SEC-01, research R6). ADK reads these variables from the environment;
 * `ADK_TELEMETRY_IGNORE_RUN_CONFIG` stops a run config from re-enabling capture.
 */
function configureContentCapture(env: NodeJS.ProcessEnv): void {
  if (FULL_TELEMETRY_CONTENT) {
    // DEV-10 R2: GenAI messages on spans in the development content mode (D29); remove with the deviation.
    env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT = "SPAN_ONLY";
    env.ADK_TELEMETRY_IGNORE_RUN_CONFIG = "true";
    return;
  }
  forceContentCaptureOff(env);
}

function forceContentCaptureOff(env: NodeJS.ProcessEnv): void {
  const requested = env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT;
  if (
    requested !== undefined &&
    requested !== "" &&
    requested.toUpperCase() !== "NO_CONTENT" &&
    requested.toLowerCase() !== "false"
  ) {
    writeLogEntry(
      "WARNING",
      "GenAI content capture is not allowed; forcing NO_CONTENT (NFR-SEC-01)",
      {
        component: "telemetry",
        requested: requested.slice(0, 32),
      },
    );
  }
  env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT = "NO_CONTENT";
  env.ADK_TELEMETRY_IGNORE_RUN_CONFIG = "true";
}

function requestPath(request: IncomingMessage): string {
  const url = request.url ?? "/";
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

/** Route dimension of a request that matched no route (FR-021): never the raw path. */
export const UNMATCHED_ROUTE = "unmatched";

/**
 * Names the route template of the current inbound request (FR-020) for servers without a router instrumentation (the
 * worker's plain `http` server). The HTTP instrumentation sets `http.route` and renames the span `{METHOD} {route}` when
 * the response finishes. A no-op outside an instrumented request.
 */
export function setHttpRoute(route: string): void {
  const metadata = getRPCMetadata(context.active());
  if (metadata?.type === RPCType.HTTP) metadata.route = route;
}

/** At response end: a request no router claimed gets `http.route=unmatched` (FR-021); its span name stays `{METHOD}`. */
function markUnmatchedRoute(span: Span): void {
  if (getRPCMetadata(context.active())?.route === undefined) {
    span.setAttribute("http.route", UNMATCHED_ROUTE);
  }
}

/** `gcp.client.service` and `everlast.gcp.operation` for a Google request; nothing for other hosts (FR-012, R9). */
function googleAttributes(request: GoogleRequest): Attributes {
  try {
    const classified = classifyGoogleRequest(request);
    return classified
      ? {
          [ATTR_GCP_CLIENT_SERVICE]: classified.service,
          [ATTR_EVERLAST_GCP_OPERATION]: classified.operation,
        }
      : {};
  } catch {
    return {};
  }
}

function originHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return "";
  }
}

/** Cloud SQL: every `pg` span is `cloudsql`; query spans are operation `query` (statement type stays in `db.*`). */
const markCloudSqlQuery = (span: Span) =>
  span.setAttributes({
    [ATTR_GCP_CLIENT_SERVICE]: "cloudsql",
    [ATTR_EVERLAST_GCP_OPERATION]: "query",
  });
const markCloudSqlConnect = (span: Span) => span.setAttribute(ATTR_GCP_CLIENT_SERVICE, "cloudsql");

function createInstrumentations(): Instrumentation[] {
  return [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (request) => UNTRACED_PATHS.has(requestPath(request)),
      applyCustomAttributesOnSpan: markUnmatchedRoute,
      ignoreOutgoingRequestHook: (options) =>
        UNTRACED_HOSTS.has(options.hostname ?? options.host ?? ""),
      startOutgoingSpanHook: (options) =>
        googleAttributes({
          host: options.hostname ?? options.host ?? "",
          path: options.path ?? "/",
          method: options.method ?? "GET",
        }),
    }),
    new UndiciInstrumentation({
      ignoreRequestHook: (request) =>
        UNTRACED_HOSTS.has(originHost(request.origin).replace(/:\d+$/, "")),
      startSpanHook: (request) =>
        googleAttributes({
          host: originHost(request.origin),
          path: request.path,
          method: request.method,
        }),
    }),
    // requireParentSpan: background pollers outside a request or job create no root spans (research R5).
    new PgInstrumentation({
      requireParentSpan: true,
      enhancedDatabaseReporting: false,
      requestHook: markCloudSqlQuery,
      connectionHook: markCloudSqlConnect,
    }),
    // Layer spans are noise; the instrumentation still sets `http.route` on the server span (research R5).
    new ExpressInstrumentation({
      ignoreLayersType: ["middleware", "request_handler", "router"] as never,
    }),
  ];
}

let importHooksRegistered = false;
function registerImportHooksOnce(): void {
  if (importHooksRegistered || !supportsSyncHooks()) return;
  importHooksRegistered = true;
  registerImportHooks({ include: HOOKED_MODULES });
}

function bspDelay(env: NodeJS.ProcessEnv): number {
  const parsed = Number(env.OTEL_BSP_SCHEDULE_DELAY);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_BSP_DELAY_MS;
}

function createResource(options: StartTelemetryOptions, env: NodeJS.ProcessEnv): Resource {
  const serviceVersion = options.serviceVersion ?? env.SERVICE_VERSION;
  return defaultResource().merge(
    resourceFromAttributes({
      "service.name": options.serviceName,
      ...(serviceVersion ? { "service.version": serviceVersion } : {}),
      ...(env.DEPLOYMENT_ENVIRONMENT
        ? { "deployment.environment.name": env.DEPLOYMENT_ENVIRONMENT }
        : {}),
      // DEV-10 (FR-040): mark every span of a full-content process; remove with the deviation.
      ...(FULL_TELEMETRY_CONTENT
        ? { [ATTR_EVERLAST_TELEMETRY_CONTENT_MODE]: TELEMETRY_CONTENT_MODE }
        : {}),
    }),
  );
}

/** Filter, then report failures, then export; batched unless a test override asks for synchronous export. */
function createSpanProcessor(
  options: StartTelemetryOptions,
  env: NodeJS.ProcessEnv,
  exporter: SpanExporter,
): SpanProcessor {
  const spanExporter = new FailureReportingSpanExporter(
    new AllowlistSpanExporter(exporter, { env }),
  );
  if (options.spanExporter !== undefined && options.batch !== true) {
    return new SimpleSpanProcessor(spanExporter);
  }
  return new BatchSpanProcessor(spanExporter, {
    maxQueueSize: SPAN_QUEUE_SIZE,
    scheduledDelayMillis: bspDelay(env),
    exportTimeoutMillis: SHUTDOWN_TIMEOUT_MS,
  });
}

function createMetricReaders(
  options: StartTelemetryOptions,
  exporter: PushMetricExporter | undefined,
): MetricReader[] {
  if (options.metricReader) return [options.metricReader];
  if (!exporter) return [];
  return [
    new PeriodicExportingMetricReader({
      exporter: new FailureReportingMetricExporter(exporter),
      exportIntervalMillis: METRIC_EXPORT_INTERVAL_MS,
      exportTimeoutMillis: SHUTDOWN_TIMEOUT_MS,
    }),
  ];
}

function hasOverride(options: StartTelemetryOptions): boolean {
  return (
    options.spanExporter !== undefined ||
    options.metricExporter !== undefined ||
    options.metricReader !== undefined
  );
}

export function startTelemetry(options: StartTelemetryOptions): TelemetryHandle {
  const env = options.env ?? process.env;
  configureContentCapture(env);
  if (running) return { enabled: true };
  announceContentMode();
  const overridden = hasOverride(options);
  if (env.OTEL_SDK_DISABLED === "true" || (!overridden && !env.OTEL_EXPORTER_OTLP_ENDPOINT)) {
    return { enabled: false };
  }

  registerImportHooksOnce();
  setLogProject(env.GCP_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT);
  const exporters = overridden ? undefined : createExporters(env);
  const resource = createResource(options, env);
  const spanExporter = options.spanExporter ?? exporters?.spanExporter;
  const views: ViewOptions[] = DROPPED_METER_SCOPES.map((meterName) => ({
    meterName,
    instrumentName: "*",
    aggregation: { type: AggregationType.DROP },
  }));
  const meterProvider = new MeterProvider({
    resource,
    readers: createMetricReaders(options, options.metricExporter ?? exporters?.metricExporter),
    views,
  });
  metrics.setGlobalMeterProvider(meterProvider);

  const tracerProvider = new NodeTracerProvider({
    resource,
    // DEV-10 (FR-039): bound full-content attribute values (D29); remove with the deviation.
    ...(FULL_TELEMETRY_CONTENT
      ? { spanLimits: { attributeValueLengthLimit: FULL_CONTENT_LIMIT } }
      : {}),
    // Always on (FR-011): an inbound `traceparent` continues the trace (FR-002) but its sampled flag is ignored, so
    // a client cannot switch tracing off for its own requests (security review 2026-12-15).
    sampler: new ParentBasedSampler({
      root: new AlwaysOnSampler(),
      remoteParentSampled: new AlwaysOnSampler(),
      remoteParentNotSampled: new AlwaysOnSampler(),
    }),
    spanProcessors: [
      new CodeLocationSpanProcessor(),
      new GenAiTokenSpanProcessor(meterProvider),
      ...(options.spanProcessors ?? []),
      ...(spanExporter ? [createSpanProcessor(options, env, spanExporter)] : []),
    ].map((processor) => new GuardedSpanProcessor(processor)),
  });
  tracerProvider.register({ propagator: new W3CTraceContextPropagator() });

  const unregisterInstrumentations = registerInstrumentations({
    instrumentations: createInstrumentations(),
    tracerProvider,
    meterProvider,
  });
  // Builtins loaded before the SDK (an in-process harness, a module imported ahead of the preload) bypass the import
  // hook; requiring them through the patched loader applies the global `Server.prototype.emit` patch anyway. The
  // instrumentation guards against patching twice (research R5).
  const require = createRequire(import.meta.url);
  require("node:http");
  require("node:https");
  running = { tracerProvider, meterProvider, unregisterInstrumentations };
  return { enabled: true };
}

function bounded(work: Promise<unknown>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
    timer.unref();
  });
  return Promise.race([
    work.then(
      () => undefined,
      () => undefined,
    ),
    timeout,
  ]).finally(() => clearTimeout(timer));
}

/** Export everything buffered; resolves after at most `timeoutMs` (FR-008, FR-019). Never throws. */
export async function forceFlushTelemetry(timeoutMs: number = SHUTDOWN_TIMEOUT_MS): Promise<void> {
  if (!running) return;
  const { tracerProvider, meterProvider } = running;
  await bounded(Promise.all([tracerProvider.forceFlush(), meterProvider.forceFlush()]), timeoutMs);
}

/** Flush, stop and unregister everything; bounded by `timeoutMs` (FR-008). A later `startTelemetry` starts afresh. */
export async function shutdownTelemetry(timeoutMs: number = SHUTDOWN_TIMEOUT_MS): Promise<void> {
  const current = running;
  if (!current) return;
  running = undefined;
  current.unregisterInstrumentations();
  await bounded(
    Promise.all([current.tracerProvider.shutdown(), current.meterProvider.shutdown()]),
    timeoutMs,
  );
  trace.disable();
  metrics.disable();
  propagation.disable();
  context.disable();
  setLogProject(undefined);
  lastExportWarningAt = Number.NEGATIVE_INFINITY;
}
