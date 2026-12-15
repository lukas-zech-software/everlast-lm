import "reflect-metadata";
import { Body, Controller, Get, Module, Post } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  AppError,
  ErrorEnvelopeSchema,
  RenameNotebookBodySchema,
  type ErrorEnvelope,
} from "@everlast-lm/contracts";
import { configureHttpApp } from "../src/bootstrap.ts";

/**
 * specs/016 T029 — one error envelope for every failure (FR-007, FR-008, FR-011, NFR-SEC-01, SC-007).
 * HTTP-LOG-01/02 are ported from v4.0-legacy apps/api/test/http-send-error.test.ts (DEV-08: transport only).
 */

@Controller("probe")
class ProbeController {
  @Get("app-error")
  appError(): never {
    throw new AppError("RetryableFailure", 503, "Try again", {
      cause: new Error("Vertex 403 quoting secret source text"),
    });
  }

  @Get("not-found")
  notFound(): never {
    throw new AppError("NotebookNotFound", 404, "Notebook no longer exists");
  }

  @Get("crash")
  crash(): never {
    throw new Error("database password=hunter2 and secret source text");
  }

  @Post("echo")
  echo(@Body({ schema: RenameNotebookBodySchema }) body: { title: string }): { title: string } {
    return body;
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

let app: INestApplication;
let base: string;
/** [021-observability-telemetry] T032: `logFailure` writes through `writeLogEntry` to stdout/stderr. */
let logs: CapturedLogLines;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
  app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
  configureHttpApp(app, { corsOrigin: undefined });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  logs = captureLogLines();
});

afterEach(() => {
  logs.restore();
});

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${base}${path}`, init);
  const text = await res.text();
  return { res, text, body: JSON.parse(text) as unknown };
}

function expectEnvelope(
  result: { res: Response; body: unknown },
  status: number,
  code: string,
): ErrorEnvelope {
  expect(result.res.status).toBe(status);
  expect(result.res.headers.get("content-type")).toMatch(/application\/json/);
  const envelope = ErrorEnvelopeSchema.parse(result.body);
  expect(envelope.error.code).toBe(code);
  expect(result.res.headers.get("x-request-id")).toBe(envelope.request_id);
  return envelope;
}

describe("FR-007: AppError and unknown routes", () => {
  it("maps an AppError to its status and code", async () => {
    expectEnvelope(await call("/probe/not-found"), 404, "NotebookNotFound");
  });

  it("answers unknown routes with 404 NotFound for any method, with or without a token", async () => {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      expectEnvelope(await call("/no/such/route", { method }), 404, "NotFound");
      expectEnvelope(
        await call("/api/unknown", { method, headers: { authorization: "Bearer x" } }),
        404,
        "NotFound",
      );
    }
  });

  it("GET / is a JSON 404, never HTML (FR-011)", async () => {
    const result = await call("/");
    expectEnvelope(result, 404, "NotFound");
    expect(result.text).not.toMatch(/<html|<!DOCTYPE/i);
  });
});

describe("FR-008: validation failures are 422 ValidationFailed with issues", () => {
  const post = (body: string) =>
    call("/probe/echo", { method: "POST", headers: { "content-type": "application/json" }, body });

  it("reports schema issues with path and message", async () => {
    const envelope = expectEnvelope(
      await post(JSON.stringify({ title: 7 })),
      422,
      "ValidationFailed",
    );
    const issues = envelope.error.details?.issues as Array<{ path: unknown[]; message: string }>;
    expect(issues[0]?.path).toEqual(["title"]);
    expect(typeof issues[0]?.message).toBe("string");
  });

  it("rejects unknown fields, whitespace-only and 101-code-point titles", async () => {
    for (const body of [{ title: "ok", extra: 1 }, { title: "   " }, { title: "🔬".repeat(101) }]) {
      expectEnvelope(await post(JSON.stringify(body)), 422, "ValidationFailed");
    }
  });

  it("treats malformed JSON as 422 ValidationFailed", async () => {
    expectEnvelope(await post("{ not json"), 422, "ValidationFailed");
  });

  it("accepts and trims a valid body", async () => {
    const { res, body } = await post(JSON.stringify({ title: "  Fine " }));
    expect(res.status).toBe(201);
    expect(body).toEqual({ title: "Fine" });
  });

  it("rejects a body over 100 KB with 413 PayloadTooLarge", async () => {
    const big = JSON.stringify({ title: "x".repeat(101 * 1024) });
    expectEnvelope(await post(big), 413, "PayloadTooLarge");
  });
});

describe("NFR-SEC-01: failures are logged once without content (HTTP-LOG-01/02)", () => {
  it("HTTP-LOG-01: a 5xx AppError is logged with request_id and cause name, never the cause text", async () => {
    const envelope = expectEnvelope(await call("/probe/app-error"), 503, "RetryableFailure");
    expect(logs.lines()).toHaveLength(1);
    const line = logs.lines()[0] ?? "";
    expect(JSON.parse(line)).toMatchObject({
      request_id: envelope.request_id,
      severity: "WARNING",
      cause_name: "Error",
      cause_message: null,
    });
    expect(line).not.toContain("secret source text");
  });

  it("HTTP-LOG-02: a 4xx AppError is not logged", async () => {
    await call("/probe/not-found");
    await call("/missing");
    expect(logs.lines()).toEqual([]);
  });

  it("an unexpected error is 500 InternalError with a fixed message and one sanitized log line", async () => {
    const result = await call("/probe/crash");
    const envelope = expectEnvelope(result, 500, "InternalError");
    expect(envelope.error.message).toBe("Internal server error");
    expect(result.text).not.toContain("hunter2");
    expect(logs.lines()).toHaveLength(1);
    const line = logs.lines()[0] ?? "";
    expect(JSON.parse(line)).toMatchObject({ request_id: envelope.request_id, severity: "ERROR" });
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("secret source text");
  });
});

describe("FR-007: request IDs", () => {
  it("gives every response, including successes, a fresh X-Request-Id", async () => {
    const a = await call("/missing");
    const b = await call("/missing");
    expect(a.res.headers.get("x-request-id")).not.toBe(b.res.headers.get("x-request-id"));
    const ok = await fetch(`${base}/probe/echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "x" }),
    });
    expect(ok.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });
});
