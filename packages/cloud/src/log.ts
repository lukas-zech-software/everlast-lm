import { describeError, FULL_TELEMETRY_CONTENT, writeLogEntry } from "@everlast-lm/telemetry";

/**
 * Structured failure log (grill F5, NFR-SEC-01). One JSON line that Cloud Logging parses by `severity`, written
 * through `writeLogEntry` (FR-006; [021-observability-telemetry] T032): ERROR to stderr, WARNING to stdout, with the
 * caller's source location and, inside a span, the trace fields. Context carries IDs, counts and enums only — never
 * prompt, source, chunk or document content.
 */
export type FailureSeverity = "WARNING" | "ERROR";
export type FailureContext = Readonly<Record<string, string | number | boolean | null | undefined>>;

const MAX_MESSAGE = 500;
const MAX_STACK = 2000;

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  stack?: unknown;
  status?: unknown;
  code?: unknown;
  response?: unknown;
  cause?: unknown;
}

const asRecord = (value: unknown): ErrorLike | null =>
  typeof value === "object" && value !== null ? value : null;

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint")
    return String(value);
  if (value === undefined || value === null) return "";
  try {
    // JSON.stringify returns undefined for functions and symbols despite its lib typing.
    const json = JSON.stringify(value) as string | undefined;
    return json ?? "";
  } catch {
    return "";
  }
}

function upstreamStatus(err: ErrorLike): number | null {
  for (const value of [err.status, asRecord(err.response)?.status, err.code]) {
    if (typeof value === "number") return value;
  }
  return null;
}

/**
 * Which error messages may be logged. `all` (default) suits our own and upstream API errors. `none` logs names,
 * status and stack frames only; use it wherever an error may quote model, source or document text (an error's
 * name proves nothing about its message).
 */
export type FailureMessagePolicy = "all" | "none";
export interface FailureLogOptions {
  readonly messages?: FailureMessagePolicy;
}

const FRAME = /^ {4}at \S[^\n]*$/;

function messageOf(text: string, policy: FailureMessagePolicy): string | null {
  return policy === "none" ? null : text.slice(0, MAX_MESSAGE);
}

/**
 * Stack frames only. V8 formats `stack` as `name: message` followed by frame lines, so the exact header is
 * stripped by prefix (never by searching the text, which a message could imitate) and only consecutive
 * frame lines are kept. A stack whose header does not match the error is dropped.
 */
function framesOf(e: ErrorLike | null, name: string): string | null {
  if (typeof e?.stack !== "string") return null;
  const message = asText(e.message);
  const header = message ? `${name}: ${message}` : name;
  if (!e.stack.startsWith(`${header}\n`)) return null;
  const frames: string[] = [];
  for (const frameLine of e.stack.slice(header.length + 1).split("\n")) {
    if (!FRAME.test(frameLine)) break;
    frames.push(frameLine);
  }
  return frames.length > 0 ? frames.join("\n").slice(0, MAX_STACK) : null;
}

/**
 * DEV-10 R8/R9 (development content mode `full`, D29): the complete error — message, full stack, cause chain and own
 * properties, credentials masked — whatever the `messages` policy says. Remove with the deviation (SRS §5.4).
 */
function logFullFailure(
  scope: string,
  context: FailureContext,
  err: unknown,
  severity: FailureSeverity,
): void {
  const detail = describeError(err);
  const cause = detail.causes[0];
  writeLogEntry(
    severity,
    `${scope} failed: ${detail.error_name}: ${detail.error_message}`,
    {
      ...context,
      scope,
      error_name: detail.error_name,
      error_message: detail.error_message,
      error_code: detail.error_code,
      upstream_status: detail.upstream_status,
      cause_name: cause?.name ?? null,
      cause_message: cause?.message ?? null,
      stack: detail.stack,
      causes: detail.causes,
      details: detail.details,
    },
    { boundary: logFailure },
  );
}

export function logFailure(
  scope: string,
  context: FailureContext,
  err: unknown,
  severity: FailureSeverity = "ERROR",
  options: FailureLogOptions = {},
): void {
  if (FULL_TELEMETRY_CONTENT) {
    logFullFailure(scope, context, err, severity);
    return;
  }
  const policy = options.messages ?? "all";
  const e = asRecord(err);
  const cause = asRecord(e?.cause);
  const errorName = typeof e?.name === "string" ? e.name : "NonError";
  const causeName = typeof cause?.name === "string" ? cause.name : null;
  writeLogEntry(
    severity,
    `${scope} failed`,
    {
      ...context,
      scope,
      error_name: errorName,
      error_message: messageOf(e ? asText(e.message) : asText(err), policy),
      upstream_status: e ? upstreamStatus(e) : null,
      cause_name: causeName,
      cause_message: cause ? messageOf(asText(cause.message), policy) : null,
      stack: framesOf(e, errorName),
    },
    { boundary: logFailure },
  );
}
