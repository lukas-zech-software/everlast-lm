import { metrics, trace } from "@opentelemetry/api";
import { afterEach, describe, expect, it } from "vitest";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type InMemoryTelemetry,
} from "../src/telemetry.ts";

/**
 * [021-observability-telemetry] T019 — the in-process telemetry harness (NFR-OBS-01..04, CC-02): the real SDK pipeline,
 * export filter included, with in-memory exporters; plus stdout line capture.
 */

let telemetry: InMemoryTelemetry | undefined;

afterEach(async () => {
  await telemetry?.stop();
  telemetry = undefined;
});

describe("createInMemoryTelemetry", () => {
  it("returns spans after the attribute allowlist", async () => {
    telemetry = await createInMemoryTelemetry({ serviceName: "harness" });
    trace
      .getTracer("t")
      .startSpan("op", { attributes: { "everlast.feature": "chat", "notebook.title": "secret" } })
      .end();
    const [span] = telemetry.spans();
    expect(span!.attributes).toEqual({ "everlast.feature": "chat" });
    expect(span!.resource.attributes["service.name"]).toBe("harness");
  });

  it("collects metric points on demand and forgets them on reset", async () => {
    telemetry = await createInMemoryTelemetry();
    const counter = metrics
      .getMeter("t")
      .createCounter("everlast.notebook.actions", { unit: "{action}" });
    counter.add(1, { "everlast.action": "chat.turn" });
    counter.add(1, { "everlast.action": "chat.turn" });
    const points = await telemetry.metricPoints();
    expect(points).toEqual([
      expect.objectContaining({
        name: "everlast.notebook.actions",
        unit: "{action}",
        kind: "sum",
        value: 2,
        attributes: { "everlast.action": "chat.turn" },
      }),
    ]);
    await telemetry.reset();
    expect(await telemetry.metricPoints()).toEqual([]);
    trace.getTracer("t").startSpan("after-reset").end();
    expect(telemetry.spans().map((s) => s.name)).toEqual(["after-reset"]);
  });
});

describe("captureLogLines", () => {
  it("captures complete stdout and stderr lines in order and parses the JSON ones", () => {
    const capture = captureLogLines();
    try {
      process.stdout.write('{"severity":"INFO","mess');
      process.stdout.write('age":"a"}\nplain text\n');
      process.stderr.write('{"severity":"ERROR","message":"b"}\n');
      process.stdout.write("partial");
    } finally {
      capture.restore();
    }
    expect(capture.lines()).toEqual([
      '{"severity":"INFO","message":"a"}',
      "plain text",
      '{"severity":"ERROR","message":"b"}',
    ]);
    expect(capture.records().map((r) => r.stream)).toEqual(["stdout", "stdout", "stderr"]);
    expect(capture.entries()).toEqual([
      { severity: "INFO", message: "a" },
      { severity: "ERROR", message: "b" },
    ]);
  });
});
