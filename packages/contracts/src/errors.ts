/**
 * Shared application error model (FR-WM-01, FR-WM-04, FR-WM-07, C-02).
 * Every error carries a stable `code` and HTTP `status`; messages never include source content.
 */

import { z } from "zod";

/**
 * The single error-code enum (FR-PL-01 FR-016, specs/016 research R3). Later packages extend it; codes that encode
 * card behaviour stay distinct, and every validation failure shares `ValidationFailed` (HTTP 422).
 */
export const AppErrorCodeSchema = z.enum([
  "Unauthenticated",
  "Forbidden",
  "NotFound",
  "NotebookNotFound",
  "SourceNotFound",
  "DeletionNotFound",
  "ValidationFailed",
  "InvalidTitle",
  "NotebookQuotaExceeded",
  "SourceQuotaExceeded",
  "SourceOversized",
  "SourceOversizedWords",
  "DishonestDeclaration",
  "UnsupportedMediaType",
  "EmptyScope",
  "InvalidScope",
  "SourceNotReady",
  "SourceSnapshotInvalid",
  "GenerationCancelled",
  "MethodNotAllowed",
  "PayloadTooLarge",
  "RetryableFailure",
  "InternalError",
  "GuideAdmissionLimited",
  // Release v2 (FR-WM-02, FR-WM-03, FR-UI-02)
  "InvalidPreference",
  "InvalidEmoji",
  // Release v3 package 3.1 (FR-SI-01, FR-SI-05)
  "SyncAlreadyInProgress",
  "DelegatedAccessDenied",
  // Release v3 package 3.2 (FR-GC-08)
  "ExecutionInProgress",
  "RequestAlreadyHandled",
  // Release v4.5 package 4.5.1 (FR-PL-01): readiness while starting or draining
  "ServiceUnavailable",
]);

export type AppErrorCode = z.infer<typeof AppErrorCodeSchema>;

/** One field issue of a `ValidationFailed` error (FR-PL-01 FR-008). */
export const ValidationIssueSchema = z
  .object({
    path: z.array(z.union([z.string(), z.number()])),
    message: z.string(),
  })
  .strict();

export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

/** Every HTTP error of the backend (FR-PL-01 FR-007); never carries source content or model output. */
export const ErrorEnvelopeSchema = z
  .object({
    error: z
      .object({
        code: AppErrorCodeSchema,
        message: z.string(),
        details: z.record(z.string(), z.unknown()).optional(),
      })
      .strict(),
    request_id: z.string().min(1),
  })
  .strict();

export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;

  /** `options.cause` keeps the upstream reason for server logs only; it never reaches the response body. */
  constructor(code: AppErrorCode, status: number, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}
