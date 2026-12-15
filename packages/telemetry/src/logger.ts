import { isSpanContextValid, trace, TraceFlags, type SpanContext } from "@opentelemetry/api";
import { captureCodeLocation } from "./context.ts";
import { contextFromTraceparent } from "./jobs.ts";

/**
 * Structured Cloud Logging writer (FR-006, NFR-OBS-01, NFR-SEC-01; [021-observability-telemetry] T031, contract
 * `log-entry.schema.json`). One JSON object per line: ERROR and CRITICAL go to stderr, everything else to stdout.
 * Inside a span the entry carries that span's trace fields, so Cloud Logging and Cloud Trace link both ways; render
 * jobs, which export no spans, use the `TRACEPARENT` they were started with instead. Context values are primitives
 * only (IDs, counts, enums); reserved fields can never be overridden by context.
 */

export type LogSeverity = "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";
export type LogContext = Readonly<Record<string, unknown>>;

export interface WriteLogOptions {
  /**
   * Stack frames up to and including this function are skipped when the source location is resolved, so a logging
   * helper (e.g. `logFailure`) reports its caller instead of itself.
   */
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- any function can be a stack boundary
  readonly boundary?: Function;
}

const MAX_MESSAGE = 500;
const KEY = /^[a-z][a-z0-9_.]*$/;
const PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const SOURCE_FILE = /^(?:apps|packages|scripts)\/[^ ]+\.(?:ts|mjs)$/;
const STACK_DEPTH = 40;
const TRACE = "logging.googleapis.com/trace";
const SPAN_ID = "logging.googleapis.com/spanId";
const SAMPLED = "logging.googleapis.com/trace_sampled";
const SOURCE_LOCATION = "logging.googleapis.com/sourceLocation";

let processSpanContext: SpanContext | undefined;
let configuredProject: string | undefined;

/**
 * The parent trace of a process that exports no spans (render jobs receive `TRACEPARENT`; FR-003, research R10).
 * An absent or invalid value clears it.
 */
export function setProcessTraceparent(traceparent: string | undefined): void {
  processSpanContext = trace.getSpanContext(contextFromTraceparent(traceparent));
}

/** The Google Cloud project of `logging.googleapis.com/trace`; defaults to `GCP_PROJECT_ID`. */
export function setLogProject(projectId: string | undefined): void {
  configuredProject = projectId;
}

function logProject(): string | undefined {
  const project =
    configuredProject ?? process.env.GCP_PROJECT_ID ?? process.env.GOOGLE_CLOUD_PROJECT;
  return project && PROJECT.test(project) ? project : undefined;
}

function traceFields(): Record<string, string | boolean> {
  const active = trace.getActiveSpan()?.spanContext();
  const spanContext = active && isSpanContextValid(active) ? active : processSpanContext;
  const project = logProject();
  if (!spanContext || !project) return {};
  return {
    [TRACE]: `projects/${project}/traces/${spanContext.traceId}`,
    [SPAN_ID]: spanContext.spanId,
    [SAMPLED]: (spanContext.traceFlags & TraceFlags.SAMPLED) !== 0,
  };
}

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- see WriteLogOptions.boundary
function sourceLocation(boundary: Function): Record<string, unknown> {
  const holder: { stack?: string } = {};
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_DEPTH;
  try {
    Error.captureStackTrace(holder, boundary);
  } finally {
    Error.stackTraceLimit = limit;
  }
  // `captureStackTrace` omits the `Error: message` header that `captureCodeLocation` skips.
  const location = captureCodeLocation(
    `Error\n${holder.stack?.split("\n").slice(1).join("\n") ?? ""}`,
  );
  if (!location || !SOURCE_FILE.test(location.filePath)) return {};
  return {
    [SOURCE_LOCATION]: {
      file: location.filePath,
      line: String(location.lineNumber),
      ...(location.functionName ? { function: location.functionName } : {}),
    },
  };
}

function isPrimitive(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function primitiveFields(context: LogContext): Record<string, string | number | boolean | null> {
  const fields: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(context)) {
    if (KEY.test(key) && isPrimitive(value)) fields[key] = value;
  }
  return fields;
}

/** Writes one structured log entry (FR-006). Never throws: a broken log line must not fail the request. */
export function writeLogEntry(
  severity: LogSeverity,
  message: string,
  context: LogContext = {},
  options: WriteLogOptions = {},
): void {
  try {
    const entry = {
      ...primitiveFields(context),
      severity,
      message: message.slice(0, MAX_MESSAGE),
      ...traceFields(),
      ...sourceLocation(options.boundary ?? writeLogEntry),
    };
    const stream =
      severity === "ERROR" || severity === "CRITICAL" ? process.stderr : process.stdout;
    stream.write(`${JSON.stringify(entry)}\n`);
  } catch {
    // Logging is best effort (FR-031); there is nowhere safer to report a failure to log.
  }
}
