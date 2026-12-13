import type * as GenAiSdk from "@google/genai";
import type * as cloudPkg from "@everlast-lm/cloud";
import type { GenAiFactoryOptions, GenerateContentRequest } from "@everlast-lm/cloud";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  OWNER,
  startStructureApi,
  studio,
  type StructureApi,
  type StructureArtifactEnvelope,
} from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T040 — ported from v4.0-legacy apps/api/test/studio-structure-startup.test.ts
 * (FR-ST-08/18, C-02, D23): the API's default composition routes both C-03 plugins to scoped EU Flash.
 */

const transport = vi.hoisted(() => ({
  options: [] as GenAiFactoryOptions[],
  requests: [] as GenerateContentRequest[],
}));

vi.mock("@google/genai", async (importOriginal) => {
  const sdk = await importOriginal<typeof GenAiSdk>();
  return {
    ...sdk,
    GoogleGenAI: class {
      readonly models = {
        countTokens: () => Promise.resolve({ totalTokens: 12 }),
        generateContent: () => Promise.reject(new Error("Unmocked SDK generation")),
      };
      readonly caches = {
        create: () => Promise.reject(new Error("Fixture is below cache threshold")),
        delete: () => Promise.resolve(undefined),
      };
    },
  };
});

vi.mock("@everlast-lm/cloud", async (importOriginal) => {
  const cloud = await importOriginal<typeof cloudPkg>();
  return {
    ...cloud,
    createEnterpriseStructuredGenerator: (
      ...[role, env, options]: Parameters<typeof cloud.createEnterpriseStructuredGenerator>
    ) =>
      cloud.createEnterpriseStructuredGenerator(role, env, {
        ...options,
        createClient(config) {
          transport.options.push(config);
          return {
            models: {
              generateContent(request) {
                transport.requests.push(request);
                const { sources } = JSON.parse(request.contents) as {
                  sources: Array<{ chunk_id: string; text: string }>;
                };
                const chunk = sources[0]!;
                const evidence = { chunk_id: chunk.chunk_id, snippet: chunk.text };
                const body = String(request.config.systemInstruction).includes("mindmap")
                  ? { findings: [{ ...evidence, topic: "Measured chemistry", subtopic: "Water" }] }
                  : {
                      observations: [
                        {
                          ...evidence,
                          item_label: "Water",
                          attribute_id: "temperature",
                          attribute_label: "Temperature",
                          value_text: "0",
                        },
                      ],
                    };
                return Promise.resolve({ text: JSON.stringify(body) });
              },
            },
          };
        },
      }),
  };
});

let n: StructureApi;

beforeAll(async () => {
  vi.stubEnv("VERTEX_PROJECT", "task-019-fixture");
  vi.stubEnv("GENAI_LOCATION", "global");
  // Default composition for both structured models.
  n = await startStructureApi({ mindmapModel: undefined, dataTableModel: undefined });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await n.close();
});

it("routes mindmap and data table jobs to scoped EU Flash with selected sources only", async () => {
  const nb = await n.notebook(OWNER);
  const source = await n.seed(nb, "Scoped chemistry", ["Water freezes at 0 Celsius."]);
  await n.seed(nb, "Unselected", ["PRIVATE UNSELECTED MARKER"]);

  for (const plugin_type of ["mindmap", "data_table"]) {
    const created = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type,
        subtype: "default",
        active_source_ids: [source.sourceId],
        request_id: crypto.randomUUID(),
      },
    );
    expect(created.status).toBe(202);
    const done = await n.waitTerminal(nb, created.json.artifact.id);
    expect(done.artifact).toMatchObject({
      status: "Completed",
      payload_json: { citations: [expect.objectContaining({ source_id: source.sourceId })] },
    });
  }

  expect(transport.options[0]).toMatchObject({
    vertexai: true,
    project: "task-019-fixture",
    location: "eu",
    httpOptions: { baseUrl: "https://aiplatform.eu.rep.googleapis.com" },
  });
  expect(transport.requests).toHaveLength(2);
  for (const request of transport.requests) {
    expect(request.model).toBe("gemini-3.8-flash");
    expect(request.config).toMatchObject({
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "LOW" },
    });
    expect(request.contents).toContain("Water freezes at 0 Celsius.");
    expect(request.contents).not.toContain("PRIVATE UNSELECTED MARKER");
  }
});
