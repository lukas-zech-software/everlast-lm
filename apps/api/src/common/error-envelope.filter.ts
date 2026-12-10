import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";
import { resolveError } from "./error-envelope.ts";
import { requestIdOf } from "./request-context.ts";

/**
 * Global exception filter (FR-007): every failure leaves as the JSON error envelope, never as HTML. A stream that
 * already sent its first event ends with an SSE `error` event instead (FR-015, `sse.ts`).
 */
@Catch()
export class ErrorEnvelopeFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const { status, envelope } = resolveError(exception, requestIdOf(req));
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(status).json(envelope);
  }
}
