import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureLogLines,
  createInMemoryTelemetry,
  kindOf,
  type CapturedLogLines,
} from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T025 — one chat turn is one trace (US1 scenarios 1–2, SC-001, SC-004, FR-004, FR-005,
 * FR-006, NFR-OBS-01, NFR-OBS-02). Real API, PostgreSQL and ADK agent; the Gemini transport
 * (`generateContentAsync`) and the sandbox are TEST DOUBLES, so ADK's own agent and inference spans are exercised.
 * The telemetry SDK starts before the API is imported so `http`, `express` and `pg` are instrumented.
 */

const telemetry = await createInMemoryTelemetry({
  serviceName: "everlast-api",
  env: { GCP_PROJECT_ID: "everlast-test" },
});
// Everything that loads `pg`, `express` or the app is imported after the SDK started (research R5).
const { HashingTestEmbedder, LocalObjectStorage } = await import("@everlast-lm/cloud");
const { seedReadySource } = await import("@everlast-lm/db/testing");
const { LATENCY_TABLE_PAGE, POPULATION_STDDEV_QUESTION } =
  await import("@everlast-lm/testkit/code-execution-fixtures");
const { AdkGroundedModel } = await import("../../src/chat/model.ts");
const { readJson } = await import("../support.ts");
const { latencyComputeDraft, ScriptedSandbox, startCodeExecutionApi } =
  await import("../code-execution-support.ts");
type TestApi = Awaited<ReturnType<typeof startCodeExecutionApi>>;

const USAGE = { promptTokenCount: 1200, candidatesTokenCount: 300, totalTokenCount: 1500 };
type Reply = object | Error;
const replies: Reply[] = [];

const model = new AdkGroundedModel({
  project: "everlast-test",
  location: "europe-west4",
  model: "gemini-2.5-flash",
  codeExecution: true,
});
vi.spyOn(model.llm, "generateContentAsync").mockImplementation(async function* () {
  await Promise.resolve();
  const reply = replies.shift() ?? { status: "not_in_sources", sentences: [] };
  if (reply instanceof Error) throw reply;
  yield {
    content: { role: "model", parts: [{ text: JSON.stringify(reply) }] },
    usageMetadata: USAGE,
    finishReason: "STOP",
    turnComplete: true,
  } as never;
});

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const embed = (t: string[]) => embedder.embed(t);
const sandbox = new ScriptedSandbox();
let api: TestApi;
let logs: CapturedLogLines | undefined;

beforeAll(async () => {
  const storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-chat-trace-")),
    publicBaseUrl: "http://127.0.0.1",
  });
  api = await startCodeExecutionApi({ model, embedder, storage, sandbox });
});
afterAll(async () => {
  await (api as TestApi | undefined)?.close();
  await telemetry.stop();
});
beforeEach(async () => {
  replies.length = 0;
  sandbox.reset();
  await telemetry.reset();
});
afterEach(() => logs?.restore());

async function turn(as: string, page = "The deployment uses Cloud Run in europe-west4.") {
  const created = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const notebookId = (await readJson<{ notebook: { id: string } }>(created)).notebook.id;
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  const source = await seedReadySource(api.db.pool, owner, notebookId, { pages: [page], embed });
  const chunks = (
    await api.db.pool.query<{ chunk_id: string; text: string }>(
      "SELECT chunk_id, text FROM chunks WHERE source_id = $1 ORDER BY sequence",
      [source.sourceId],
    )
  ).rows;
  await telemetry.reset();
  return {
    notebookId,
    chunks,
    send: async (message: string) => {
      const res = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
        method: "POST",
        as,
        json: { message, active_source_ids: [source.sourceId], request_id: randomUUID() },
      });
      return { status: res.status, text: await res.text() };
    },
  };
}

const named = (spans: ReadableSpan[], prefix: string) =>
  spans.filter((s) => s.name === prefix || s.name.startsWith(`${prefix} `));
const serverSpan = (spans: ReadableSpan[]) => {
  const server = spans.filter(
    (s) => kindOf(s) === "SERVER" && String(s.attributes["http.route"]).includes("/chat/turns"),
  );
  expect(server).toHaveLength(1);
  return server[0]!;
};

function expectCodeLocation(span: ReadableSpan) {
  expect(String(span.attributes["code.file.path"])).toMatch(/^apps\/api\/src\/chat\/.+\.ts$/);
  expect(span.attributes["code.line.number"]).toEqual(expect.any(Number));
  expect(String(span.attributes["code.function.name"])).not.toBe("");
}

