import { SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import type { EverlastTelemetryContentMode } from "./generated/enums.ts";

/**
 * DEV-10 — development content mode (D29; FR-036–FR-041; [021-observability-telemetry] T092).
 *
 * `EVERLAST_TELEMETRY_CONTENT` is read exactly once, when this module loads. `redacted` (the default, also for an
 * absent or unknown value) keeps the content-free behaviour of FR-030; `full` is allowed on `dev` only (OpenTofu
 * rejects it elsewhere) and lets logs and spans carry complete error details and GenAI content. There is no setter:
 * a Cloud Run revision changes the mode only through a new deployment.
 *
 * Credentials stay masked in both modes (FR-038) and full-mode values are cut at 16 KiB (FR-039).
 *
 * RELEASE BLOCKER: every code path that differs by mode is marked `DEV-10`. Closing the deviation (SRS §5.4) removes
 * them, this module's mode switch included.
 */

export type TelemetryContentMode = EverlastTelemetryContentMode;

export const CONTENT_MODE_ENV = "EVERLAST_TELEMETRY_CONTENT";
/** Per log field and span attribute value in mode `full` (FR-039); a log entry stays below Cloud Logging's limit. */
export const FULL_CONTENT_LIMIT = 16_384;

const MASK = "[masked]";
/** Characters scanned past the cap, so a credential that straddles the cut is still masked. */
const MASK_SCAN_MARGIN = 4_096;
const MAX_CAUSES = 5;
const MAX_DEPTH = 8;

export function parseContentMode(value: string | undefined): TelemetryContentMode {
  return value?.trim().toLowerCase() === "full" ? "full" : "redacted";
}

/** DEV-10: fixed for the life of the process (FR-037). */
export const TELEMETRY_CONTENT_MODE: TelemetryContentMode = parseContentMode(
  process.env[CONTENT_MODE_ENV],
);

/** DEV-10: true only in the development content mode `full`. */
export const FULL_TELEMETRY_CONTENT = TELEMETRY_CONTENT_MODE === "full";

// ---------------------------------------------------------------------------------------------------------------
// Credential masking (FR-038), applied to everything mode `full` adds.

const CREDENTIAL_KEY =
  /^(?:authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|password|passwd|secret|token|signature|credentials?|private[-_]?key|api[-_]?key|x[-_]goog[-_]api[-_]key|x[-_]api[-_]key)$|(?:[-_.]|(?<=[a-z]))(?:token|secret|password)$/i;

const QUERY_CREDENTIALS =
  "code|access_token|refresh_token|id_token|client_secret|assertion|client_assertion|token|key|sig|signature|password|X-Goog-Signature|X-Goog-Credential|X-Amz-Signature|X-Amz-Credential";

const CREDENTIAL_TEXT: ReadonlyArray<readonly [RegExp, string]> = [
  // Well-known credential headers anywhere in a line: the whole value, whatever the scheme.
  [
    /\b((?:proxy-)?authorization|(?:set-)?cookie|x-goog-api-key|x-api-key)([ \t]*:[ \t]*)[^\r\n]+/gi,
    "$1$2[masked]",
  ],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [masked]"],
  // Query strings, fragments and form bodies, also at the start of the text or a line.
  [new RegExp(`((?:^|[?&#;\\s])(?:${QUERY_CREDENTIALS})=)[^&#\\s"']+`, "gim"), "$1[masked]"],
  // Bare tokens: JWTs, Google OAuth access and refresh tokens, Google API keys.
  [/\beyJ[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]*/g, "[masked]"],
  [/\bya29\.[A-Za-z0-9._-]+/g, "[masked]"],
  [/(^|[^A-Za-z0-9/])1\/\/[A-Za-z0-9._-]{8,}/g, "$1[masked]"],
  [/\bAIza[A-Za-z0-9_-]{35}\b/g, "[masked]"],
];

/** `"key": "value"` in JSON text, masked by the same key rule as objects. */
const JSON_STRING_MEMBER = /("((?:[^"\\]|\\.){1,128})"\s*:\s*)"(?:[^"\\]|\\.)*"/g;
/**
 * `key: 'value'` in object dumps (util.inspect, JS literals), masked by the key rule. The value stops at the first
 * quote of any kind and at 4096 characters, so an unterminated quote cannot make later matches rescan the line.
 */
const QUOTED_MEMBER =
  /\b([A-Za-z_$][\w$-]{0,63})(['"]?[ \t]*:[ \t]*)(['"`])((?:\\.|[^'"`\\\r\n]){0,4096})\3/g;
/** `Name: value` header lines (indentation and separator stay on the line), masked when the name is a credential key. */
const HEADER_LINE = /^([ \t]*)([A-Za-z][A-Za-z0-9_-]{0,63})([ \t]*:[ \t]*)(\S[^\r\n]*)$/gm;

/** True for keys whose value is a credential (authorization, cookies, tokens, secrets, passwords, API keys). */
export function isCredentialKey(key: string): boolean {
  return CREDENTIAL_KEY.test(key);
}

/**
 * Masks credentials in text and caps it at `limit` characters (FR-038, FR-039). Only the first `limit` + 4096
 * characters are scanned, so the cost is bounded whatever the input size and a credential that straddles the cut
 * is still masked.
 */
export function maskCredentialText(text: string, limit: number = FULL_CONTENT_LIMIT): string {
  const head =
    text.length > limit + MASK_SCAN_MARGIN ? text.slice(0, limit + MASK_SCAN_MARGIN) : text;
  const masked = maskHead(head);
  return text.length <= limit
    ? masked
    : `${masked.slice(0, limit)}… [truncated ${text.length - limit} characters]`;
}

function maskHead(head: string): string {
  let masked = head
    .replace(JSON_STRING_MEMBER, (member, prefix: string, key: string) =>
      isCredentialKey(key) ? `${prefix}"[masked]"` : member,
    )
    .replace(QUOTED_MEMBER, (member, key: string, separator: string, quote: string) =>
      isCredentialKey(key) ? `${key}${separator}${quote}[masked]${quote}` : member,
    )
    .replace(HEADER_LINE, (line, indent: string, name: string, separator: string) =>
      isCredentialKey(name) ? `${indent}${name}${separator}[masked]` : line,
    );
  for (const [pattern, replacement] of CREDENTIAL_TEXT) {
    masked = masked.replace(pattern, replacement);
  }
  return masked;
}

/** A JSON-safe copy with credential keys and credential text masked; cycles and depth are bounded. */
export function maskCredentials(value: unknown): unknown {
  return maskValue(value, 0, new Set());
}

function maskValue(value: unknown, depth: number, path: Set<object>): unknown {
  if (typeof value === "string") return maskCredentialText(value);
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (value === null || typeof value !== "object") return value;
  if (path.has(value)) return "[circular]";
  if (depth >= MAX_DEPTH) return "[depth limit]";
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return `[${value.byteLength} bytes]`;
  path.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => maskValue(item, depth + 1, path));
    if (value instanceof Error) {
      return {
        name: value.name,
        message: maskCredentialText(value.message),
        stack: typeof value.stack === "string" ? maskCredentialText(value.stack) : null,
      };
    }
    const masked: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      masked[key] = isCredentialKey(key) ? MASK : maskValue(item, depth + 1, path);
    }
    return masked;
  } finally {
    path.delete(value);
  }
}

/** Cuts text at `limit` characters with a truncation note (FR-039). */
export function capText(text: string, limit: number = FULL_CONTENT_LIMIT): string {
  return text.length <= limit
    ? text
    : `${text.slice(0, limit)}… [truncated ${text.length - limit} characters]`;
}

/** JSON-serializes a masked value, cut at the limit; `undefined` when it does not serialize. */
export function capJson(value: unknown, limit: number = FULL_CONTENT_LIMIT): string | undefined {
  try {
    const json = JSON.stringify(maskCredentials(value)) as string | undefined;
    return json === undefined ? undefined : capText(json, limit);
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Error details (FR-036).

export interface ErrorCause {
  readonly name: string;
  readonly message: string;
  readonly stack: string | null;
}

export interface ErrorDetail {
  readonly error_name: string;
  readonly error_message: string;
  readonly error_code: string | number | null;
  readonly upstream_status: number | null;
  /** The complete V8 stack, header line included. */
  readonly stack: string | null;
  /** `cause`, its `cause`, … (at most 5). */
  readonly causes: ErrorCause[];
  /** The error's own enumerable properties except name, message, stack and cause; credentials masked. */
  readonly details: Record<string, unknown>;
}

type ErrorLike = Record<string, unknown> & {
  name?: unknown;
  message?: unknown;
  stack?: unknown;
  cause?: unknown;
};

const asRecord = (value: unknown): ErrorLike | null =>
  typeof value === "object" && value !== null ? (value as ErrorLike) : null;

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  return capJson(value) ?? "";
}

const masked = (text: string) => maskCredentialText(text);

function nameOf(e: ErrorLike | null): string {
  return e instanceof Error && typeof e.name === "string" ? e.name : "NonError";
}

function stackOf(e: ErrorLike | null): string | null {
  return typeof e?.stack === "string" ? masked(e.stack) : null;
}

function upstreamStatus(e: ErrorLike): number | null {
  for (const value of [e.status, asRecord(e.response)?.status, e.code]) {
    if (typeof value === "number") return value;
  }
  return null;
}

function ownDetails(e: ErrorLike): Record<string, unknown> {
  const own: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(e)) {
    if (key === "name" || key === "message" || key === "stack" || key === "cause") continue;
    own[key] = value;
  }
  const details = maskCredentials(own) as Record<string, unknown>;
  const json = JSON.stringify(details);
  return json.length <= FULL_CONTENT_LIMIT ? details : { truncated: capText(json) };
}

/** Everything an error carries, masked and capped (FR-036, FR-038, FR-039). */
export function describeError(err: unknown): ErrorDetail {
  const e = asRecord(err);
  const causes: ErrorCause[] = [];
  const seen = new Set<unknown>([err]);
  let cause = e?.cause;
  while (cause !== undefined && cause !== null && causes.length < MAX_CAUSES && !seen.has(cause)) {
    seen.add(cause);
    const c = asRecord(cause);
    causes.push({
      name: c ? nameOf(c) : "NonError",
      message: masked(c ? textOf(c.message) : textOf(cause)),
      stack: stackOf(c),
    });
    cause = c?.cause;
  }
  const code = e?.code;
  return {
    error_name: nameOf(e),
    error_message: masked(e && err instanceof Error ? textOf(e.message) : textOf(err)),
    error_code: typeof code === "string" || typeof code === "number" ? code : null,
    upstream_status: e ? upstreamStatus(e) : null,
    stack: stackOf(e),
    causes,
    details: e ? ownDetails(e) : {},
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Spans (R3–R5) and error causes (R17).

/** DEV-10: in mode `full`, an exception event plus the status message; a no-op in mode `redacted`. */
export function recordFullException(span: Span, err: unknown): void {
  if (!FULL_TELEMETRY_CONTENT) return;
  const detail = describeError(err);
  span.recordException({
    name: detail.error_name,
    message: detail.error_message,
    ...(detail.stack ? { stack: detail.stack } : {}),
  });
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: capText(`${detail.error_name}: ${detail.error_message}`),
  });
}

/** DEV-10: records `err` on the active span in mode `full` (the request span inside the API error filter). */
export function recordActiveSpanException(err: unknown): void {
  const span = trace.getActiveSpan();
  if (span) recordFullException(span, err);
}

/** DEV-10: `{ cause }` for a wrapping error in mode `full`; nothing in mode `redacted`. */
export function fullContentCause(err: unknown): ErrorOptions | undefined {
  return FULL_TELEMETRY_CONTENT ? { cause: err } : undefined;
}
