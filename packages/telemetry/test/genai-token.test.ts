import type { Attributes } from "@opentelemetry/api";
import { DataPointType, MetricReader } from "@opentelemetry/sdk-metrics";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getTracer, runWithTelemetryContext } from "../src/index.ts";
import { geminiEmbeddingUsage, geminiUsage, withGenAiSpan } from "../src/genai.ts";
import { shutdownTelemetry, startTelemetry } from "../src/sdk.ts";

/**
 * [021-observability-telemetry] T040 — token metrics are recorded once per GenAI span, at span end, from the
 * `gen_ai.usage.*` attributes (US2 scenarios 1 and 3, FR-014–FR-017, research R7, NFR-OBS-02). `packages/telemetry`
 * imports no workspace package, so this test wires in-memory exporters itself instead of using the testkit harness.
 */

class PullReader extends MetricReader {
  protected onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected onShutdown(): Promise<void> {
    return Promise.resolve();
  }
}

interface Point {
  name: string;
  attributes: Attributes;
  value?: number;
  sum?: number | undefined;
  count?: number;
}

let spans: InMemorySpanExporter;
let reader: PullReader;
let collected: Point[] = [];

async function collect(): Promise<Point[]> {
  const { resourceMetrics } = await reader.collect();
  for (const scope of resourceMetrics.scopeMetrics) {
    for (const metric of scope.metrics) {
      for (const point of metric.dataPoints) {
        const value = point.value as number | { sum?: number; count: number };
        collected.push(
          metric.dataPointType === DataPointType.HISTOGRAM && typeof value === "object"
            ? {
                name: metric.descriptor.name,
                attributes: point.attributes,
                sum: value.sum,
                count: value.count,
              }
            : {
                name: metric.descriptor.name,
                attributes: point.attributes,
                value: value as number,
              },
        );
      }
    }
  }
  return collected;
}

const telemetry = {
  spans: () => spans.getFinishedSpans(),
  metricPoints: async () => {
    // Cumulative temporality: the latest collection holds the totals.
    collected = [];
    return collect();
  },
};

/** A fresh SDK (shutdown stops the exporter), so cumulative metrics start from zero. */
async function restart(): Promise<void> {
  await shutdownTelemetry();
  spans = new InMemorySpanExporter();
  reader = new PullReader();
  startTelemetry({ serviceName: "token-test", env: {}, spanExporter: spans, metricReader: reader });
}

afterAll(async () => {
  await shutdownTelemetry();
});
beforeEach(restart);

const MODEL = "gemini-2.5-flash";
const RESPONSE = {
  candidates: [{ finishReason: "STOP" }],
  usageMetadata: {
    promptTokenCount: 1200,
    candidatesTokenCount: 300,
    cachedContentTokenCount: 800,
    thoughtsTokenCount: 50,
  },
  text: "SECRET-MODEL-OUTPUT",
};

async function points(name: string) {
  return (await telemetry.metricPoints()).filter((p) => p.name === name);
}

