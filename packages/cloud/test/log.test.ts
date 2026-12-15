import { trace } from "@opentelemetry/api";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { shutdownTelemetry, startTelemetry } from "@everlast-lm/telemetry/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logFailure } from "../src/log.ts";

/**
 * Grill F5, NFR-SEC-01: one structured, cause-bearing line per failure; IDs only in context.
 * [021-observability-telemetry] T024: lines are written through `writeLogEntry` (FR-006): ERROR to stderr, WARNING
 * to stdout, with the caller's source location and, inside a span, the trace fields.
 */
describe("NFR-SEC-01 logFailure", () => {
  let written: Array<{ stream: "stdout" | "stderr"; line: string }> = [];
  const line = (call = 0): Record<string, unknown> =>
    JSON.parse(String(written[call]?.line)) as Record<string, unknown>;

  beforeEach(() => {
    written = [];
    for (const stream of ["stdout", "stderr"] as const) {
      vi.spyOn(process[stream], "write").mockImplementation((chunk) => {
        for (const raw of String(chunk).split("\n").filter(Boolean))
          written.push({ stream, line: raw });
        return true;
      });
    }
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await shutdownTelemetry();
  });

  it("LOG-01 emits one JSON line with scope, context, error name and message", () => {
    logFailure("studio.run", { artifact_id: "a1" }, new TypeError("boom"));
    expect(written).toHaveLength(1);
    expect(line()).toMatchObject({
      severity: "ERROR",
      message: "studio.run failed",
      scope: "studio.run",
      artifact_id: "a1",
      error_name: "TypeError",
      error_message: "boom",
    });
    expect(typeof line().stack).toBe("string");
  });

  it("LOG-02 caps error_message at 500 characters and stack at 2000", () => {
    logFailure("x", {}, new Error("x".repeat(600)));
    expect(String(line().error_message)).toHaveLength(500);
    expect(String(line().stack).length).toBeLessThanOrEqual(2000);
  });

  it("LOG-03 reads upstream_status from status, response.status or a numeric code", () => {
    logFailure("x", {}, Object.assign(new Error("q"), { status: 429 }));
    logFailure("x", {}, Object.assign(new Error("q"), { response: { status: 503 } }));
    logFailure("x", {}, Object.assign(new Error("q"), { code: 14 }));
    logFailure("x", {}, Object.assign(new Error("q"), { code: "ECONNRESET" }));
    expect([0, 1, 2, 3].map((i) => line(i).upstream_status)).toEqual([429, 503, 14, null]);
  });

  it("LOG-04 includes the cause", () => {
    logFailure("x", {}, new Error("outer", { cause: new Error("pg timeout") }));
    expect(line()).toMatchObject({ cause_name: "Error", cause_message: "pg timeout" });
  });

  it("LOG-05 accepts non-Error values", () => {
    logFailure("x", {}, "plain");
    expect(line()).toMatchObject({ error_name: "NonError", error_message: "plain", stack: null });
  });

  it("LOG-06 passes WARNING through", () => {
    logFailure("x", {}, new Error("w"), "WARNING");
    expect(line().severity).toBe("WARNING");
  });

  it("LOG-08 the stack carries frames only, never the message", () => {
    logFailure("x", {}, new Error(`SECRET-DOC-TITLE ${"x".repeat(600)}`));
    expect(String(line().stack)).not.toContain("SECRET-DOC-TITLE");
    expect(String(line().stack)).toMatch(/^\s+at /);
  });

  it("LOG-09 messages: 'none' also drops the cause message", () => {
    logFailure("x", {}, new TypeError("outer", { cause: new Error("quoted content") }), "ERROR", {
      messages: "none",
    });
    expect(line()).toMatchObject({
      error_name: "TypeError",
      error_message: null,
      cause_name: "Error",
      cause_message: null,
    });
  });

  it("LOG-11 a message that imitates stack frames never leaks into the stack", () => {
    const err = new Error("lead\n    at SECRET-FRAME (doc.txt:1:1)\ntail SECRET-TAIL");
    logFailure("x", {}, err, "ERROR", { messages: "none" });
    const stack = String(line().stack);
    expect(stack).not.toContain("SECRET");
    expect(stack).toMatch(/^\s+at /);
  });

  it("LOG-12 a stack whose header does not match the error is dropped", () => {
    const err = new Error("visible");
    err.stack = "Forged: SECRET-HEADER\n    at f (x.ts:1:1)";
    logFailure("x", {}, err);
    expect(line().stack).toBeNull();
  });

  it("LOG-10 messages: 'none' logs names and status only", () => {
    logFailure(
      "x",
      {},
      Object.assign(new Error("Command failed: ffmpeg\nMetadata: title=SECRET"), { status: 1 }),
      "ERROR",
      { messages: "none" },
    );
    expect(line()).toMatchObject({ error_name: "Error", error_message: null, upstream_status: 1 });
    expect(JSON.stringify(line())).not.toContain("SECRET");
  });

  it("LOG-13 writes through writeLogEntry: ERROR to stderr, WARNING to stdout, caller source location", () => {
    function failingCaller() {
      logFailure("x", {}, new Error("e"));
      logFailure("x", {}, new Error("w"), "WARNING");
    }
    failingCaller();
    expect(written.map((w) => w.stream)).toEqual(["stderr", "stdout"]);
    expect(line()["logging.googleapis.com/sourceLocation"]).toMatchObject({
      file: "packages/cloud/test/log.test.ts",
      function: "failingCaller",
    });
  });

  it("LOG-14 inside an active span the line carries that span's trace fields", () => {
    vi.stubEnv("GCP_PROJECT_ID", "everlast-test");
    startTelemetry({ serviceName: "log", env: {}, spanExporter: new InMemorySpanExporter() });
    trace.getTracer("t").startActiveSpan("op", (span) => {
      logFailure("x", { artifact_id: "a1" }, new Error("traced"));
      span.end();
      expect(line()).toMatchObject({
        "logging.googleapis.com/trace": `projects/everlast-test/traces/${span.spanContext().traceId}`,
        "logging.googleapis.com/spanId": span.spanContext().spanId,
        "logging.googleapis.com/trace_sampled": true,
      });
    });
    logFailure("x", {}, new Error("untraced"));
    expect(line(1)).not.toHaveProperty("logging.googleapis.com/trace");
  });

  it("LOG-07 context cannot override reserved fields", () => {
    logFailure("x", { severity: "INFO", scope: "evil" }, new Error("r"));
    expect(line()).toMatchObject({ severity: "ERROR", scope: "x" });
  });
});
