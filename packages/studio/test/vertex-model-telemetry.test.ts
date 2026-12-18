import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createInMemoryTelemetry, type InMemoryTelemetry } from "@everlast-lm/testkit/telemetry";
import { VertexReportModel } from "../src/reports/vertex-model.ts";

/**
 * [021-observability-telemetry] T042 — Studio report generation emits GenAI spans attributed to the `report` feature,
 * and a 429 is an ERROR span without tokens (FR-014, FR-017, US2 scenario 3, NFR-OBS-02). The Vertex transport is a
 * TEST DOUBLE.
 */

let telemetry: InMemoryTelemetry;
beforeAll(async () => {
  telemetry = await createInMemoryTelemetry({ serviceName: "studio-genai-test" });
});
afterAll(async () => {
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

const FINDINGS = { findings: [] };

function model(generateContent: () => Promise<unknown>) {
  return VertexReportModel.fromFactory(
    "p",
    () =>
      ({
        models: { generateContent, countTokens: () => Promise.resolve({ totalTokens: 10 }) },
      }) as never,
    {
      retryDelaysMs: [],
    },
  );
}

const request = {
  subtype: "briefing_doc",
  signal: new AbortController().signal,
  chunks: [
    { chunk_id: "11111111-1111-4111-8111-111111111111", text: "The treaty was signed in 1648." },
  ],
} as never;

describe("Studio report model telemetry (FR-014, FR-017)", () => {
  it("emits a generate_content span with feature report and records its tokens", async () => {
    const m = model(() =>
      Promise.resolve({
        text: JSON.stringify(FINDINGS),
        usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 40 },
        candidates: [{ finishReason: "STOP" }],
      }),
    );
    await m.extract(request).catch(() => undefined);
    const spans = telemetry
      .spans()
      .filter((s) => s.attributes["gen_ai.operation.name"] === "generate_content");
    expect(spans.length).toBeGreaterThanOrEqual(1);
    expect(spans[0]!.attributes).toMatchObject({
      "everlast.feature": "report",
      "gen_ai.provider.name": "gcp.vertex_ai",
    });
    const points = (await telemetry.metricPoints()).filter(
      (p) =>
        p.name === "everlast.genai.token.usage" && p.attributes["everlast.feature"] === "report",
    );
    expect(points.map((p) => p.attributes["everlast.token.kind"])).toEqual(
      expect.arrayContaining(["input", "output"]),
    );
  });

  it("marks a 429 as an ERROR span with error.type 429 and records no tokens", async () => {
    const m = model(() =>
      Promise.reject(Object.assign(new Error("Resource exhausted"), { status: 429 })),
    );
    await expect(m.extract(request)).rejects.toThrow();
    const spans = telemetry
      .spans()
      .filter((s) => s.attributes["gen_ai.operation.name"] === "generate_content");
    expect(spans.length).toBeGreaterThanOrEqual(1);
    for (const span of spans) {
      expect(span.status.code).toBe(2);
      expect(span.attributes["error.type"]).toBe("429");
      expect(span.attributes["everlast.feature"]).toBe("report");
    }
    expect(
      (await telemetry.metricPoints()).filter((p) => p.name === "everlast.genai.token.usage"),
    ).toEqual([]);
  });
});
