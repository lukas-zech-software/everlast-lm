import { describe, expect, it } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import { EMBEDDING_DIMENSIONS, VertexEmbedder } from "../src/embeddings.ts";

/**
 * PR #230 review (FR-GC-01, C-02): a chat question up to 10,000 code points may exceed the embedding input limit.
 * Query embeddings truncate instead of failing the turn; document embeddings never truncate silently.
 */
function fakeClient(configs: Array<Record<string, unknown>>): GoogleGenAI {
  return {
    models: {
      embedContent: (req: { contents: string[]; config: Record<string, unknown> }) => {
        configs.push(req.config);
        return Promise.resolve({
          embeddings: req.contents.map(() => ({
            values: Array.from({ length: EMBEDDING_DIMENSIONS }, () => 1),
          })),
        });
      },
    },
  } as unknown as GoogleGenAI;
}

describe("VertexEmbedder truncation policy", () => {
  it("auto-truncates RETRIEVAL_QUERY input but never RETRIEVAL_DOCUMENT input", async () => {
    const configs: Array<Record<string, unknown>> = [];
    const embedder = new VertexEmbedder({ client: fakeClient(configs) });
    await embedder.embed(["question"], "RETRIEVAL_QUERY");
    await embedder.embed(["chunk"], "RETRIEVAL_DOCUMENT");
    expect(configs.map((c) => c.autoTruncate)).toEqual([true, false]);
  });
});
