import bodyParser from "body-parser";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { resolveError } from "./error-envelope.ts";
import { requestIdOf } from "./request-context.ts";

/** JSON request bodies are limited to 100 KB (FR-PL-01); larger bodies are `413`, malformed JSON is `422`. */
export const JSON_BODY_LIMIT = "100kb";

export function jsonBodyMiddleware(): RequestHandler {
  const parse = bodyParser.json({ limit: JSON_BODY_LIMIT, strict: true });
  return (req: Request, res: Response, next: NextFunction) => {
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
