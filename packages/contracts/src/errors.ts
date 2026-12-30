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
  // Release v4.5 package 4.5.3 (FR-NM-01..04, FR-GC-09, FR-ST-10/11; specs/018 contracts/http-api.md)
  "NoteNotFound",
  "NoteReadOnly",
  "RevisionConflict",
  "MessageNotFound",
  "ArtifactNotFound",
  "RetryNotAllowed",
  "EmptyNoteContent",
  "NotSavedResponse",
  "ArtifactNotCompleted",
  // Release v4.5 package 4.5.4 (FR-SI-01/05, FR-GC-08, FR-ST-08/09/18, D11; specs/019 contracts/http-api.md)
  "OperationNotFound",
  "ConnectionNotFound",
  "DestinationBlocked",
  "InvalidOAuthTicket",
  "ChartArtifactGone",
  "ChartArtifactNotFound",
  "StudioDrilldownUnsupported",
  "CancelNotAllowed",
  // Release v4.5 package 4.5.5 (FR-ST-13/14; specs/020 contracts/http-api.md)
  "SupportingSourcesRequired",
  // Release v4.5 package 4.5.8 (FR-GA-01..06; specs/022 contracts/http-api.md)
  "GuestInvitationInvalid",
  "GuestSessionExpired",
  "DisclaimerRequired",
  "GuestQuotaExceeded",
  "GuestPromptTooLong",
  "GuestAccountRestricted",
  "GuestRateLimited",
  // Release v4.7 package 4.7.1 (FR-GA-05; specs/027 contracts/guest-allowance.md)
  "GuestFileTypeUnavailable",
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
  readonly details?: Record<string, unknown> | undefined;

  /** `options.cause` keeps the upstream reason for server logs only; it never reaches the response body. */
  constructor(
    code: AppErrorCode,
    status: number,
    message: string,
    options?: ErrorOptions & { details?: Record<string, unknown> | undefined },
  ) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = options?.details;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

/** HTTP statuses of the package 4.5.3 codes (specs/018 contracts/http-api.md). */
export const CURATION_ERROR_STATUS = {
  NoteNotFound: 404,
  NoteReadOnly: 409,
  RevisionConflict: 409,
  MessageNotFound: 404,
  ArtifactNotFound: 404,
  RetryNotAllowed: 409,
  EmptyNoteContent: 422,
  NotSavedResponse: 409,
  ArtifactNotCompleted: 409,
  InvalidEmoji: 422,
  InvalidPreference: 422,
  CancelNotAllowed: 409,
} as const satisfies Partial<Record<AppErrorCode, number>>;

export type CurationErrorCode = keyof typeof CURATION_ERROR_STATUS;

/** A package 4.5.3 error with its fixed status; messages never carry note, source or model text (NFR-SEC-01). */
export class CurationError extends AppError {
  constructor(code: CurationErrorCode, message: string, options?: ErrorOptions) {
    super(code, CURATION_ERROR_STATUS[code], message, options);
    this.name = "CurationError";
  }
}
