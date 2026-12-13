import { Test } from "@nestjs/testing";
import { seedReadySource } from "@everlast-lm/db/testing";
import { VertexReportModel } from "@everlast-lm/studio";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReportModelClient } from "../src/testing/index.ts";
import { CloudModule } from "../src/cloud/cloud.module.ts";
import { REPORT_MODEL } from "../src/cloud/tokens.ts";
import { loadApiConfig } from "../src/config/api-config.ts";
import { ConfigModule } from "../src/config/config.module.ts";
import { DeterministicStructuredModel } from "../src/testing/index.ts";
import { startStudioApi, type StudioApi } from "./studio-support.ts";

/**
 * [019-multimodal-analytics] T084 — ported from v4.0-legacy apps/api/test/studio-runtime.integration.test.ts
 * (FR-ST-10/11, C-02, D3, D12) on real PostgreSQL. The report cases of that suite live in `studio-artifacts`,
 * `studio-convert` and `studio-suggestions`. Ported changes (DEV-08): without Vertex the composition wires a
 * model that answers `503` instead of a deterministic one; report suggestions take the language from the user's
 * preferences or `Accept-Language`, so a body tag is `422 ValidationFailed`, and they never start a guide.
 */

class CountingGuideModel extends DeterministicStructuredModel {
  guideCalls = 0;
  override generateSourceGuide(
    input: Parameters<DeterministicStructuredModel["generateSourceGuide"]>[0],
  ) {
    this.guideCalls += 1;
    return super.generateSourceGuide(input);
  }
}

const OWNER = "studio-runtime-owner";
const structured = new CountingGuideModel();
let s: StudioApi;

beforeAll(async () => {
  s = await startStudioApi({
    structuredModel: structured,
    curationLimits: { readyWatcherIntervalMs: 3_600_000 },
  });
});
afterAll(async () => {
  s.report.open();
  await s.close();
});

const paragraphs = (prefix: string, count: number, from = 1600) =>
  Array.from(
    { length: count },
    (_, i) =>
      `${prefix} fact ${i + 1} was recorded in ${from + i}. It concerned Count ${prefix} Archive.`,
  ).join("\n\n");

async function seed(nb: string, title: string, text: string) {
  return seedReadySource(s.api.db.pool, await s.userId(OWNER), nb, {
    title,
    mediaType: "text/plain",
    pages: [text],
    embed: (t) => s.embedder.embed(t, "RETRIEVAL_DOCUMENT"),
  });
}

describe("Studio jobs read every scoped chunk in bounded batches (FR-ST-10, C-02, D12)", () => {
  it("passes all chunks of two sources (> 200 in total, > 200 in the first) to the plugin, in order", async () => {
    const nb = await s.notebook(OWNER);
    const a = await seed(nb, "Archive A.txt", paragraphs("Alpha", 230));
    const b = await seed(nb, "Archive B.txt", paragraphs("Beta", 30, 1900));
    expect(a.chunkIds).toHaveLength(230);
    s.report.extractCalls = [];

    const created = await s.createReport(OWNER, nb, {
      subtype: "briefing_doc",
      active_source_ids: [a.sourceId, b.sourceId],
    });
    expect(created.status).toBe(202);
    const done = await s.settle(OWNER, nb, created.json.artifact.id);
    expect(done.status).toBe("Completed");

    const batches = s.report.extractCalls.map((c) => c.chunks.map((chunk) => chunk.chunk_id));
    const ordered = [a, b]
      .sort((x, y) => x.sourceId.localeCompare(y.sourceId))
      .flatMap((source) => source.chunkIds);
    expect(batches.flat()).toEqual(ordered);
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) expect(batch.length).toBeLessThanOrEqual(40);
  });
});

describe("the Vertex report adapter is wired only when Vertex is configured (D3)", () => {
  async function composedReportModel(project: string): Promise<ReportModelClient> {
    for (const name of ["VERTEX_PROJECT", "GCP_PROJECT_ID", "GOOGLE_CLOUD_PROJECT"])
      vi.stubEnv(name, project);
    try {
      const mod = await Test.createTestingModule({
        imports: [
          ConfigModule.register(loadApiConfig({ AUTH_MODE: "local", PORT: "0" })),
          CloudModule.register({}),
        ],
      }).compile();
      const model = mod.get<ReportModelClient>(REPORT_MODEL);
      await mod.close();
      return model;
    } finally {
      vi.unstubAllEnvs();
    }
  }

  it("uses the Vertex Flash adapter with a project, and fails report calls without one", async () => {
    expect(await composedReportModel("everlast-eu")).toBeInstanceOf(VertexReportModel);
    const unconfigured = await composedReportModel("");
    expect(unconfigured).not.toBeInstanceOf(VertexReportModel);
    await expect(
      unconfigured.extract({} as Parameters<ReportModelClient["extract"]>[0]),
    ).rejects.toMatchObject({ message: "Report model is not configured" });
  });
});

describe("report suggestions never start a guide for a requested language (FR-ST-11, FR-UI-02)", () => {
  it("rejects a language tag in the body and ignores an unsupported Accept-Language", async () => {
    const nb = await s.notebook(OWNER);
    const source = await seed(nb, "Vendor.txt", "Vendor Alpha proposes a monolith.");
    const path = `/api/notebooks/${nb}/studio/report-suggestions`;

    for (const tag of ["zz-ZZ", "x".repeat(200), "../../etc"]) {
      const rejected = await s.call(OWNER, "POST", path, {
        active_source_ids: [source.sourceId],
        output_language: tag,
      });
      expect(rejected.status).toBe(422);
    }
    const res = await s.api.fetch(path, {
      method: "POST",
      as: OWNER,
      headers: { "accept-language": "zz-ZZ" },
      json: { active_source_ids: [source.sourceId] },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "SuggestionsLoading" });
    expect(structured.guideCalls).toBe(0);
  });
});
