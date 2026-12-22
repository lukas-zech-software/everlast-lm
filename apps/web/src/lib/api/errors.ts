import type { AppErrorCode } from "@everlast-lm/contracts";

/** A backend error envelope (FR-025): views show `message`, never raw JSON. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: AppErrorCode;
  readonly requestId: string;
  readonly details?: Record<string, unknown> | undefined;

  constructor(
    status: number,
    code: AppErrorCode,
    message: string,
    requestId: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

/** The backend could not be reached or answered without an envelope (FR-023). */
export class ApiUnavailableError extends Error {
  constructor(message = "The service is unavailable. Check your connection and try again.") {
    super(message);
    this.name = "ApiUnavailableError";
  }
}

/**
 * A limit the user can wait out (FR-SI-02 on-demand guide admission `429`, FR-PL-02): views show "try again later"
 * instead of an error state.
 */
export function isRetryLater(err: unknown): boolean {
  return err instanceof ApiError && (err.code === "GuideAdmissionLimited" || err.status === 429);
}
