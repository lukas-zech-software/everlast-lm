import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ControlledReportModel } from "./studio-support.ts";
import { OWNER, startStructureApi, studio, type StructureApi } from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T060 (NFR-PERF-01, C-02, C-03, D12, D24/DEV-07, D27/DEV-09): the Studio switches from
 * `CachedFullContext` to `ChunkMapReduce` at the `99,999`/`100,000`/`100,001`-token boundary through the NestJS
 * API. The cache provider and the tokenizer are deterministic doubles; a page states its own token count.
 */

const TTL_SECONDS = 60;
const create = vi.fn((_input: { ttlSeconds: number }) =>
  Promise.resolve({ handle: `cache/${randomUUID()}`, expiresAt: Date.now() + 60_000 }),
);
const remove = vi.fn((_handle: string) => Promise.resolve());

const model = Object.assign(new ControlledReportModel(), {
  contextRuntime: {
    model: "local-double",
    modelVersion: "1",
    inputLimit: 1_000_000,
    outputReserve: 8192,
    instructionTokens: 1000,
    ttlSeconds: TTL_SECONDS,
    tokenizer: {
      model: "local-double",
      version: "1",
      qualification: "local-double" as const,
      count: (text: string) => Promise.resolve(Number(/^tokens=(\d+)/.exec(text)?.[1] ?? 0)),
    },
    provider: { create, delete: remove },
  },
});

let api: StructureApi;
beforeAll(async () => {
  api = await startStructureApi({ reportModel: model });
});
afterAll(async () => {
  await api.close();
});

async function reportOver(tokens: number) {
  const created = await api.call<{ notebook: { id: string } }>(OWNER, "POST", "/api/notebooks", {});
  const notebookId = created.json.notebook.id;
  const source = await api.seed(notebookId, "Scale.txt", [
    `tokens=${tokens} The Peace of Westphalia was signed in 1648 by Axel Oxenstierna.`,
  ]);
  const generate = async () => {
    const job = await api.call<{ artifact: { id: string } }>(
      OWNER,
      "POST",
      `${studio(notebookId)}/artifacts`,
      {
        plugin_type: "report",
        subtype: "faq",
        active_source_ids: [source.sourceId],
        request_id: randomUUID(),
      },
    );
    return (await api.waitTerminal(notebookId, job.json.artifact.id)).artifact.status;
  };
  return { generate };
}

describe("NFR-PERF-01 Studio long-context boundary", () => {
  it.each([99_999, 100_000])(
    "%i tokens: one finite-TTL full-context cache, reused by the same request",
    async (tokens) => {
      create.mockClear();
      model.extractCalls = [];
      const { generate } = await reportOver(tokens);
      expect(await generate()).toBe("Completed");
      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0]?.[0].ttlSeconds).toBe(TTL_SECONDS);
      expect(model.extractCalls[0]?.cached_context).toMatch(/^cache\//);
    },
  );

  it("100,001 tokens: ChunkMapReduce over the originals, no cache", async () => {
    create.mockClear();
    model.extractCalls = [];
    const { generate } = await reportOver(100_001);
    expect(await generate()).toBe("Completed");
    expect(create).not.toHaveBeenCalled();
    expect(model.extractCalls.length).toBeGreaterThan(0);
    expect(model.extractCalls.every((c) => c.cached_context === undefined)).toBe(true);
  });

  it("a full quota of 300 Ready sources: every original reaches the model", async () => {
    const created = await api.call<{ notebook: { id: string } }>(
      OWNER,
      "POST",
      "/api/notebooks",
      {},
    );
    const notebookId = created.json.notebook.id;
    const sources = [];
    for (let i = 0; i < 300; i++)
      sources.push(
        await api.seed(notebookId, `Source ${i + 1}.txt`, [
          `tokens=400 Sovereignty is principle number ${i + 1}.`,
        ]),
      );
    model.extractCalls = [];
    const job = await api.call<{ artifact: { id: string } }>(
      OWNER,
      "POST",
      `${studio(notebookId)}/artifacts`,
      {
        plugin_type: "report",
        subtype: "faq",
        active_source_ids: sources.map((s) => s.sourceId),
        request_id: randomUUID(),
      },
    );
    expect((await api.waitTerminal(notebookId, job.json.artifact.id)).artifact.status).toBe(
      "Completed",
    );
    const read = model.extractCalls.flatMap((call) => call.chunks.map((c) => c.chunk_id));
    expect([...read].sort()).toEqual(sources.flatMap((s) => s.chunkIds).sort());
    expect(Math.max(...model.extractCalls.map((call) => call.chunks.length))).toBeLessThanOrEqual(
      8,
    );
  }, 120_000);

  it("falls back to ChunkMapReduce when the provider cannot create the cache", async () => {
    create.mockClear();
    create.mockRejectedValueOnce(new Error("cache unavailable"));
    model.extractCalls = [];
    const { generate } = await reportOver(50_000);
    expect(await generate()).toBe("Completed");
    expect(model.extractCalls[0]?.cached_context).toBeUndefined();
  });
});
