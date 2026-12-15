import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { createInMemoryTelemetry, type InMemoryTelemetry } from "@everlast-lm/testkit/telemetry";
import { VertexEmbedder, VertexStructuredGenerationClient } from "../src/index.ts";
import { VertexTopicEmojiClient } from "../src/topic-emoji.ts";

/**
 * [021-observability-telemetry] T041 — every direct `@google/genai` call in `packages/cloud` emits one GenAI span with
 * provider, operation, model, the context's feature and the calling code's location, and records its tokens once
 * (FR-014, FR-015, US2 scenario 1, NFR-OBS-02). The Vertex transports are TEST DOUBLES.
 */

let telemetry: InMemoryTelemetry;
beforeAll(async () => {
  telemetry = await createInMemoryTelemetry({ serviceName: "cloud-genai-test" });
});
afterAll(async () => {
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

const USAGE = { promptTokenCount: 120, candidatesTokenCount: 30 };
const THIS_FILE = "packages/cloud/test/genai-telemetry.test.ts";

function onlyGenAiSpan() {
  const spans = telemetry
    .spans()
    .filter((s) => s.attributes["gen_ai.operation.name"] !== undefined);
  expect(spans).toHaveLength(1);
  return spans[0]!;
}

async function tokenKinds(feature: string) {
  return (await telemetry.metricPoints())
    .filter(
      (p) =>
        p.name === "everlast.genai.token.usage" && p.attributes["everlast.feature"] === feature,
    )
    .map((p) => [p.attributes["everlast.token.kind"], p.value]);
}

describe("GenAI spans of the shared Vertex clients (FR-014)", () => {
  it("structured generation: generate_content span with finish reason, feature, code location and tokens", async () => {
    const client = new VertexStructuredGenerationClient({
      project: "p",
      createClient: () => ({
        models: {
          generateContent: () =>
            Promise.resolve({
              text: JSON.stringify({ ok: 1 }),
              usageMetadata: USAGE,
              candidates: [{ finishReason: "STOP" }],
            }),
        },
      }),
    });
    const schema = { safeParse: (v: unknown) => ({ success: true as const, data: v }) };
    await runWithTelemetryContext({ feature: "source_guide", notebookId: "nb-1" }, () =>
      client.generateStructured({
        contents: { title: "SECRET-TITLE" },
        responseSchema: {},
        schema,
      }),
    );
    const span = onlyGenAiSpan();
    expect(span.attributes).toMatchObject({
      "gen_ai.provider.name": "gcp.vertex_ai",
      "gen_ai.operation.name": "generate_content",
      "gen_ai.request.model": client.model,
      "gen_ai.response.finish_reasons": ["stop"],
      "everlast.feature": "source_guide",
      "everlast.notebook.id": "nb-1",
      "code.file.path": THIS_FILE,
    });
    expect(span.attributes["code.line.number"]).toEqual(expect.any(Number));
    expect(JSON.stringify(span.attributes)).not.toContain("SECRET");
    expect(await tokenKinds("source_guide")).toEqual(
      expect.arrayContaining([
        ["input", 120],
        ["output", 30],
      ]),
    );
  });

  it("embeddings: one embed_content span per batch call with the input tokens", async () => {
    const embedder = new VertexEmbedder({
      model: "gemini-embedding-001",
      client: {
        models: {
          embedContent: () =>
            Promise.resolve({
              embeddings: [
                { values: Array.from({ length: 768 }, () => 0.1), statistics: { tokenCount: 7 } },
              ],
            }),
        },
      } as never,
    });
    await runWithTelemetryContext({ feature: "ingestion" }, () =>
      embedder.embed(["hello world"], "RETRIEVAL_DOCUMENT"),
    );
    const span = onlyGenAiSpan();
    expect(span.attributes).toMatchObject({
      "gen_ai.provider.name": "gcp.vertex_ai",
      "gen_ai.operation.name": "embed_content",
      "gen_ai.request.model": "gemini-embedding-001",
      "gen_ai.usage.input_tokens": 7,
      "everlast.feature": "ingestion",
      "code.file.path": THIS_FILE,
    });
    expect(await tokenKinds("ingestion")).toEqual([["input", 7]]);
  });

  it("topic emoji: generate_content span with the topic_emoji feature", async () => {
    const client = new VertexTopicEmojiClient({
      env: { VERTEX_PROJECT: "p" },
      genai: {
        models: {
          generateContent: () =>
            Promise.resolve({
              text: "🔬",
              usageMetadata: USAGE,
              candidates: [{ finishReason: "STOP" }],
            }),
        },
      },
    });
    await runWithTelemetryContext({ feature: "topic_emoji" }, () =>
      client.selectEmoji({ title: "SECRET-SOURCE-TITLE", mediaType: "application/pdf" }),
    );
    const span = onlyGenAiSpan();
    expect(span.attributes).toMatchObject({
      "gen_ai.operation.name": "generate_content",
      "everlast.feature": "topic_emoji",
      "gen_ai.response.finish_reasons": ["stop"],
    });
    expect(JSON.stringify(span.attributes)).not.toContain("SECRET");
    expect(await tokenKinds("topic_emoji")).toEqual(
      expect.arrayContaining([
        ["input", 120],
        ["output", 30],
      ]),
    );
  });
});
