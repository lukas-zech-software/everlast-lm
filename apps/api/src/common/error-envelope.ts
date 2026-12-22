import {
  HttpException,
  HttpStatus,
  type StandardSchemaValidationPipeOptions,
} from "@nestjs/common";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  describeError,
  FULL_TELEMETRY_CONTENT,
  recordActiveSpanException,
  writeLogEntry,
} from "@everlast-lm/telemetry";
import {
  AppError,
  type AppErrorCode,
  type ErrorEnvelope,
  type ValidationIssue,
} from "@everlast-lm/contracts";

/**
 * Mapping of every failure to the shared error envelope (FR-007, FR-008, FR-016, NFR-SEC-01). Messages never carry
 * request or source content; unexpected errors become a fixed `500 InternalError`.
 */

/** Schema validation failure raised by the global Standard Schema pipe (FR-008). */
export class RequestValidationError extends AppError {
  constructor(readonly issues: ValidationIssue[]) {
    super("ValidationFailed", 422, "Request validation failed");
    this.name = "RequestValidationError";
  }
}

/** Standard Schema issues as the Nest pipe reports them (no direct `@standard-schema/spec` dependency). */
export type SchemaIssue = Parameters<
  NonNullable<StandardSchemaValidationPipeOptions["exceptionFactory"]>
>[0][number];

type PathSegment = NonNullable<SchemaIssue["path"]>[number];

function pathSegment(segment: PathSegment): string | number {
  const key = typeof segment === "object" ? segment.key : segment;
  return typeof key === "number" ? key : String(key);
}

export function toValidationIssues(issues: readonly SchemaIssue[]): ValidationIssue[] {
  return issues.map((issue) => ({
    path: (issue.path ?? []).map(pathSegment),
    message: issue.message,
  }));
}

const HTTP_STATUS_CODES: Partial<Record<number, AppErrorCode>> = {
  [HttpStatus.UNAUTHORIZED]: "Unauthenticated",
  [HttpStatus.FORBIDDEN]: "Forbidden",
  [HttpStatus.NOT_FOUND]: "NotFound",
  [HttpStatus.METHOD_NOT_ALLOWED]: "MethodNotAllowed",
  [HttpStatus.PAYLOAD_TOO_LARGE]: "PayloadTooLarge",
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: "UnsupportedMediaType",
  [HttpStatus.BAD_REQUEST]: "ValidationFailed",
  [HttpStatus.UNPROCESSABLE_ENTITY]: "ValidationFailed",
  [HttpStatus.SERVICE_UNAVAILABLE]: "ServiceUnavailable",
};

const FIXED_MESSAGES: Partial<Record<AppErrorCode, string>> = {
  NotFound: "Resource not found",
  ValidationFailed: "Request validation failed",
  PayloadTooLarge: "Request body is too large",
  MethodNotAllowed: "Method not allowed",
  UnsupportedMediaType: "Unsupported media type",
};

/** body-parser failures (`entity.parse.failed`, `entity.too.large`, …) carry `type` and `status`. */
function bodyParserFailure(err: unknown): { status: number; code: AppErrorCode } | null {
  if (typeof err !== "object" || err === null) return null;
  const { type, status } = err as { type?: unknown; status?: unknown };
  if (typeof type !== "string" || typeof status !== "number") return null;
  if (type === "entity.too.large") return { status: 413, code: "PayloadTooLarge" };
  if (type === "encoding.unsupported" || type === "charset.unsupported") {
    return { status: 415, code: "UnsupportedMediaType" };
  }
  return { status: 422, code: "ValidationFailed" };
}

export interface ResolvedError {
  status: number;
  envelope: ErrorEnvelope;
}

/**
 * DEV-10 R11 (development content mode `full`, D29): 4xx rejections and `ServiceUnavailable` are logged with the full
 * error; a no-op in mode `redacted`. Remove with the deviation (SRS §5.4).
 */
function logRejection(err: unknown, requestId: string, status: number, code: AppErrorCode): void {
  if (!FULL_TELEMETRY_CONTENT) return;
  const detail = describeError(err);
  writeLogEntry(
    "INFO",
    `http.request rejected: ${detail.error_name}: ${detail.error_message}`,
    { request_id: requestId, status, code, ...detail },
    { boundary: resolveError },
  );
}

/** Resolves any thrown value to its status and envelope and logs 5xx failures once, without content. */
export function resolveError(err: unknown, requestId: string): ResolvedError {
  const envelope = (code: AppErrorCode, message: string, details?: Record<string, unknown>) => ({
    error: { code, message, ...(details ? { details } : {}) },
    request_id: requestId,
  });

  if (err instanceof RequestValidationError) {
    logRejection(err, requestId, 422, "ValidationFailed"); // DEV-10 R11
    return {
      status: 422,
      envelope: envelope("ValidationFailed", err.message, { issues: err.issues }),
    };
  }
  if (err instanceof AppError) {
    if (err.status >= 500 && err.code !== "ServiceUnavailable") {
      // NFR-SEC-01: the cause of a 5xx may quote request or source content; log names and status only.
      logFailure("http.request", { request_id: requestId, code: err.code }, err, "WARNING", {
        messages: "none",
      });
      recordActiveSpanException(err); // DEV-10 R5
    } else if (err.code === "ServiceUnavailable") {
      // DEV-10 R11: logged in the development content mode only (D29).
      if (FULL_TELEMETRY_CONTENT) {
        logFailure("http.request", { request_id: requestId, code: err.code }, err, "WARNING");
      }
      recordActiveSpanException(err); // DEV-10 R5
    } else {
      logRejection(err, requestId, err.status, err.code); // DEV-10 R11
    }
    return { status: err.status, envelope: envelope(err.code, err.message, err.details) };
  }
  if (err instanceof HttpException) {
    const status = err.getStatus();
    const code = HTTP_STATUS_CODES[status];
    if (code) {
      logRejection(err, requestId, status, code); // DEV-10 R11
      return { status, envelope: envelope(code, FIXED_MESSAGES[code] ?? err.message) };
    }
  }
  const parserFailure = bodyParserFailure(err);
  if (parserFailure) {
    logRejection(err, requestId, parserFailure.status, parserFailure.code); // DEV-10 R11
    const message = FIXED_MESSAGES[parserFailure.code] ?? "Request rejected";
    return { status: parserFailure.status, envelope: envelope(parserFailure.code, message) };
  }
  logFailure("http.request", { request_id: requestId }, err, "ERROR", { messages: "none" });
  recordActiveSpanException(err); // DEV-10 R5
  return { status: 500, envelope: envelope("InternalError", "Internal server error") };
}
