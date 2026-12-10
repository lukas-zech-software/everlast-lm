import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

/**
 * Request ID (FR-007): every response carries `X-Request-Id`, and every error envelope repeats it as `request_id`.
 * Registered as the first Express middleware so even body-parser failures and unknown routes have one.
 */

export const REQUEST_ID_HEADER = "X-Request-Id";

const requestIds = new WeakMap<Request, string>();

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = randomUUID();
  requestIds.set(req, id);
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}

export function requestIdOf(req: Request): string {
  return requestIds.get(req) ?? randomUUID();
}
