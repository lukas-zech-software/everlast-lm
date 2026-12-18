import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  startOtlpJsonReceiver,
  type OtlpJsonReceiver,
  type ReceivedSpan,
} from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T007 — R5 instrumentation spike (NFR-OBS-01, FR-001, FR-004, research R5).
 * Proves that the `--import` preload instruments `node:http`, `pg` and `fetch` (undici) in both runtimes:
 * type-stripped TypeScript (`worker`) and compiled NestJS (`api`), and that the image entry points preload it.
 *
 * Outcome (recorded in research R5): the register specifier is the repository-relative path
 * `./packages/telemetry/src/register.ts` (the bare `@everlast-lm/telemetry/register` does not resolve from the image
 * working directory); span-tree tests run in-process with in-memory exporters, started before the app is imported.
 */

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const REGISTER = "./packages/telemetry/src/register.ts";
const SERVER = 2;
const CLIENT = 3;

let receiver: OtlpJsonReceiver;
let fetchDouble: http.Server;
let fetchDoubleUrl: string;
const children: ChildProcess[] = [];

beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("UNAVAILABLE: TEST_DATABASE_URL is not set (start it with `pnpm db:test:up`).");
  }
  receiver = await startOtlpJsonReceiver();
  fetchDouble = http.createServer((_req, res) => res.end("double"));
  await new Promise<void>((resolve) => fetchDouble.listen(0, "127.0.0.1", resolve));
  fetchDoubleUrl = `http://127.0.0.1:${(fetchDouble.address() as AddressInfo).port}/double`;
});

afterEach(async () => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }
  }
  receiver.reset();
});

afterAll(async () => {
  fetchDouble.close();
  await receiver.close();
});

function telemetryEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint,
    OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
    OTEL_BSP_SCHEDULE_DELAY: "100",
    ...extra,
  };
}

function launch(
  args: string[],
  env: NodeJS.ProcessEnv,
): { child: ChildProcess; output: () => string } {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  return { child, output: () => output };
}

async function waitFor<T>(
  probe: () => T | undefined,
  label: string,
  output: () => string,
): Promise<T> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`${label} timed out:\n${output().slice(-3000)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const inTrace = (spans: ReceivedSpan[], traceId: string) =>
  spans.filter((s) => s.traceId === traceId);

describe("Case A: type-stripped TypeScript (worker runtime)", () => {
  it("one request yields a SERVER span with pg and undici CLIENT children in one trace", async () => {
    const { output } = launch(
      ["--import", REGISTER, "packages/telemetry/test/fixtures/spike-app.ts"],
      telemetryEnv({ SPIKE_FETCH_URL: fetchDoubleUrl, OTEL_SERVICE_NAME: "spike-worker" }),
    );
    const port = await waitFor(() => /"port":(\d+)/.exec(output())?.[1], "spike app start", output);
    const response = await fetch(`http://127.0.0.1:${port}/work`);
    expect(response.status).toBe(200);
    const spans = await receiver.waitForSpans(
      (all) => all.some((s) => s.kind === SERVER && s.scope.includes("instrumentation-http")),
      15_000,
    );
    const server = spans.find((s) => s.kind === SERVER && s.scope.includes("instrumentation-http"));
    expect(server).toBeDefined();
    const trace = inTrace(spans, server!.traceId);
    expect(trace.some((s) => s.kind === CLIENT && s.scope.includes("instrumentation-pg"))).toBe(
      true,
    );
    expect(trace.some((s) => s.kind === CLIENT && s.scope.includes("instrumentation-undici"))).toBe(
      true,
    );
    expect(server!.resource["service.name"]).toBe("spike-worker");
  });

  it("the health probe creates no span (FR-011)", async () => {
    const { output } = launch(
      ["--import", REGISTER, "packages/telemetry/test/fixtures/spike-app.ts"],
      telemetryEnv({ SPIKE_FETCH_URL: fetchDoubleUrl }),
    );
    const port = await waitFor(() => /"port":(\d+)/.exec(output())?.[1], "spike app start", output);
    await fetch(`http://127.0.0.1:${port}/healthz`);
    await fetch(`http://127.0.0.1:${port}/work`);
    const spans = await receiver.waitForSpans((all) => all.some((s) => s.kind === SERVER), 15_000);
    expect(spans.filter((s) => s.kind === SERVER)).toHaveLength(1);
  });

  it("the bare package specifier does not resolve from the image working directory (R5)", async () => {
    const { child, output } = launch(
      ["--import", "@everlast-lm/telemetry/register", "-e", "0"],
      telemetryEnv(),
    );
    const code = await new Promise<number | null>((resolve) => child.once("exit", resolve));
    expect(code).not.toBe(0);
    expect(output()).toContain("ERR_MODULE_NOT_FOUND");
  });
});

