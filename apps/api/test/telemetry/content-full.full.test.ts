import { HttpException, HttpStatus } from "@nestjs/common";
import { trace } from "@opentelemetry/api";
import { AppError } from "@everlast-lm/contracts";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type CapturedLogLines,
  type InMemoryTelemetry,
} from "@everlast-lm/testkit/telemetry";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resolveError } from "../../src/common/error-envelope.ts";
import { TelemetryNestLogger } from "../../src/telemetry/nest-logger.ts";

/**
 * [021-observability-telemetry] T089 — content mode `full` in the API (DEV-10, D29; FR-036). Runs in the `unit-full`
 * project. Redaction points R5 (request span), R10 (Nest logger) and R11 (4xx and `ServiceUnavailable`).
 */

const BLUEBIRD = "Project Bluebird";
let capture: CapturedLogLines;
let telemetry: InMemoryTelemetry;

beforeAll(async () => {
  telemetry = await createInMemoryTelemetry({ serviceName: "everlast-api" });
});
afterAll(async () => {
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
  capture = captureLogLines();
});
afterEach(() => capture.restore());

const logged = () => capture.entries().filter((e) => e.severity !== undefined);

describe("TelemetryNestLogger in content mode full (R10)", () => {
  it("logs the message and the full stack of errors Nest reports", () => {
    const stack = `Error: query about ${BLUEBIRD}\n    at handler (file:///app/apps/api/src/x.ts:1:1)`;
    new TelemetryNestLogger().error(`query about ${BLUEBIRD}`, stack, "ExceptionsHandler");
    const [entry] = logged();
    expect(entry).toMatchObject({
      severity: "ERROR",
      message: `query about ${BLUEBIRD}`,
      scope: "ExceptionsHandler",
    });
    expect(entry!.stack).toBe(stack);
  });

  it("logs Error objects with message and stack, objects as JSON and extra parameters", () => {
    const logger = new TelemetryNestLogger();
    logger.error(new Error(`boom ${BLUEBIRD}`));
    logger.log({ question: BLUEBIRD }, "Scope");
    logger.warn("w", { extra: BLUEBIRD }, "Scope");
    const [error, info, warn] = logged();
    expect(error!.message).toBe(`Error: boom ${BLUEBIRD}`);
    expect(String(error!.stack)).toContain(`Error: boom ${BLUEBIRD}`);
    expect(info!.message).toBe(JSON.stringify({ question: BLUEBIRD }));
    expect(warn).toMatchObject({ message: "w", scope: "Scope", params: [{ extra: BLUEBIRD }] });
  });

  it("masks credential keys of logged objects and survives cycles (FR-038)", () => {
    const logger = new TelemetryNestLogger();
    const cyclic: Record<string, unknown> = { cookie: "sid=nest-cookie", question: BLUEBIRD };
    cyclic.self = cyclic;
    logger.log(cyclic, "Scope");
    const [entry] = logged();
    expect(entry!.message).toContain(BLUEBIRD);
    expect(entry!.message).not.toContain("nest-cookie");
  });
});

describe("resolveError in content mode full (R5, R11)", () => {
  it("logs 4xx rejections with full detail", () => {
    resolveError(new AppError("NotFound", 404, `Notebook ${BLUEBIRD} not found`), "req-1");
    resolveError(new HttpException("Nope", HttpStatus.METHOD_NOT_ALLOWED), "req-2");
    const [appError, httpError] = logged();
    expect(appError).toMatchObject({
      severity: "INFO",
      message: `http.request rejected: AppError: Notebook ${BLUEBIRD} not found`,
      request_id: "req-1",
      status: 404,
      code: "NotFound",
      error_message: `Notebook ${BLUEBIRD} not found`,
    });
    expect(httpError).toMatchObject({ severity: "INFO", request_id: "req-2", status: 405 });
  });

  it("logs ServiceUnavailable and unexpected errors with message and records them on the request span", () => {
    trace.getTracer("t").startActiveSpan("POST /api/chat", (span) => {
      resolveError(new AppError("ServiceUnavailable", 503, `Vertex down for ${BLUEBIRD}`), "req-3");
      resolveError(new TypeError(`cannot read ${BLUEBIRD}`), "req-4");
      span.end();
    });
    const [unavailable, unexpected] = logged();
    expect(unavailable).toMatchObject({
      severity: "WARNING",
      request_id: "req-3",
      error_message: `Vertex down for ${BLUEBIRD}`,
    });
    expect(unexpected).toMatchObject({
      severity: "ERROR",
      request_id: "req-4",
      error_message: `cannot read ${BLUEBIRD}`,
    });
    const [request] = telemetry.spans();
    const messages = request!.events
      .filter((e) => e.name === "exception")
      .map((e) => e.attributes?.["exception.message"]);
    expect(messages).toEqual([`Vertex down for ${BLUEBIRD}`, `cannot read ${BLUEBIRD}`]);
  });
});
