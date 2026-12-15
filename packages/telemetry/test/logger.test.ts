import { trace } from "@opentelemetry/api";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { setProcessTraceparent, writeLogEntry } from "../src/logger.ts";
import { shutdownTelemetry, startTelemetry } from "../src/sdk.ts";

/**
 * [021-observability-telemetry] T022 — the structured logger (FR-006, NFR-OBS-01, NFR-SEC-01), checked against a Zod
 * mirror of `contracts/log-entry.schema.json`.
 */

const KEY = /^[a-z][a-z0-9_.]*$/;
const Primitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const LogEntry = z
  .object({
    severity: z.enum(["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]),
    message: z.string().max(500),
    "logging.googleapis.com/trace": z
      .string()
      .regex(/^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/traces\/[0-9a-f]{32}$/)
      .optional(),
    "logging.googleapis.com/spanId": z
      .string()
      .regex(/^[0-9a-f]{16}$/)
      .optional(),
    "logging.googleapis.com/trace_sampled": z.boolean().optional(),
    "logging.googleapis.com/sourceLocation": z
      .strictObject({
        file: z.string().regex(/^(apps|packages|scripts)\/[^ ]+\.(ts|mjs)$/),
        line: z.string().regex(/^[0-9]+$/),
        function: z.string().optional(),
      })
      .optional(),
  })
  .catchall(z.unknown())
  .superRefine((entry, ctx) => {
    for (const [key, value] of Object.entries(entry)) {
      if (KEY.test(key) && !Primitive.safeParse(value).success) {
        ctx.addIssue({ code: "custom", message: `${key} is not a primitive`, path: [key] });
      }
    }
  });

interface Line {
  stream: "stdout" | "stderr";
  entry: z.infer<typeof LogEntry>;
}
let lines: Line[] = [];

function capture(stream: "stdout" | "stderr") {
  return vi.spyOn(process[stream], "write").mockImplementation((chunk) => {
    for (const raw of String(chunk).split("\n").filter(Boolean)) {
      lines.push({ stream, entry: LogEntry.parse(JSON.parse(raw)) });
    }
    return true;
  });
}

beforeEach(() => {
  lines = [];
  capture("stdout");
  capture("stderr");
  vi.stubEnv("GCP_PROJECT_ID", "everlast-test");
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setProcessTraceparent(undefined);
  await shutdownTelemetry();
});

describe("writeLogEntry", () => {
  it("writes one schema-valid JSON object per line and caps the message at 500 characters", () => {
    writeLogEntry("INFO", "x".repeat(600));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.entry.message).toHaveLength(500);
  });

  it("routes ERROR and CRITICAL to stderr and every other severity to stdout", () => {
    for (const severity of ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] as const) {
      writeLogEntry(severity, severity);
    }
    expect(lines.map((l) => `${l.entry.severity}:${l.stream}`)).toEqual([
      "DEBUG:stdout",
      "INFO:stdout",
      "WARNING:stdout",
      "ERROR:stderr",
      "CRITICAL:stderr",
    ]);
  });

  it("adds the trace fields of the active span", () => {
    startTelemetry({ serviceName: "log", env: {}, spanExporter: new InMemorySpanExporter() });
    trace.getTracer("t").startActiveSpan("op", (span) => {
      writeLogEntry("WARNING", "inside");
      const { traceId, spanId } = span.spanContext();
      span.end();
      expect(lines[0]!.entry).toMatchObject({
        "logging.googleapis.com/trace": `projects/everlast-test/traces/${traceId}`,
        "logging.googleapis.com/spanId": spanId,
        "logging.googleapis.com/trace_sampled": true,
      });
    });
  });

  it("omits trace fields outside a span", () => {
    writeLogEntry("INFO", "no span");
    expect(lines[0]!.entry).not.toHaveProperty("logging.googleapis.com/trace");
    expect(lines[0]!.entry).not.toHaveProperty("logging.googleapis.com/spanId");
  });

  it("records the caller's repository-relative source location", () => {
    function callerOfLogger() {
      writeLogEntry("INFO", "located");
    }
    callerOfLogger();
    expect(lines[0]!.entry["logging.googleapis.com/sourceLocation"]).toMatchObject({
      file: "packages/telemetry/test/logger.test.ts",
      function: "callerOfLogger",
    });
  });

  it("keeps primitive context values only and never lets context override reserved fields", () => {
    writeLogEntry("INFO", "ctx", {
      notebook_id: "n-1",
      count: 3,
      ok: true,
      missing: null,
      nested: { secret: "SECRET-NESTED" },
      list: ["SECRET-LIST"] as never,
      fn: () => "x",
      severity: "DEBUG",
      message: "SECRET-OVERRIDE",
      "logging.googleapis.com/trace": `projects/evil-project/traces/${"0".repeat(32)}`,
    });
    const entry = lines[0]!.entry;
    expect(entry).toMatchObject({ notebook_id: "n-1", count: 3, ok: true, missing: null });
    expect(entry.severity).toBe("INFO");
    expect(entry.message).toBe("ctx");
    expect(JSON.stringify(entry)).not.toMatch(/SECRET|evil-project/);
  });

  it("falls back to a process traceparent (render jobs) when no span is active", () => {
    setProcessTraceparent(`00-${"a".repeat(32)}-${"b".repeat(16)}-01`);
    writeLogEntry("INFO", "render");
    expect(lines[0]!.entry).toMatchObject({
      "logging.googleapis.com/trace": `projects/everlast-test/traces/${"a".repeat(32)}`,
      "logging.googleapis.com/spanId": "b".repeat(16),
      "logging.googleapis.com/trace_sampled": true,
    });
    setProcessTraceparent("not-a-traceparent");
    writeLogEntry("INFO", "invalid");
    expect(lines[1]!.entry).not.toHaveProperty("logging.googleapis.com/trace");
  });
});