describe("chat turn trace (US1, SC-001)", () => {
  it("holds the server span, ADK agent and inference spans and pg spans in one trace", async () => {
    const t = await turn("trace01");
    replies.push({ status: "not_in_sources", missing_topic: "x", sentences: [] });
    expect((await t.send("Where is it deployed?")).status).toBe(200);
    const spans = telemetry.spans();
    const server = serverSpan(spans);
    const traceId = server.spanContext().traceId;
    const inTrace = spans.filter((s) => s.spanContext().traceId === traceId);
    expect(server.attributes["http.route"]).toBe("/api/notebooks/:notebookId/chat/turns");
    expect(JSON.stringify(server.attributes)).not.toContain(t.notebookId);

    const agents = named(inTrace, "invoke_agent");
    const inference = named(inTrace, "generate_content");
    expect(agents.map((s) => s.attributes["gen_ai.agent.name"])).toContain("grounded_chat");
    expect(inference.length).toBeGreaterThanOrEqual(1);
    expect(inference[0]!.attributes["gen_ai.provider.name"]).toBe("gcp.vertex_ai");
    expect(
      inTrace.filter((s) => s.attributes["db.system.name"] === "postgresql").length,
    ).toBeGreaterThan(0);
    for (const span of [...agents, ...inference]) expectCodeLocation(span);
  });

  it("records chat token usage once per inference call (SC-004)", async () => {
    const t = await turn("trace02");
    replies.push({ status: "not_in_sources", missing_topic: "x", sentences: [] });
    await t.send("Where is it deployed?");
    const points = (await telemetry.metricPoints()).filter(
      (p) => p.name === "everlast.genai.token.usage" && p.attributes["everlast.feature"] === "chat",
    );
    const byKind: Record<string, unknown> = {};
    for (const p of points) byKind[String(p.attributes["everlast.token.kind"])] = p.value;
    expect(byKind).toMatchObject({ input: 1200, output: 300 });
    expect(points.every((p) => p.attributes["everlast.notebook.id"] === t.notebookId)).toBe(true);
  });

  it("writes a warning during the turn with WARNING severity, the turn's trace and span IDs and a .ts location", async () => {
    const t = await turn("trace03");
    replies.push(new Error("upstream 503"));
    logs = captureLogLines();
    await t.send("Where is it deployed?");
    logs.restore();
    const server = serverSpan(telemetry.spans());
    const warning = logs.entries().find((e) => e.severity === "WARNING" && e.scope === "chat.turn");
    expect(warning).toBeDefined();
    expect(warning!["logging.googleapis.com/trace"]).toBe(
      `projects/everlast-test/traces/${server.spanContext().traceId}`,
    );
    expect(warning!["logging.googleapis.com/spanId"]).toMatch(/^[0-9a-f]{16}$/);
    expect(
      telemetry
        .spans()
        .some((s) => s.spanContext().spanId === warning!["logging.googleapis.com/spanId"]),
    ).toBe(true);
    expect((warning!["logging.googleapis.com/sourceLocation"] as { file: string }).file).toMatch(
      /^apps\/api\/src\/.+\.ts$/,
    );
  });

  it("adds the code-correction agent and code_execution token usage to a corrected compute turn (FR-004, SC-004)", async () => {
    const t = await turn("trace04", LATENCY_TABLE_PAGE);
    replies.push(latencyComputeDraft(t.chunks as never, "raise"));
    replies.push({ code: "# FIXTURE:pstdev\nemit('sd', 1)" });
    const { status, text } = await t.send(POPULATION_STDDEV_QUESTION);
    expect(status).toBe(200);
    expect(text).toContain("event: final");
    expect(sandbox.calls).toHaveLength(2);
    const spans = telemetry.spans();
    const traceId = serverSpan(spans).spanContext().traceId;
    const inTrace = spans.filter((s) => s.spanContext().traceId === traceId);
    const agentNames = named(inTrace, "invoke_agent").map((s) => s.attributes["gen_ai.agent.name"]);
    expect(agentNames).toEqual(expect.arrayContaining(["grounded_chat", "code_correction"]));
    const correction = named(inTrace, "invoke_agent").find(
      (s) => s.attributes["gen_ai.agent.name"] === "code_correction",
    )!;
    expectCodeLocation(correction);
    const features = (await telemetry.metricPoints())
      .filter((p) => p.name === "everlast.genai.token.usage")
      .map((p) => p.attributes["everlast.feature"]);
    expect(features).toEqual(expect.arrayContaining(["chat", "code_execution"]));
  });
});
