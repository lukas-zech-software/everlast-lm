import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createInMemoryTelemetry } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T051 — metric attributes stay low-cardinality (SC-005, FR-032, NFR-OBS-03): after a
 * chat turn, a source upload and notebook usage, no metric attribute value is a UUID except `everlast.notebook.id` and
 * `user.id`, and no metric carries `code.*`, `url.*` or a non-Google `server.address`. The model is a TEST DOUBLE.
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "api" });
// Everything that loads `pg`, `express` or the app is imported after the SDK started (research R5).
const { HashingTestEmbedder, LocalObjectStorage } = await import("@everlast-lm/cloud");
const { seedReadySource } = await import("@everlast-lm/db/testing");
const { AdkGroundedModel } = await import("../../src/chat/model.ts");
const { readJson } = await import("../support.ts");
const { ScriptedSandbox, startCodeExecutionApi } = await import("../code-execution-support.ts");

type TestApi = Awaited<ReturnType<typeof startCodeExecutionApi>>;

const model = new AdkGroundedModel({
  project: "everlast-test",
  location: "europe-west4",
  model: "gemini-2.5-flash",
  codeExecution: true,
});
vi.spyOn(model.llm, "generateContentAsync").mockImplementation(async function* () {
  await Promise.resolve();
  yield {
    content: {
      role: "model",
      parts: [
        { text: JSON.stringify({ status: "not_in_sources", missing_topic: "x", sentences: [] }) },
      ],
    },
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, cachedContentTokenCount: 10 },
    finishReason: "STOP",
    turnComplete: true,
  } as never;
});

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
let api: TestApi;

beforeAll(async () => {
  const storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-cardinality-")),
    publicBaseUrl: "http://127.0.0.1",
  });
  api = await startCodeExecutionApi({ model, embedder, storage, sandbox: new ScriptedSandbox() });
});
afterAll(async () => {
  await (api as TestApi | undefined)?.close();
  await telemetry.stop();
});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const ID_ATTRIBUTES = new Set(["everlast.notebook.id", "user.id"]);

describe("metric cardinality (SC-005, FR-032)", () => {
  it("keeps every metric attribute bounded", async () => {
    const as = "cardinality01";
    const created = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
    const notebookId = (await readJson<{ notebook: { id: string } }>(created)).notebook.id;
    const owner = (
      await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
        `local:${as}`,
      ])
    ).rows[0]!.id;
    const source = await seedReadySource(api.db.pool, owner, notebookId, {
      pages: ["The deployment uses Cloud Run in europe-west4."],
      embed: (t: string[]) => embedder.embed(t),
    });
    // A chat turn (ADK inference and token metrics), a source upload and a few reads.
    const turn = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
      method: "POST",
      as,
      json: {
        message: "Where is it deployed?",
        active_source_ids: [source.sourceId],
        request_id: randomUUID(),
      },
    });
    expect(turn.status).toBe(200);
    await turn.text();
    const form = new FormData();
    form.append(
      "file",
      new Blob(["Plain text source about Cloud Run."], { type: "text/plain" }),
      "notes.txt",
    );
    await api.fetch(`/api/notebooks/${notebookId}/sources`, { method: "POST", as, body: form });
    await api.fetch(`/api/notebooks/${notebookId}`, { as });
    await api.fetch(`/api/notebooks/${randomUUID()}`, { as });

    const points = await telemetry.metricPoints();
    expect(points.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const point of points) {
      for (const [name, value] of Object.entries(point.attributes)) {
        const text = JSON.stringify(value);
        if (UUID.test(text) && !ID_ATTRIBUTES.has(name))
          violations.push(`${point.name}: ${name} is an ID`);
        if (name.startsWith("code.") || name.startsWith("url."))
          violations.push(`${point.name}: ${name}`);
        if (name === "server.address" && !text.endsWith('googleapis.com"')) {
          violations.push(`${point.name}: server.address ${text}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