describe("Case B: compiled NestJS (api runtime)", () => {
  it("a public request yields a SERVER span with a route template and pg CLIENT children", async () => {
    const testingEntry = join(ROOT, "apps/api/dist/testing/index.js");
    if (!existsSync(testingEntry)) {
      throw new Error(
        "UNAVAILABLE: apps/api/dist is missing; run `pnpm --filter @everlast-lm/api build`.",
      );
    }
    const port = 46_000 + Math.floor(Math.random() * 1000);
    const { output } = launch(
      ["--enable-source-maps", "--import", REGISTER, "scripts/serve-api.mjs"],
      telemetryEnv({
        E2E_API_PORT: String(port),
        E2E_WEB_PORT: "1",
        OTEL_SERVICE_NAME: "spike-api",
      }),
    );
    const base = `http://127.0.0.1:${port}`;
    for (const deadline = Date.now() + 90_000; ;) {
      const ready = await fetch(`${base}/readyz`)
        .then((r) => r.ok)
        .catch(() => false);
      if (ready) break;
      if (Date.now() > deadline)
        throw new Error(`api did not become ready:\n${output().slice(-3000)}`);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    const login = await fetch(`${base}/auth/local/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "spike@example.test" }),
    });
    const { id_token } = (await login.json()) as { id_token: string };
    receiver.reset();
    const notebooks = await fetch(`${base}/api/notebooks`, {
      headers: { authorization: `Bearer ${id_token}` },
    });
    expect(notebooks.status).toBe(200);
    const spans = await receiver.waitForSpans(
      (all) =>
        all.some((s) => s.kind === SERVER && s.attributes["http.route"] === "/api/notebooks"),
      15_000,
    );
    const server = spans.find(
      (s) => s.kind === SERVER && s.attributes["http.route"] === "/api/notebooks",
    )!;
    expect(server.name).toBe("GET /api/notebooks");
    const trace = inTrace(spans, server.traceId);
    expect(trace.some((s) => s.kind === CLIENT && s.scope.includes("instrumentation-pg"))).toBe(
      true,
    );
    expect(server.resource["service.name"]).toBe("spike-api");
  });
});

describe("Case C: in-process (harness mode for span-tree tests)", () => {
  it("starting the SDK before importing pg and node:http instruments both in a Vitest worker", async () => {
    const { forceFlushTelemetry, startTelemetry, shutdownTelemetry } =
      await import("@everlast-lm/telemetry/sdk");
    const { InMemorySpanExporter } = await import("@opentelemetry/sdk-trace-base");
    const exporter = new InMemorySpanExporter();
    startTelemetry({ serviceName: "spike-in-process", spanExporter: exporter });
    const { default: pg } = await import("pg");
    const nodeHttp = await import("node:http");
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    const server = nodeHttp.createServer((_req, res) => {
      void pool.query("SELECT 1").then(() => res.end("ok"));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/work`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      // Read before shutdown: InMemorySpanExporter.shutdown() clears the finished spans.
      await forceFlushTelemetry();
      const spans = exporter.getFinishedSpans();
      const serverSpan = spans.find((s) =>
        s.instrumentationScope.name.includes("instrumentation-http"),
      );
      expect(serverSpan).toBeDefined();
      expect(
        spans.some(
          (s) =>
            s.instrumentationScope.name.includes("instrumentation-pg") &&
            s.spanContext().traceId === serverSpan!.spanContext().traceId,
        ),
      ).toBe(true);
    } finally {
      server.close();
      await pool.end();
      await shutdownTelemetry();
    }
  });
});

describe("Case D: image entry points preload telemetry (FR-001)", () => {
  const cmdOf = (dockerfile: string): string[] => {
    const line = readFileSync(join(ROOT, dockerfile), "utf8")
      .split("\n")
      .find((l) => l.startsWith("CMD "));
    if (!line) throw new Error(`${dockerfile} has no CMD`);
    return JSON.parse(line.slice(4)) as string[];
  };

  it("api: node --enable-source-maps --import <register> apps/api/dist/main.js", () => {
    const cmd = cmdOf("apps/api/Dockerfile");
    expect(cmd).toEqual([
      "node",
      "--enable-source-maps",
      "--import",
      REGISTER,
      "apps/api/dist/main.js",
    ]);
  });

  it("worker: node --import <register> scripts/start.mjs", () => {
    expect(cmdOf("Dockerfile")).toEqual(["node", "--import", REGISTER, "scripts/start.mjs"]);
  });
});
