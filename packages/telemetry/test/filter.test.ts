import { SpanStatusCode, type Tracer } from "@opentelemetry/api";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { afterEach, describe, expect, it } from "vitest";
import { AllowlistSpanExporter } from "../src/filter.ts";

/**
 * [021-observability-telemetry] T009 — the export-time attribute allowlist (NFR-SEC-01, FR-018, FR-030, research R8).
 * Only attributes declared in the Weaver registry leave the process; `TELEMETRY_ATTRIBUTE_FILTER=off` (live-check
 * CI job only) passes everything through so Weaver can report undeclared attributes.
 */

let provider: BasicTracerProvider | undefined;

afterEach(async () => {
  await provider?.shutdown();
  provider = undefined;
});

function setup(env: NodeJS.ProcessEnv = {}): { tracer: Tracer; spans: () => ReadableSpan[] } {
  const inner = new InMemorySpanExporter();
  provider = new BasicTracerProvider({
    resource: resourceFromAttributes({
      "service.name": "everlast-api",
      "host.name": "laptop-of-someone",
      "process.command_args": "node --secret",
    }),
    spanProcessors: [new SimpleSpanProcessor(new AllowlistSpanExporter(inner, { env }))],
  });
  return { tracer: provider.getTracer("filter-test"), spans: () => inner.getFinishedSpans() };
}

const STACK = [
  "Error: prompt text leaked: tell me about Project Bluebird",
  "    at generate (file:///app/apps/api/src/chat/model.ts:10:5)",
  "    at async run (file:///app/apps/api/src/chat/chat.service.ts:20:7)",
].join("\n");

describe("AllowlistSpanExporter", () => {
  it("drops undeclared span, event and resource attributes and keeps declared ones", () => {
    const { tracer, spans } = setup();
    const span = tracer.startSpan("GET /api/notebooks/:id", {
      attributes: {
        "http.request.method": "GET",
        "http.route": "/api/notebooks/:id",
        "notebook.title": "Secret plans",
        "everlast.feature": "chat",
      },
    });
    span.addEvent("custom", { "everlast.feature": "chat", "note.text": "my note" });
    span.end();
    const [exported] = spans();
    expect(exported!.attributes).toEqual({
      "http.request.method": "GET",
      "http.route": "/api/notebooks/:id",
      "everlast.feature": "chat",
    });
    expect(exported!.events[0]!.attributes).toEqual({});
    expect(exported!.resource.attributes).toEqual({ "service.name": "everlast-api" });
  });

  it("drops exception.message and keeps only the frame lines of exception.stacktrace", () => {
    const { tracer, spans } = setup();
    const span = tracer.startSpan("op");
    span.addEvent("exception", {
      "exception.type": "Error",
      "exception.message": "prompt text leaked: tell me about Project Bluebird",
      "exception.stacktrace": STACK,
    });
    span.setStatus({ code: SpanStatusCode.ERROR, message: "prompt text leaked" });
    span.end();
    const [exported] = spans();
    const event = exported!.events[0]!;
    expect(event.attributes).toEqual({
      "exception.type": "Error",
      "exception.stacktrace": STACK.split("\n").slice(1).join("\n"),
    });
    expect(exported!.status).toEqual({ code: SpanStatusCode.ERROR });
  });

  it("removes URLs, query text and GenAI message content", () => {
    const { tracer, spans } = setup();
    const span = tracer.startSpan("GET", {
      attributes: {
        "url.full": "https://example.org/secret?q=1",
        "url.path": "/secret",
        "url.query": "q=1",
        "db.query.text": "SELECT 'secret'",
        "gen_ai.input.messages": '[{"role":"user"}]',
        "gen_ai.output.messages": "[]",
        "gen_ai.tool.call.arguments": "{}",
        "gen_ai.tool.call.result": "{}",
        "gen_ai.request.model": "gemini-3-flash",
      },
    });
    span.end();
    expect(spans()[0]!.attributes).toEqual({ "gen_ai.request.model": "gemini-3-flash" });
  });

  it("keeps server.address only for *.googleapis.com hosts (FR-018)", () => {
    const { tracer, spans } = setup();
    tracer
      .startSpan("google", { attributes: { "server.address": "storage.googleapis.com" } })
      .end();
    tracer.startSpan("web", { attributes: { "server.address": "example.org" } }).end();
    tracer
      .startSpan("spoof", { attributes: { "server.address": "googleapis.com.evil.test" } })
      .end();
    const [google, web, spoof] = spans();
    expect(google!.attributes).toEqual({ "server.address": "storage.googleapis.com" });
    expect(web!.attributes).toEqual({});
    expect(spoof!.attributes).toEqual({});
  });

  it("TELEMETRY_ATTRIBUTE_FILTER=off passes every attribute through (live-check only)", () => {
    const { tracer, spans } = setup({ TELEMETRY_ATTRIBUTE_FILTER: "off" });
    tracer
      .startSpan("op", { attributes: { "notebook.title": "x", "url.full": "https://x" } })
      .end();
    expect(spans()[0]!.attributes).toEqual({ "notebook.title": "x", "url.full": "https://x" });
    expect(spans()[0]!.resource.attributes["host.name"]).toBe("laptop-of-someone");
  });
});
