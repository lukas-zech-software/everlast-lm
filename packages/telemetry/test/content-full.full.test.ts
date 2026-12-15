import { SpanStatusCode, trace, type Link, type Tracer } from "@opentelemetry/api";
import { ExportResultCode } from "@opentelemetry/core";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type SpanExporter,
} from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FULL_CONTENT_LIMIT,
  fullContentCause,
  recordActiveSpanException,
  TELEMETRY_CONTENT_MODE,
} from "../src/content-mode.ts";
import { AllowlistSpanExporter } from "../src/filter.ts";
import { withGenAiSpan } from "../src/genai.ts";
import { withJobSpan } from "../src/jobs.ts";
import { writeLogEntry } from "../src/logger.ts";
import { shutdownTelemetry, startTelemetry } from "../src/sdk.ts";

/**
 * [021-observability-telemetry] T087 — content mode `full` (DEV-10, D29; FR-036–FR-040). Runs in the `unit-full`
 * project with `EVERLAST_TELEMETRY_CONTENT=full`. Redaction points R1–R4, R7 and R16 of the plan amendment.
 */

const BLUEBIRD = "Project Bluebird";
const STACK = [
  `Error: prompt text: tell me about ${BLUEBIRD}`,
  "    at generate (file:///app/apps/api/src/chat/model.ts:10:5)",
].join("\n");

let lines: string[] = [];
beforeEach(() => {
  lines = [];
  for (const stream of ["stdout", "stderr"] as const) {
    vi.spyOn(process[stream], "write").mockImplementation((chunk) => {
      lines.push(...String(chunk).split("\n").filter(Boolean));
      return true;
    });
  }
});
afterEach(async () => {
  await shutdownTelemetry();
  vi.restoreAllMocks();
});
const entries = () => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

function start(exporter: SpanExporter, env: NodeJS.ProcessEnv = {}): void {
  startTelemetry({ serviceName: "everlast-api", env, spanExporter: exporter });
}

function startInMemory(env: NodeJS.ProcessEnv = {}): InMemorySpanExporter {
  const exporter = new InMemorySpanExporter();
  start(exporter, env);
  return exporter;
}

