import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { InMemorySpanExporter, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder, LocalObjectStorage } from "@everlast-lm/cloud";
import { seedReadySource } from "@everlast-lm/db/testing";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";
import { forceFlushTelemetry, shutdownTelemetry, startTelemetry } from "@everlast-lm/telemetry/sdk";

/**
 * [021-observability-telemetry] T029 — a broken telemetry pipeline never changes a request (US1 scenario 4, FR-009,
 * FR-031, SC-003, NFR-OBS-01). Variant A exports to a closed port; variant B adds a span processor that throws in
 * every hook. A copied-text source upload and a chat turn must return the same status and body (IDs and timestamps
 * normalised) as with telemetry off, and export failures are reported at most once per minute. The model is a TEST
 * DOUBLE; PostgreSQL is real.
 */

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const EXPORT_TO_CLOSED_PORT = {
  OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${await closedPort()}`,
  OTEL_EXPORTER_OTLP_PROTOCOL: "http/protobuf",
  OTEL_BSP_SCHEDULE_DELAY: "10",
};
startTelemetry({ serviceName: "everlast-api", env: EXPORT_TO_CLOSED_PORT });

const { readJson, startTestApi } = await import("../support.ts");
type TestApi = Awaited<ReturnType<typeof startTestApi>>;

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const embed = (t: string[]) => embedder.embed(t);
const groundedModel = {
  id: "scripted",
  generate: () =>
    Promise.resolve({ status: "not_in_sources" as const, missing_topic: "x", sentences: [] }),
};
let api: TestApi;
let logs: CapturedLogLines;

beforeAll(async () => {
  const storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-outage-")),
    publicBaseUrl: "http://127.0.0.1",
  });
  api = await startTestApi({ overrides: { embedder, storage, groundedModel } });
});
afterAll(async () => {
  logs.restore();
  await (api as TestApi | undefined)?.close();
  await shutdownTelemetry();
});

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;
const normalise = (text: string) => text.replaceAll(UUID, "<id>").replaceAll(ISO, "<ts>");

/** One copied-text upload and one chat turn for a fresh user; returns status and normalised body of each. */
async function exercise(as: string): Promise<string[]> {
  const created = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const notebookId = (await readJson<{ notebook: { id: string } }>(created)).notebook.id;
  const upload = await api.fetch(`/api/notebooks/${notebookId}/sources/text`, {
    method: "POST",
    as,
    json: { attempt_id: randomUUID(), text: "Meeting notes: ship v1 on Friday." },
  });
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  const ready = await seedReadySource(api.db.pool, owner, notebookId, {
    pages: ["Ship on Friday."],
    embed,
  });
  const chat = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
    method: "POST",
    as,
    json: {
      message: "When do we ship?",
      active_source_ids: [ready.sourceId],
      request_id: randomUUID(),
    },
  });
  return [
    `${upload.status} ${normalise(await upload.text())}`,
    `${chat.status} ${normalise(await chat.text())}`,
  ];
}

const exportWarnings = () =>
  logs
    .entries()
    .filter((e) => e.severity === "WARNING" && e.component === "telemetry" && "error.type" in e);

class ThrowingProcessor implements SpanProcessor {
  onStart(): void {
    throw new Error("processor onStart failed");
  }
  onEnd(): void {
    throw new Error("processor onEnd failed");
  }
  forceFlush(): Promise<void> {
    return Promise.reject(new Error("processor flush failed"));
  }
  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

describe("collector outage (FR-031, SC-003)", () => {
  it("returns the same responses with a closed collector port, a throwing processor and telemetry off", async () => {
    logs = captureLogLines();
    const closedPortRun = [await exercise("outage-a1"), await exercise("outage-a2")];
    await forceFlushTelemetry(2000);
    await expect.poll(() => exportWarnings().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
    expect(exportWarnings()).toHaveLength(1);

    await shutdownTelemetry();
    startTelemetry({
      serviceName: "everlast-api",
      env: {},
      spanExporter: new InMemorySpanExporter(),
      spanProcessors: [new ThrowingProcessor()],
    });
    const throwingRun = await exercise("outage-b");
    await forceFlushTelemetry(2000);

    await shutdownTelemetry();
    const offRun = await exercise("outage-off");

    for (const run of [...closedPortRun, throwingRun]) expect(run).toEqual(offRun);
    expect(offRun[0]).toMatch(/^201 /);
    expect(offRun[1]).toMatch(/^200 /);
  });
});
