import type { LoggerService } from "@nestjs/common";
import { writeLogEntry, type LogSeverity } from "@everlast-lm/telemetry";

/**
 * NestJS logging through the structured logger (FR-006, FR-007, NFR-OBS-01, NFR-SEC-01;
 * [021-observability-telemetry] T033). Levels map `verbose`/`debug` → DEBUG, `log` → INFO, `warn` → WARNING,
 * `error` → ERROR, `fatal` → CRITICAL; Nest's trailing context string becomes `scope`. An error with a stack (Nest's
 * own exception handler) is logged as frame lines only: its message may quote a prompt or source text.
 */

const FRAME = /^ {4}at \S/;

type Boundary = (message: unknown, ...optionalParams: unknown[]) => void;

function textOf(message: unknown): string {
  if (typeof message === "string") return message;
  if (message instanceof Error) return message.name;
  return typeof message;
}

/** Frame lines after the `name: message` header, whose line count is known from the message. */
function framesOf(stack: string, message: unknown): string | null {
  const headerLines = typeof message === "string" ? message.split("\n").length : 1;
  const frames: string[] = [];
  for (const line of stack.split("\n").slice(headerLines)) {
    if (!FRAME.test(line)) break;
    frames.push(line);
  }
  return frames.length > 0 ? frames.join("\n") : null;
}

/** Methods are arrow fields: each one is the stack boundary of its own log line (source location = caller). */
export class TelemetryNestLogger implements LoggerService {
  readonly verbose = (message: unknown, ...optionalParams: unknown[]): void => {
    this.write("DEBUG", this.verbose, message, optionalParams);
  };

  readonly debug = (message: unknown, ...optionalParams: unknown[]): void => {
    this.write("DEBUG", this.debug, message, optionalParams);
  };

  readonly log = (message: unknown, ...optionalParams: unknown[]): void => {
    this.write("INFO", this.log, message, optionalParams);
  };

  readonly warn = (message: unknown, ...optionalParams: unknown[]): void => {
    this.write("WARNING", this.warn, message, optionalParams);
  };

  readonly error = (message: unknown, ...optionalParams: unknown[]): void => {
    const [first, second] = optionalParams;
    const stack =
      typeof first === "string" && FRAME.test(first.split("\n")[1] ?? "") ? first : undefined;
    if (stack === undefined) {
      this.write("ERROR", this.error, message, optionalParams);
      return;
    }
    writeLogEntry(
      "ERROR",
      "Unhandled error",
      {
        ...(typeof second === "string" ? { scope: second } : {}),
        stack: framesOf(stack, message),
      },
      { boundary: this.error },
    );
  };

  readonly fatal = (message: unknown, ...optionalParams: unknown[]): void => {
    this.write("CRITICAL", this.fatal, message, optionalParams);
  };

  private write(
    severity: LogSeverity,
    boundary: Boundary,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    const scope = optionalParams.at(-1);
    writeLogEntry(severity, textOf(message), typeof scope === "string" ? { scope } : {}, {
      boundary,
    });
  }
}