describe("content mode full", () => {
  it("is read from EVERLAST_TELEMETRY_CONTENT=full", () => {
    expect(TELEMETRY_CONTENT_MODE).toBe("full");
    const err = new Error("x");
    expect(fullContentCause(err)).toEqual({ cause: err });
  });

  it("R1 exports every attribute, the status message, exception messages and link attributes, masked", async () => {
    const inner = new InMemorySpanExporter();
    const provider = new BasicTracerProvider({
      resource: resourceFromAttributes({ "service.name": "everlast-api", "host.name": "laptop" }),
      spanProcessors: [new SimpleSpanProcessor(new AllowlistSpanExporter(inner, { env: {} }))],
    });
    const tracer: Tracer = provider.getTracer("filter-full");
    const link: Link = {
      context: {
        traceId: "0af7651916cd43dd8448eb211c80319c",
        spanId: "b7ad6b7169203331",
        traceFlags: 1,
      },
      attributes: { "link.reason": "retry" },
    };
    const span = tracer.startSpan("GET /api/drive/callback", {
      links: [link],
      attributes: {
        "notebook.title": "Secret plans",
        "url.full": "https://api.example/drive/callback?code=4/0AXsecret&state=s-1",
        "server.address": "example.com",
        "db.query.text": "SELECT * FROM notes WHERE id = $1",
        long: "y".repeat(FULL_CONTENT_LIMIT * 2),
      },
    });
    span.recordException({ name: "Error", message: `boom ${BLUEBIRD}`, stack: STACK });
    span.setStatus({ code: SpanStatusCode.ERROR, message: `failed for ${BLUEBIRD}` });
    span.end();
    const [exported] = inner.getFinishedSpans();
    expect(exported!.attributes).toMatchObject({
      "notebook.title": "Secret plans",
      "server.address": "example.com",
      "db.query.text": "SELECT * FROM notes WHERE id = $1",
    });
    expect(exported!.attributes["url.full"]).toBe(
      "https://api.example/drive/callback?code=[masked]&state=s-1",
    );
    expect(String(exported!.attributes.long).length).toBeLessThanOrEqual(FULL_CONTENT_LIMIT + 64);
    expect(exported!.status).toEqual({
      code: SpanStatusCode.ERROR,
      message: `failed for ${BLUEBIRD}`,
    });
    expect(exported!.events[0]!.attributes).toMatchObject({
      "exception.message": `boom ${BLUEBIRD}`,
      "exception.stacktrace": STACK,
    });
    expect(exported!.links[0]!.attributes).toEqual({ "link.reason": "retry" });
    expect(exported!.resource.attributes["host.name"]).toBe("laptop");
    await provider.shutdown();
  });

  it("R2 sets GenAI capture to SPAN_ONLY, warns once naming DEV-10 and marks the resource", () => {
    const env: NodeJS.ProcessEnv = {};
    const exporter = startInMemory(env);
    expect(env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT).toBe("SPAN_ONLY");
    expect(env.ADK_TELEMETRY_IGNORE_RUN_CONFIG).toBe("true");
    const warnings = entries().filter((e) => e.severity === "WARNING");
    expect(warnings).toHaveLength(1);
    expect(String(warnings[0]!.message)).toContain("DEV-10");
    trace.getTracer("t").startSpan("probe").end();
    expect(exporter.getFinishedSpans()[0]!.resource.attributes).toMatchObject({
      "everlast.telemetry.content_mode": "full",
    });
  });

  it("R3 records the exception, the status message and the GenAI messages on Gemini spans", async () => {
    const exporter = startInMemory();
    await withGenAiSpan(
      {
        operation: "generate_content",
        model: "gemini-test",
        input: { contents: `about ${BLUEBIRD}?` },
      },
      () =>
        Promise.resolve({
          candidates: [
            {
              content: { role: "model", parts: [{ text: "Bluebird answer" }] },
              finishReason: "STOP",
            },
          ],
        }),
    );
    await expect(
      withGenAiSpan({ operation: "generate_content", model: "gemini-test" }, () =>
        Promise.reject(Object.assign(new Error(`quota exceeded for ${BLUEBIRD}`), { status: 429 })),
      ),
    ).rejects.toThrow("quota exceeded");
    const [ok, failed] = exporter.getFinishedSpans();
    expect(String(ok!.attributes["gen_ai.input.messages"])).toContain(BLUEBIRD);
    expect(String(ok!.attributes["gen_ai.output.messages"])).toContain("Bluebird answer");
    expect(failed!.attributes["error.type"]).toBe("429");
    expect(failed!.status.message).toContain(`quota exceeded for ${BLUEBIRD}`);
    const exception = failed!.events.find((e) => e.name === "exception");
    expect(exception?.attributes?.["exception.message"]).toBe(`quota exceeded for ${BLUEBIRD}`);
  });

  it("R4 records the exception and the status message on job spans", async () => {
    const exporter = startInMemory();
    await expect(
      withJobSpan({ kind: "ingest", attempt: 1 }, () =>
        Promise.reject(new Error(`parser failed on ${BLUEBIRD}.docx`)),
      ),
    ).rejects.toThrow("parser failed");
    const [job] = exporter.getFinishedSpans();
    expect(job!.status.message).toContain(`${BLUEBIRD}.docx`);
    expect(job!.events.find((e) => e.name === "exception")?.attributes?.["exception.message"]).toBe(
      `parser failed on ${BLUEBIRD}.docx`,
    );
  });

  it("records an exception on the active span (R5 helper)", () => {
    const exporter = startInMemory();
    trace.getTracer("t").startActiveSpan("request", (span) => {
      recordActiveSpanException(new Error(`request failed for ${BLUEBIRD}`));
      span.end();
    });
    const [request] = exporter.getFinishedSpans();
    expect(
      request!.events.find((e) => e.name === "exception")?.attributes?.["exception.message"],
    ).toBe(`request failed for ${BLUEBIRD}`);
  });

  it("R7 keeps long messages, objects, arrays and any identifier key, and masks credentials", () => {
    const message = `${BLUEBIRD} `.repeat(200);
    writeLogEntry("INFO", message, {
      requestBody: { question: `What about ${BLUEBIRD}?` },
      list: [1, 2, 3],
      Authorization: "Bearer abc.def",
      callback: "https://x/cb?code=zzz-secret&state=ok",
      long: "z".repeat(FULL_CONTENT_LIMIT * 2),
    });
    const [entry] = entries();
    expect(entry!.message).toBe(message);
    expect(entry).toMatchObject({
      requestBody: { question: `What about ${BLUEBIRD}?` },
      list: [1, 2, 3],
      Authorization: "[masked]",
      callback: "https://x/cb?code=[masked]&state=ok",
    });
    expect(String(entry!.long).length).toBeLessThanOrEqual(FULL_CONTENT_LIMIT + 64);
    expect(lines[0]).not.toContain("zzz-secret");
  });

  it("R16 logs the message of a failed telemetry export", () => {
    const failing: SpanExporter = {
      export: (_spans, done) =>
        done({
          code: ExportResultCode.FAILED,
          error: new Error("connect ECONNREFUSED 127.0.0.1:4318"),
        }),
      shutdown: () => Promise.resolve(),
    };
    start(failing);
    lines = [];
    trace.getTracer("t").startSpan("probe").end();
    const warning = entries().find((e) => String(e.message).startsWith("telemetry export failed"));
    expect(warning?.error_message).toBe("connect ECONNREFUSED 127.0.0.1:4318");
  });
});
