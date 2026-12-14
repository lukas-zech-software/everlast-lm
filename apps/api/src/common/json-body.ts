import bodyParser from "body-parser";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "@everlast-lm/contracts";
import { RequestValidationError, resolveError } from "./error-envelope.ts";
import { requestIdOf } from "./request-context.ts";

/** JSON request bodies are limited to 100 KB (FR-PL-01); larger bodies are `413`, malformed JSON is `422`. */
export const JSON_BODY_LIMIT = "100kb";

/**
 * Copied-text creation parses its own up-to-16 MiB body inside `SourcesController` AFTER `NotebookOwnershipGuard`
 * runs, so foreign notebooks receive `403` before any payload bytes are read (FR-PL-01).
 */
/**
 * Routes whose bodies may exceed {@link JSON_BODY_LIMIT}: the controller reads them with
 * {@link readJsonBodyBounded} after `NotebookOwnershipGuard`, so foreign notebooks get `403` before any bytes are read.
 * Copied text (16 MiB, FR-SI-01) and note bodies (`0–100,000` words, FR-NM-01).
 */
export function isDeferredJsonBody(method: string, path: string): boolean {
  if (method === "POST" && path.endsWith("/sources/text")) return true;
  if (method === "POST" && /\/api\/notebooks\/[^/]+\/notes$/.test(path)) return true;
  return method === "PATCH" && /\/api\/notebooks\/[^/]+\/notes\/[^/]+$/.test(path);
}

export async function readJsonBodyBounded(req: Request, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const raw of req as AsyncIterable<Buffer | Uint8Array | string>) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += chunk.length;
    if (total > maxBytes) {
      throw new AppError("PayloadTooLarge", 413, "Request body is too large");
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks, total).toString("utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RequestValidationError([{ path: [], message: "Request body must be valid JSON" }]);
  }
}

export function jsonBodyMiddleware(): RequestHandler {
  const json = bodyParser.json({ limit: JSON_BODY_LIMIT, strict: true });
  const form = bodyParser.urlencoded({ extended: false, limit: "1kb", parameterLimit: 4 });
  return (req: Request, res: Response, next: NextFunction) => {
    if (isDeferredJsonBody(req.method, req.path)) {
      next();
      return;
    }
    const parse =
      req.method === "POST" && req.path === "/api/connections/google-drive/start" ? form : json;
    parse(req, res, (err?: unknown) => {
      if (err === undefined || err === null) {
        next();
        return;
      }
      const { status, envelope } = resolveError(err, requestIdOf(req));
      res.status(status).json(envelope);
    });
  };
}
