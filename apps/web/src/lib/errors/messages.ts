import { ApiError, ApiUnavailableError } from "../api/errors.ts";

/** A user-facing message for any failure (FR-025): the envelope message, never raw JSON or stack text. */
export function messageOf(err: unknown): string {
  if (err instanceof ApiError || err instanceof ApiUnavailableError) return err.message;
  return "Something went wrong. Please try again.";
}

export function isNotFound(err: unknown): boolean {
  return err instanceof ApiError && err.status === 404;
}
