import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createInMemoryTelemetry, kindOf } from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T028 — the worker exports before it answers and shuts telemetry down on SIGTERM
 * (FR-002, FR-008, FR-019, FR-034, research R3, NFR-OBS-01). Real PostgreSQL and HTTP server; the flush and
 * shutdown functions are wrapped (not replaced) so their call order is observable.
 */

const events = vi.hoisted(() => [] as string[]);
vi.mock(import("@everlast-lm/telemetry/sdk"), async (original) => {
  const sdk = await original();
  return {
    ...sdk,
    forceFlushTelemetry: vi.fn(async (timeoutMs?: number) => {
      events.push("flush:start");
      await sdk.forceFlushTelemetry(timeoutMs);
      events.push("flush:done");
    }),
    shutdownTelemetry: vi.fn(async (timeoutMs?: number) => {
      events.push(`shutdown:start:${timeoutMs ?? "default"}`);
      await sdk.shutdownTelemetry(timeoutMs);
      events.push("shutdown:done");
    }),
  };
});

const telemetry = await createInMemoryTelemetry({ serviceName: "everlast-worker" });
const { createWorkerHarness, FixtureOcr } = await import("./support.ts");
const { startWorker } = await import("../src/server.ts");
type Started = Awaited<ReturnType<typeof startWorker>>;

let h: Awaited<ReturnType<typeof createWorkerHarness>>;
let started: Started;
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

describe("worker telemetry lifecycle", () => {
  it("creates a SERVER span for POST /tasks/drain and flushes before responding", async () => {
    await telemetry.reset();
    events.length = 0;
    const res = await fetch(`${baseUrl}/tasks/drain`, {
      method: "POST",
      headers: { "x-everlast-dev-worker": "1" },
    });
    events.push("response");
    expect(res.status).toBe(200);
    expect(events).toEqual(["flush:start", "flush:done", "response"]);
    const server = telemetry.spans().filter((s) => kindOf(s) === "SERVER");
    expect(server).toHaveLength(1);
    expect(server[0]!.attributes).toMatchObject({ "http.request.method": "POST" });
  });

  it("creates no span for /healthz", async () => {
    await telemetry.reset();
    expect((await fetch(`${baseUrl}/healthz`)).status).toBe(200);
    expect(telemetry.spans().filter((s) => kindOf(s) === "SERVER")).toHaveLength(0);
  });

  it("on SIGTERM stops polling, awaits shutdownTelemetry() for at most 5 s and exits 0", async () => {
    events.length = 0;
    const exit = vi.spyOn(process, "exit").mockImplementation(((code: number | string = 0) => {
      events.push(`exit:${code}`);
    }) as typeof process.exit);
    try {
      process.emit("SIGTERM");
      await vi.waitFor(() => expect(events).toContain("exit:0"), { timeout: 6000 });
      expect(events).toEqual(["shutdown:start:5000", "shutdown:done", "exit:0"]);
      expect(started.server.listening).toBe(false);
    } finally {
      exit.mockRestore();
    }
  });
});
