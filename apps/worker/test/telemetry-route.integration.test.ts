import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T050 — worker server spans carry the route template `/tasks/drain` and `unmatched` for
 * unknown paths, never the raw path (FR-020, FR-021, NFR-OBS-03).
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "everlast-worker" });
// Everything that loads `pg` or `http` servers is imported after the SDK started (research R5).
const { createWorkerHarness, FixtureOcr } = await import("./support.ts");
const { startWorker } = await import("../src/server.ts");

let h: Awaited<ReturnType<typeof createWorkerHarness>>;
let started: Awaited<ReturnType<typeof startWorker>>;
let baseUrl: string;

beforeAll(async () => {
  h = await createWorkerHarness();
  started = await startWorker(
    { PORT: "0", WORKER_POLL_MS: "600000", EVERLAST_DEV_TEST_EMBEDDER: "1" },
    {
      pool: h.db.pool,
      storage: h.storage,
      embedder: h.embedder,
      ocr: new FixtureOcr(),
      handlers: { studio: () => Promise.resolve({ kind: "done" }) },
    },
  );
  baseUrl = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}`;
  await started.worker.drain();
});
afterAll(async () => {
  if (started.server.listening) await new Promise((resolve) => started.server.close(resolve));
  await h.close();
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

const serverSpan = () => {
  const spans = telemetry.spans().filter((s) => kindOf(s) === "SERVER");
  expect(spans).toHaveLength(1);
  return spans[0]!;
};

describe("worker route templates (FR-020, FR-021)", () => {
  it("names the drain route, also when the request is rejected", async () => {
    const ok = await fetch(`${baseUrl}/tasks/drain`, {
      method: "POST",
      headers: { "x-everlast-dev-worker": "1" },
    });
    expect(ok.status).toBe(200);
    expect(serverSpan().attributes).toMatchObject({
      "http.route": "/tasks/drain",
      "http.response.status_code": 200,
    });
    expect(serverSpan().name).toBe("POST /tasks/drain");

    await telemetry.reset();
    const forbidden = await fetch(`${baseUrl}/tasks/drain?x=1`, { method: "POST" });
    expect(forbidden.status).toBe(403);
    expect(serverSpan().attributes["http.route"]).toBe("/tasks/drain");
  });

  it("records an unknown path as `unmatched`", async () => {
    const res = await fetch(`${baseUrl}/secret-probe/12345`);
    expect(res.status).toBe(404);
    const span = serverSpan();
    expect(span.attributes["http.route"]).toBe("unmatched");
    expect(span.name).toBe("GET");
    expect(JSON.stringify(span.attributes)).not.toContain("secret-probe");
  });
});
