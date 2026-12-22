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
  /^(?:authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|password|passwd|secret|token|signature|credentials?|private[-_]?key|api[-_]?key|x[-_]goog[-_]api[-_]key|x[-_]api[-_]key|activation[-_]?code|invite[-_]?code|guest[-_]?(?:session[-_]?)?token)$|(?:[-_.]|(?<=[a-z]))(?:token|secret|password|invite[-_]?code|activation[-_]?code)$/i;

const QUERY_CREDENTIALS =
  "code|activation_code|invite_code|guest_token|access_token|refresh_token|id_token|client_secret|assertion|client_assertion|token|key|sig|signature|password|X-Goog-Signature|X-Goog-Credential|X-Amz-Signature|X-Amz-Credential";

const CREDENTIAL_TEXT: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [masked]"],
  // Query strings, fragments and form bodies, also at the start of the text or a line.
  [new RegExp(`((?:^|[?&#;\\s])(?:${QUERY_CREDENTIALS})=)[^&#\\s"']+`, "gim"), "$1[masked]"],
  // Guest invitation URLs (/invite/<code>) and bare guest session tokens (FR-GA-01, SC-002).
  [/(\/invite\/)[A-Za-z0-9_-]{8,}/g, "$1[masked]"],
  [/\beverlast_gst_v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[masked]"],
  // Bare tokens: JWTs, Google OAuth access and refresh tokens, Google API keys, PEM private keys.
  [/\beyJ[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]*/g, "[masked]"],
  [/\bya29\.[A-Za-z0-9._-]+/g, "[masked]"],
  [/(^|[^A-Za-z0-9/])1\/\/[A-Za-z0-9._-]{8,}/g, "$1[masked]"],
  [/\bAIza[A-Za-z0-9_-]{35}\b/g, "[masked]"],
  [
    /-----BEGIN [A-Z ]{0,32}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,32}PRIVATE KEY-----|$)/g,
    "[masked]",
  ],
];

/**
 * Named values in text: a prefix finds the name, the value is masked from its start to its end. A plain scan, not a
 * regex over the value, so an unterminated quote masks to the end of the line (or of the scanned text) and the cost
 * stays linear. Values may sit indented on the next line (folded headers, YAML).
 */
interface NamedValueRule {
  /** Global regex; group 1 is the name; the match ends where the value (or its quote) starts. */
  readonly prefix: RegExp;
  readonly isCredential: (name: string) => boolean;
  /** The value's [start, end) from where it starts, or null when there is none. */
  readonly span: (text: string, at: number) => readonly [number, number] | null;
}

const QUOTES = "'\"`";
const UNQUOTED_END = /[\s,;&)}\]"'`]/;
/** An unquoted value that starts with an auth scheme carries its credential after it: mask to the end of the line. */
const AUTH_SCHEME = /^(?:Bearer|Basic|Digest|Token|Negotiate|NTLM|Hawk|AWS4-HMAC-SHA256)[ \t]/i;
const FOLDED_VALUE = /\r?\n[ \t]{1,64}(?=\S)/y;

function lineEnd(text: string, from: number): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\n" || text[i] === "\r") return i;
  }
  return text.length;
}

/** A quoted value ends at its closing quote (escapes skipped) or at the end of the line; else at a delimiter. */
function memberSpan(text: string, at: number): readonly [number, number] | null {
  const quote = text.charAt(at);
  if (QUOTES.includes(quote) && quote !== "") {
    let i = at + 1;
    while (i < text.length && text[i] !== quote && text[i] !== "\n" && text[i] !== "\r") {
      i += text[i] === "\\" ? 2 : 1;
    }
    return [at + 1, Math.min(i, text.length)];
  }
  if (AUTH_SCHEME.test(text.slice(at, at + 20))) return lineSpan(text, at);
  let i = at;
  while (i < text.length && !UNQUOTED_END.test(text.charAt(i))) i++;
  return i > at ? [at, i] : null;
}

function lineSpan(text: string, at: number): readonly [number, number] | null {
  const end = lineEnd(text, at);
  return end > at ? [at, end] : null;
}

const KNOWN_HEADER = /^(?:proxy-)?authorization$|^(?:set-)?cookie$|^x-goog-api-key$|^x-api-key$/i;

const NAMED_VALUES: readonly NamedValueRule[] = [
  // `Name: value` header lines whose name is a credential key: the whole value.
  {
    prefix: /^[ \t]*([A-Za-z][A-Za-z0-9_-]{0,63})[ \t]*:[ \t]*/gm,
    isCredential: isCredentialKey,
    span: lineSpan,
  },
  // Well-known credential headers anywhere in a line: the whole value, whatever the scheme.
  {
    prefix: /\b((?:proxy-)?authorization|(?:set-)?cookie|x-goog-api-key|x-api-key)[ \t]*:[ \t]*/gi,
    isCredential: (name) => KNOWN_HEADER.test(name),
    span: lineSpan,
  },
  // `key: 'value'`, `"key": "value"`, `key=value` in JSON, object dumps and literals.
  {
    prefix: /\b([A-Za-z_$][\w$-]{0,63})['"]?[ \t]*[:=][ \t]*/g,
    isCredential: isCredentialKey,
    span: memberSpan,
  },
];

/** Where a value starts after its separator: here, or indented on the next line. */
function valueStart(text: string, at: number): number {
  if (at < text.length && text[at] !== "\n" && text[at] !== "\r") return at;
  FOLDED_VALUE.lastIndex = at;
  return FOLDED_VALUE.test(text) ? FOLDED_VALUE.lastIndex : at;
}

/** A value that is already just the placeholder (`[masked` when `]` ended an unquoted value). */
function isOnlyMask(value: string): boolean {
  return value === MASK || value === MASK.slice(0, -1);
}

function maskNamedValues(text: string, rule: NamedValueRule): string {
  const prefix = new RegExp(rule.prefix.source, rule.prefix.flags);
  let out = "";
  let copied = 0;
  for (let match = prefix.exec(text); match !== null; match = prefix.exec(text)) {
    const name = match[1] ?? "";
    const at = valueStart(text, match.index + match[0].length);
    const span = at >= copied && rule.isCredential(name) ? rule.span(text, at) : null;
    if (span !== null && !isOnlyMask(text.slice(span[0], span[1]))) {
      out += text.slice(copied, span[0]) + MASK;
      copied = span[1];
      prefix.lastIndex = Math.max(prefix.lastIndex, span[1]);
    }
  }
  return out + text.slice(copied);
}

/** True for keys whose value is a credential (authorization, cookies, tokens, secrets, passwords, API keys). */
export function isCredentialKey(key: string): boolean {
  return CREDENTIAL_KEY.test(key);
}

/**
 * Masks credentials in text and caps it at `limit` characters (FR-038, FR-039). Only the first `limit` + 4096
 * characters are scanned, so the cost is bounded whatever the input size; a credential that straddles the cut, or
 * whose value does not end inside the scanned text, is masked to the end of what is scanned.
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
  let masked = head;
  // Scheme and token rules first, so a named value that the scanner cuts short cannot hide a `Bearer <token>`.
  for (const [pattern, replacement] of CREDENTIAL_TEXT) {
    masked = masked.replace(pattern, replacement);
  }
  for (const rule of NAMED_VALUES) masked = maskNamedValues(masked, rule);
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
