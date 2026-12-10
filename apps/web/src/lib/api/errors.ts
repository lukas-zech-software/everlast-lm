import type { AppErrorCode } from "@everlast-lm/contracts";

/** A backend error envelope (FR-025): views show `message`, never raw JSON. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: AppErrorCode;
  readonly requestId: string;

  constructor(status: number, code: AppErrorCode, message: string, requestId: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

/** The backend could not be reached or answered without an envelope (FR-023). */
export class ApiUnavailableError extends Error {
  constructor(message = "The service is unavailable. Check your connection and try again.") {
    super(message);
    this.name = "ApiUnavailableError";
  }
}
