import type { z } from "zod";
import { EmptyScopeError } from "@everlast-lm/contracts";
import { RequestValidationError, toValidationIssues } from "./error-envelope.ts";

/**
 * `C-02` transport rule for scoped requests (reports, overview, follow-ups, suggestions): an omitted or empty
 * `active_source_ids` answers `400 EmptyScope` before schema validation (as in the chat transport).
 */
export function parseScopedBody<S extends z.ZodType>(raw: unknown, schema: S): z.output<S> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new RequestValidationError([{ path: [], message: "Request body must be an object" }]);
  }
  const active = (raw as { active_source_ids?: unknown }).active_source_ids;
  if (active === undefined || (Array.isArray(active) && active.length === 0)) {
    throw new EmptyScopeError();
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new RequestValidationError(toValidationIssues(parsed.error.issues));
  return parsed.data;
}
