import type { Request, Response } from "express";
import { resolveError } from "./error-envelope.ts";
import { requestIdOf } from "./request-context.ts";

/**
 * Server-sent events (FR-015): `event: <name>\ndata: <json>\n\n`. Once the first event is sent, a failure ends the
 * stream with an `error` event carrying `{ error, request_id }` instead of a JSON envelope.
 */
export class SseResponder {
  private started = false;

  constructor(
    private readonly req: Request,
    private readonly res: Response,
  ) {}

  send(event: string, data: unknown): void {
    if (!this.started) {
      this.res.status(200);
      this.res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      this.res.setHeader("Cache-Control", "no-store");
      this.res.flushHeaders();
      this.started = true;
    }
    this.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  /** Runs `produce`; errors before the first event propagate (envelope), later ones become an `error` event. */
  async stream(
    produce: (send: (event: string, data: unknown) => void) => Promise<void>,
  ): Promise<void> {
    try {
      await produce((event, data) => {
        this.send(event, data);
      });
    } catch (err) {
      if (!this.started) throw err;
      const { envelope } = resolveError(err, requestIdOf(this.req));
      this.res.write(`event: error\ndata: ${JSON.stringify(envelope)}\n\n`);
    }
    this.res.end();
  }
}
