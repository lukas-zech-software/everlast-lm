import { maskCredentials } from "@everlast-lm/telemetry";

/** Google enum names such as `RESOURCE_EXHAUSTED`. Free text never matches. */
const ENUM_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_REASONS = 5;

export interface HttpFailureFields {
  error_code?: number;
  error_status?: string;
  error_reasons?: string[];
  error_body?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isEnumName(value: unknown): value is string {
  return typeof value === "string" && ENUM_NAME.test(value);
}

function parseGoogleError(rawBody: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    // Streaming endpoints wrap the error in an array.
    const envelope: unknown = Array.isArray(parsed) ? parsed[0] : parsed;
    return isRecord(envelope) && isRecord(envelope.error) ? envelope.error : {};
  } catch {
    return {};
  }
}

/**
 * Log fields for a failed Vertex call. The upstream message can quote the request (prompt, source text), so the
 * body itself is logged in mode `full` only; otherwise just code, status and reason names (NFR-SEC-01).
 */
export function describeHttpFailure(rawBody: string, fullContent: boolean): HttpFailureFields {
  const { code, status, details } = parseGoogleError(rawBody);
  const reasons = (Array.isArray(details) ? details : [])
    .map((detail: unknown) => (isRecord(detail) ? detail.reason : undefined))
    .filter(isEnumName)
    .slice(0, MAX_REASONS);
  const fields: HttpFailureFields = {
    ...(typeof code === "number" ? { error_code: code } : {}),
    ...(isEnumName(status) ? { error_status: status } : {}),
    ...(reasons.length > 0 ? { error_reasons: reasons } : {}),
  };
  // DEV-10: the credential-masked and capped body, in the development content mode only.
  if (fullContent) {
    fields.error_body = String(maskCredentials(rawBody));
  }
  return fields;
}
