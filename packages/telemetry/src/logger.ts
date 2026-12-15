import { isSpanContextValid, trace, TraceFlags, type SpanContext } from "@opentelemetry/api";
import {
  capJson,
  capText,
  FULL_CONTENT_LIMIT,
  FULL_TELEMETRY_CONTENT,
  isCredentialKey,
  maskCredentialText,
  TELEMETRY_CONTENT_MODE,
} from "./content-mode.ts";
import { captureCodeLocation } from "./context.ts";
import { ATTR_EVERLAST_TELEMETRY_CONTENT_MODE } from "./generated/names.ts";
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
/** DEV-10 R7: any identifier key in mode `full` (reserved fields are written after the context and always win). */
const FULL_KEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
/** DEV-10 R7: below Cloud Logging's 256 KB entry limit (FR-039). */
const MAX_FULL_LINE = 240_000;
const FALLBACK_FIELD = 2_048;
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

/**
 * DEV-10 R7 (mode `full` only): every identifier key, objects and arrays as JSON, credentials masked, each value cut
 * at 16 KiB (FR-036, FR-038, FR-039).
 */
function fullFields(context: LogContext, limit: number): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (!FULL_KEY.test(key) || value === undefined) continue;
    if (isCredentialKey(key)) fields[key] = "[masked]";
    else if (typeof value === "string") fields[key] = capText(maskCredentialText(value), limit);
    else if (isPrimitive(value)) fields[key] = value;
    else {
      const json = capJson(value, Number.MAX_SAFE_INTEGER);
      if (json === undefined) continue;
      fields[key] = json.length <= limit ? (JSON.parse(json) as unknown) : capText(json, limit);
    }
  }
  return fields;
}

function fullEntry(
  severity: LogSeverity,
  message: string,
  context: LogContext,
  boundary: WriteLogOptions["boundary"],
  limit: number,
): Record<string, unknown> {
  return {
    ...fullFields(context, limit),
    severity,
    message: capText(maskCredentialText(message), limit),
    ...traceFields(),
    ...sourceLocation(boundary ?? writeLogEntry),
  };
}

/** Writes one structured log entry (FR-006). Never throws: a broken log line must not fail the request. */
export function writeLogEntry(
  severity: LogSeverity,
  message: string,
  context: LogContext = {},
  options: WriteLogOptions = {},
): void {
  try {
    let line: string;
    if (FULL_TELEMETRY_CONTENT) {
      // DEV-10 R7: full content mode (D29); remove with the deviation.
      line = JSON.stringify(
        fullEntry(severity, message, context, options.boundary, FULL_CONTENT_LIMIT),
      );
      if (line.length > MAX_FULL_LINE) {
        line = JSON.stringify(
          fullEntry(severity, message, context, options.boundary, FALLBACK_FIELD),
        );
      }
    } else {
      line = JSON.stringify({
        ...primitiveFields(context),
        severity,
        message: message.slice(0, MAX_MESSAGE),
        ...traceFields(),
        ...sourceLocation(options.boundary ?? writeLogEntry),
      });
    }
    const stream =
      severity === "ERROR" || severity === "CRITICAL" ? process.stderr : process.stdout;
    stream.write(`${line}\n`);
  } catch {
    // Logging is best effort (FR-031); there is nowhere safer to report a failure to log.
  }
}

/**
 * DEV-10 (FR-040): one start-up warning in the development content mode `full`; silent in mode `redacted`. Called
 * by `startTelemetry` (`api`, `worker`) and by `render` at start-up.
 */
export function announceContentMode(): void {
  if (!FULL_TELEMETRY_CONTENT) return;
  writeLogEntry(
    "WARNING",
    "telemetry content mode FULL (DEV-10): logs and traces carry complete error details and GenAI content; dev only, blocks every production release",
    { component: "telemetry", [ATTR_EVERLAST_TELEMETRY_CONTENT_MODE]: TELEMETRY_CONTENT_MODE },
    { boundary: announceContentMode },
  );
}
