import { randomUUID } from "node:crypto";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T026 — trace context crosses the job outbox (US1 scenario 3, FR-003, research R10,
 * SC-001, NFR-OBS-01): `enqueueJob` stores the active span's `traceparent`, the worker continues it in a
 * `job {kind}` CONSUMER span, an invalid value starts a new root, and the render job receives `TRACEPARENT`.
 * Real PostgreSQL; the render job API and storage are TEST DOUBLES.
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "everlast-worker" });
const { getTracer } = await import("@everlast-lm/telemetry");
const { acceptReceivedSource, enqueueJob, reserveSources } = await import("@everlast-lm/db");
const { createWorkerHarness, FixtureOcr } = await import("./support.ts");
const { drainJobs } = await import("../src/jobs.ts");
const { ingestHandler } = await import("../src/server.ts");
const { CloudRunJobRenderer } = await import("../src/ingestion/render-client.ts");
type WorkerHarness = Awaited<ReturnType<typeof createWorkerHarness>>;

const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;
let h: WorkerHarness;

beforeAll(async () => {
  h = await createWorkerHarness();
});
afterAll(async () => {
  await h.close();
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

/** Runs `fn` inside a fresh root span and returns the span's IDs. */
async function inSpan<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; traceId: string; spanId: string }> {
  return getTracer().startActiveSpan("origin", async (span) => {
    try {
      const result = await fn();
      return { result, ...span.spanContext() };
    } finally {
      span.end();
    }
  });
}

async function payloadOf(jobId: string): Promise<Record<string, string>> {
  return (
    await h.db.pool.query<{ payload: Record<string, string> }>(
      "SELECT payload FROM jobs WHERE id = $1",
      [jobId],
    )
  ).rows[0]!.payload;
}

async function statusOf(jobId: string): Promise<string> {
  return (
    await h.db.pool.query<{ status: string }>("SELECT status FROM jobs WHERE id = $1", [jobId])
  ).rows[0]!.status;
}

const jobSpans = (kind: string): ReadableSpan[] =>
  telemetry.spans().filter((s) => s.name === `job ${kind}`);

describe("trace context through the job outbox (FR-003)", () => {
  it("stores the active span's traceparent in the payload, and no key outside a span", async () => {
    const inside = await inSpan(() =>
      enqueueJob(h.db.pool, "cleanup", { deletion_id: randomUUID() }),
    );
    const payload = await payloadOf(inside.result);
    expect(payload.traceparent).toMatch(TRACEPARENT);
    expect(payload.traceparent).toContain(inside.traceId);

    const outside = await enqueueJob(h.db.pool, "cleanup", { deletion_id: randomUUID() });
    expect(await payloadOf(outside)).not.toHaveProperty("traceparent");
    await h.db.pool.query("DELETE FROM jobs WHERE kind = 'cleanup'");
  });

  it("continues the originating trace in a `job ingest` CONSUMER span with kind, attempt and notebook", async () => {
    const attemptId = randomUUID();
    const origin = await inSpan(async () => {
      const [admitted] = await reserveSources(
        h.db.pool,
        h.ownerId,
        h.notebookId,
        [{ attempt_id: attemptId, title: "a.txt", media_type: "text/plain", declared_bytes: 64 }],
        { sourceLimit: 300 },
      );
      const source = admitted!.source!;
      const objectName = `notebooks/${h.notebookId}/sources/${source.id}/raw`;
      const written = await h.storage.write(
        objectName,
        Buffer.from("Cloud Run hosts the API.".repeat(2)),
        "text/plain",
      );
      return acceptReceivedSource(h.db.pool, {
        sourceId: source.id,
        attemptId,
        actualBytes: written.size,
        objectName,
        objectGeneration: written.generation,
      });
    });
    expect(origin.result.outcome).toBe("processing");
    await telemetry.reset();

    await drainJobs(h.db.pool, {
      ingest: ingestHandler({
        pool: h.db.pool,
        storage: h.storage,
        embedder: h.embedder,
        ocr: new FixtureOcr(),
      }),
    });

    const [span] = jobSpans("ingest");
    expect(span).toBeDefined();
    expect(kindOf(span!)).toBe("CONSUMER");
    expect(span!.spanContext().traceId).toBe(origin.traceId);
    expect(span!.parentSpanContext?.spanId).toBe(origin.spanId);
    expect(span!.attributes).toMatchObject({
      "everlast.job.kind": "ingest",
      "everlast.job.attempt": 1,
      "everlast.notebook.id": h.notebookId,
    });
  });

  it("starts a new root trace for an invalid traceparent and still runs the job", async () => {
    const jobId = await enqueueJob(h.db.pool, "studio", {
      artifact_id: randomUUID(),
      notebook_id: h.notebookId,
      traceparent: "00-not-a-valid-traceparent-01",
    });
    await drainJobs(h.db.pool, { studio: () => Promise.resolve({ kind: "done" }) });
    const [span] = jobSpans("studio");
    expect(span).toBeDefined();
    expect(span!.parentSpanContext).toBeUndefined();
    expect(await statusOf(jobId)).toBe("Done");
  });

  it("puts a Studio job into the originating trace", async () => {
    const origin = await inSpan(() =>
      enqueueJob(h.db.pool, "studio", { artifact_id: randomUUID(), notebook_id: h.notebookId }),
    );
    await telemetry.reset();
    await drainJobs(h.db.pool, { studio: () => Promise.resolve({ kind: "done" }) });
    const [span] = jobSpans("studio");
    expect(span!.spanContext().traceId).toBe(origin.traceId);
    expect(span!.attributes).toMatchObject({
      "everlast.job.kind": "studio",
      "everlast.notebook.id": h.notebookId,
    });
  });

  it("passes TRACEPARENT to the render job as an environment override", async () => {
    const bodies: unknown[] = [];
    const renderer = new CloudRunJobRenderer({
      projectId: "everlast-test",
      location: "europe-west4",
      jobName: "render",
      storage: { stat: () => Promise.resolve({ generation: "1" }) } as never,
      request: (req: { data?: unknown }) => {
        bodies.push(req.data);
        return Promise.resolve({ done: true });
      },
    });
    const input = { name: `notebooks/${h.notebookId}/sources/s1/raw`, generation: "1" };
    const origin = await inSpan(() => renderer.runToObject("office-to-pdf", input, "docx"));
    await renderer.runToObject("office-to-pdf", input, "docx");
    const envOf = (body: unknown) =>
      (
        body as {
          overrides: { containerOverrides: Array<{ env: Array<{ name: string; value: string }> }> };
        }
      ).overrides.containerOverrides[0]!.env;
    const traced = envOf(bodies[0]).find((e) => e.name === "TRACEPARENT");
    expect(traced?.value).toMatch(TRACEPARENT);
    expect(traced?.value).toContain(origin.traceId);
    expect(envOf(bodies[1]).some((e) => e.name === "TRACEPARENT")).toBe(false);
  });
});