describe("GenAI token recording (FR-014–FR-017)", () => {
  it("records input/output histograms and the four counter kinds for a successful call", async () => {
    await runWithTelemetryContext({ feature: "chat" }, () =>
      withGenAiSpan(
        { operation: "generate_content", model: MODEL },
        () => Promise.resolve(RESPONSE),
        geminiUsage,
      ),
    );
    const [span] = telemetry.spans();
    expect(span!.attributes).toMatchObject({
      "gen_ai.operation.name": "generate_content",
      "gen_ai.provider.name": "gcp.vertex_ai",
      "gen_ai.request.model": MODEL,
      "gen_ai.response.finish_reasons": ["stop"],
      "gen_ai.usage.input_tokens": 1200,
      "gen_ai.usage.output_tokens": 350,
      "everlast.feature": "chat",
    });
    const expected = {
      "everlast.feature": "chat",
      "gen_ai.operation.name": "generate_content",
      "gen_ai.provider.name": "gcp.vertex_ai",
      "gen_ai.request.model": MODEL,
    };
    const input = await points("gen_ai.client.inference.operation.input_tokens");
    const output = await points("gen_ai.client.inference.operation.output_tokens");
    expect(input).toHaveLength(1);
    expect(input[0]).toMatchObject({ attributes: expected, sum: 1200, count: 1 });
    // Output counts candidate plus reasoning tokens, as ADK 2.5 does.
    expect(output[0]).toMatchObject({ attributes: expected, sum: 350, count: 1 });

    const counter = await points("everlast.genai.token.usage");
    const byKind = new Map(counter.map((p) => [p.attributes["everlast.token.kind"], p]));
    expect([...byKind.keys()].sort()).toEqual([
      "cache_read_input",
      "input",
      "output",
      "reasoning_output",
    ]);
    expect(byKind.get("input")).toMatchObject({ value: 1200, attributes: expected });
    expect(byKind.get("output")?.value).toBe(350);
    expect(byKind.get("cache_read_input")?.value).toBe(800);
    expect(byKind.get("reasoning_output")?.value).toBe(50);
    expect(JSON.stringify(await telemetry.metricPoints())).not.toContain("SECRET");
  });

  it("adds notebook and user only when the context has them", async () => {
    await runWithTelemetryContext({ feature: "chat" }, () =>
      withGenAiSpan(
        { operation: "generate_content", model: MODEL },
        () => Promise.resolve(RESPONSE),
        geminiUsage,
      ),
    );
    let counter = await points("everlast.genai.token.usage");
    expect(
      counter.every(
        (p) => !("everlast.notebook.id" in p.attributes) && !("user.id" in p.attributes),
      ),
    ).toBe(true);

    await restart();
    await runWithTelemetryContext({ feature: "report", notebookId: "nb-1", userId: "u-1" }, () =>
      withGenAiSpan(
        { operation: "generate_content", model: MODEL },
        () => Promise.resolve(RESPONSE),
        geminiUsage,
      ),
    );
    counter = await points("everlast.genai.token.usage");
    expect(counter.length).toBe(4);
    for (const p of counter) {
      expect(p.attributes).toMatchObject({
        "everlast.notebook.id": "nb-1",
        "user.id": "u-1",
        "everlast.feature": "report",
      });
    }
    // Histograms stay low-cardinality: no notebook or user.
    for (const p of await points("gen_ai.client.inference.operation.input_tokens")) {
      expect(p.attributes).not.toHaveProperty("everlast.notebook.id");
      expect(p.attributes).not.toHaveProperty("user.id");
    }
  });

  it("records embeddings input tokens on the embeddings histogram only", async () => {
    await runWithTelemetryContext({ feature: "ingestion" }, () =>
      withGenAiSpan(
        { operation: "embed_content", model: "gemini-embedding-001" },
        () =>
          Promise.resolve({
            embeddings: [{ statistics: { tokenCount: 40 } }, { statistics: { tokenCount: 24 } }],
          }),
        geminiEmbeddingUsage,
      ),
    );
    expect((await points("gen_ai.client.embeddings.operation.input_tokens"))[0]).toMatchObject({
      sum: 64,
    });
    expect(await points("gen_ai.client.inference.operation.input_tokens")).toEqual([]);
    expect(
      (await points("everlast.genai.token.usage")).map((p) => p.attributes["everlast.token.kind"]),
    ).toEqual(["input"]);
  });

  it("records nothing for a span without usage attributes", async () => {
    await runWithTelemetryContext({ feature: "chat" }, () =>
      withGenAiSpan(
        { operation: "generate_content", model: MODEL },
        () => Promise.resolve({ text: "x" }),
        geminiUsage,
      ),
    );
    expect(telemetry.spans()).toHaveLength(1);
    expect(await points("everlast.genai.token.usage")).toEqual([]);
    expect(await points("gen_ai.client.inference.operation.input_tokens")).toEqual([]);
  });

  it("marks a 429 as ERROR with error.type 429, records no tokens and rethrows", async () => {
    const rejected = Object.assign(new Error("Resource exhausted: SECRET-QUOTA-DETAIL"), {
      status: 429,
    });
    await expect(
      runWithTelemetryContext({ feature: "chat" }, () =>
        withGenAiSpan(
          { operation: "generate_content", model: MODEL },
          () => Promise.reject(rejected),
          geminiUsage,
        ),
      ),
    ).rejects.toBe(rejected);
    const [span] = telemetry.spans();
    expect(span!.status.code).toBe(2);
    expect(span!.attributes["error.type"]).toBe("429");
    expect(JSON.stringify(span)).not.toContain("SECRET-QUOTA-DETAIL");
    expect(await points("everlast.genai.token.usage")).toEqual([]);
  });

  it("records each span exactly once: an ADK-style inference span and a wrapped call do not double count", async () => {
    await runWithTelemetryContext({ feature: "chat" }, async () => {
      // An ADK inference span (usage set by the library) next to an agent span without usage.
      // The agent span repeats the aggregated usage; it must not be counted again.
      getTracer().startActiveSpan(
        "invoke_agent grounded_chat",
        {
          attributes: { "gen_ai.operation.name": "invoke_agent", "gen_ai.usage.input_tokens": 10 },
        },
        (agent) => {
          const inference = getTracer().startSpan(`generate_content ${MODEL}`, {
            attributes: {
              "gen_ai.operation.name": "generate_content",
              "gen_ai.provider.name": "gcp.vertex_ai",
              "gen_ai.request.model": MODEL,
            },
          });
          inference.setAttributes({
            "gen_ai.usage.input_tokens": 10,
            "gen_ai.usage.output_tokens": 5,
          });
          inference.end();
          agent.end();
        },
      );
      await withGenAiSpan(
        { operation: "generate_content", model: MODEL },
        () => Promise.resolve(RESPONSE),
        geminiUsage,
      );
    });
    const input = (await points("everlast.genai.token.usage")).find(
      (p) => p.attributes["everlast.token.kind"] === "input",
    );
    expect(input?.value).toBe(1210);
    expect((await points("gen_ai.client.inference.operation.input_tokens"))[0]).toMatchObject({
      count: 2,
      sum: 1210,
    });
  });
});
