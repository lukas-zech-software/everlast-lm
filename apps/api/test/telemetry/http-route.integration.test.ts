import { randomUUID } from "node:crypto";
import { connect } from "node:net";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T049 — API server spans carry the route template (never the raw path), `unmatched`
 * for unknown paths, no identity on rejected requests, end with the SSE stream, and continue an inbound W3C trace
 * (US3 scenarios 1–2, FR-002, FR-020, FR-021, NFR-OBS-03). The model is a TEST DOUBLE (ADK transport stubbed).
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "api" });
// Everything that loads `pg`, `express` or the app is imported after the SDK started (research R5).
const { HashingTestEmbedder, LocalObjectStorage } = await import("@everlast-lm/cloud");
const { seedReadySource } = await import("@everlast-lm/db/testing");
const { AdkGroundedModel } = await import("../../src/chat/model.ts");
const { readJson } = await import("../support.ts");
const { ScriptedSandbox, startCodeExecutionApi } = await import("../code-execution-support.ts");

type TestApi = Awaited<ReturnType<typeof startCodeExecutionApi>>;

let release: (() => void) | undefined;
const model = new AdkGroundedModel({
  project: "everlast-test",
  location: "europe-west4",
  model: "gemini-2.5-flash",
  codeExecution: true,
});
vi.spyOn(model.llm, "generateContentAsync").mockImplementation(async function* () {
  // The test releases the model once it has seen the stream open.
  await new Promise<void>((resolve) => {
    release = resolve;
  });
  yield {
    content: {
      role: "model",
      parts: [
        { text: JSON.stringify({ status: "not_in_sources", missing_topic: "x", sentences: [] }) },
      ],
    },
    finishReason: "STOP",
    turnComplete: true,
  } as never;
});

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
let api: TestApi;

beforeAll(async () => {
  const storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-http-route-")),
    publicBaseUrl: "http://127.0.0.1",
  });
  api = await startCodeExecutionApi({ model, embedder, storage, sandbox: new ScriptedSandbox() });
});
afterAll(async () => {
  await (api as TestApi | undefined)?.close();
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const serverSpans = (): ReadableSpan[] => telemetry.spans().filter((s) => kindOf(s) === "SERVER");

async function createNotebook(as: string): Promise<string> {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  return (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
}

describe("API route templates (FR-020, FR-021)", () => {
  it("gives two notebook-detail requests the same route template and span name", async () => {
    const first = await createNotebook("route01");
    const second = await createNotebook("route01");
    await telemetry.reset();
    for (const id of [first, second]) {
      expect((await api.fetch(`/api/notebooks/${id}`, { as: "route01" })).status).toBe(200);
    }
    const spans = serverSpans();
    expect(spans).toHaveLength(2);
    for (const span of spans) {
      expect(span.attributes["http.route"]).toBe("/api/notebooks/:notebookId");
      expect(span.name).toBe("GET /api/notebooks/:notebookId");
      expect(JSON.stringify(span.attributes)).not.toMatch(UUID);
    }
  });

  it("records an unknown path as `unmatched` with status 404", async () => {
    const res = await api.fetch(`/api/no-such-route/${randomUUID()}`, { as: "route02" });
    expect(res.status).toBe(404);
    const [span] = serverSpans();
    expect(span?.attributes["http.route"]).toBe("unmatched");
    expect(span?.attributes["http.response.status_code"]).toBe(404);
    expect(span?.name).toBe("GET");
    expect(JSON.stringify(span?.attributes)).not.toContain("no-such-route");
  });

  it("records a rejected authentication with its status and no identity", async () => {
    const res = await api.fetch("/api/notebooks", {
      headers: { authorization: "Bearer not-a-token" },
    });
    expect([401, 403]).toContain(res.status);
    const [span] = serverSpans();
    expect(span?.attributes["http.response.status_code"]).toBe(res.status);
    expect(span?.attributes["http.route"]).toBe("/api/notebooks");
    expect(
      Object.keys(span?.attributes ?? {}).filter((k) => /user|enduser|session/.test(k)),
    ).toEqual([]);
  });

  it("ends the SSE chat server span when the stream ends", async () => {
    const as = "route03";
    const notebookId = await createNotebook(as);
    const owner = (
      await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
        `local:${as}`,
      ])
    ).rows[0]!.id;
    const source = await seedReadySource(api.db.pool, owner, notebookId, {
      pages: ["The deployment uses Cloud Run in europe-west4."],
      embed: (t: string[]) => embedder.embed(t),
    });
    await telemetry.reset();
    release = undefined;
    const res = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
      method: "POST",
      as,
      json: {
        message: "Where is it deployed?",
        active_source_ids: [source.sourceId],
        request_id: randomUUID(),
      },
    });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    // Headers are out, the model has not answered: the server span is still open.
    await vi.waitFor(() => expect(release).toBeDefined());
    const route = "/api/notebooks/:notebookId/chat/turns";
    expect(serverSpans().filter((s) => s.attributes["http.route"] === route)).toEqual([]);
    release!();
    await res.text();
    await vi.waitFor(() =>
      expect(serverSpans().filter((s) => s.attributes["http.route"] === route)).toHaveLength(1),
    );
  });

  it("continues the trace of an inbound sampled traceparent (FR-002)", async () => {
    const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
    const parentId = "00f067aa0ba902b7";
    // A raw socket: the instrumented `fetch` would replace the header with its own client span's context.
    const { hostname, port } = new URL(api.baseUrl);
    await new Promise<void>((resolve, reject) => {
      const socket = connect(Number(port), hostname, () => {
        socket.end(
          [
            "GET /api/notebooks HTTP/1.1",
            `Host: ${hostname}:${port}`,
            `Authorization: Bearer ${api.token("route04")}`,
            `traceparent: 00-${traceId}-${parentId}-01`,
            "Connection: close",
            "",
            "",
          ].join("\r\n"),
        );
      });
      socket.on("data", () => undefined);
      socket.on("end", resolve);
      socket.on("error", reject);
    });
    await vi.waitFor(() => expect(serverSpans()).toHaveLength(1));
    const [span] = serverSpans();
    expect(span?.spanContext().traceId).toBe(traceId);
    expect(span?.parentSpanContext?.spanId).toBe(parentId);
  });
});
