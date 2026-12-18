import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  StudioPluginRegistry,
  type StudioGenerationContext,
  type StudioGenerationOutcome,
  type StudioGeneratorPlugin,
} from "@everlast-lm/contracts";
import { InMemoryStudioArtifactRepository } from "@everlast-lm/db/testing";
import { geminiUsage, withGenAiSpan } from "@everlast-lm/telemetry";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type CapturedLogLines,
  type InMemoryTelemetry,
} from "@everlast-lm/testkit/telemetry";
import { StudioJobRunner } from "../src/runner.ts";
import {
  FakeAccess,
  FakeScopedContext,
  NB,
  OWNER,
  SRC_HISTORY,
  historyChunks,
} from "./studio-fixtures.ts";

/**
 * [021-observability-telemetry] T057 — the Studio runner attributes a report's Gemini tokens to notebook N, user U and
 * feature `report`, and emits `studio.finished` at each terminal transition (US4 scenario 2, FR-022, FR-023, edge case
 * "Studio retry", C-03, NFR-OBS-04). The model call is a TEST DOUBLE inside the plugin.
 */

let telemetry: InMemoryTelemetry;
let logs: CapturedLogLines;
beforeAll(async () => {
  telemetry = await createInMemoryTelemetry({ serviceName: "studio-usage-test" });
});
afterAll(async () => {
  await telemetry.stop();
});
beforeEach(async () => {
  await telemetry.reset();
});

const KEYS = ["executive_summary", "core_themes", "key_takeaways", "quotes"];
function completed(ctx: StudioGenerationContext): StudioGenerationOutcome {
  const c = ctx.chunks[0]!;
  return {
    status: "completed",
    payload: {
      content_md: ["# Briefing", ...KEYS.map((k) => `## ${k}\n\n- A supported point. [1]`)].join(
        "\n\n",
      ),
      citations: [
        {
          badge_number: 1,
          chunk_id: c.chunk_id,
          source_id: c.source_id,
          revision: c.revision,
          snippet: c.text.slice(0, 20),
        },
      ],
      sections: KEYS.map((key) => ({ key, heading: key })),
    },
  };
}

function fixture(generate: StudioGeneratorPlugin["generate"]) {
  const repo = new InMemoryStudioArtifactRepository();
  const registry = new StudioPluginRegistry();
  registry.register({
    manifest: { plugin_type: "report", display_name: "Reports", subtypes: ["briefing_doc"] },
    triggerJob: () => ({ title: "Briefing doc", params_json: {} }),
    generate,
  });
  const runner = new StudioJobRunner({
    repo,
    registry,
    scopedContext: new FakeScopedContext(historyChunks()),
    access: new FakeAccess(new Map([[SRC_HISTORY, 1]])),
  });
  const queue = () =>
    repo.createQueued({
      notebook_id: NB,
      owner_id: OWNER,
      subtype: "briefing_doc",
      title: "Briefing doc",
      params_json: {},
      snapshot: [{ source_id: SRC_HISTORY, revision: 1 }],
    });
  return { repo, runner, queue };
}

const finished = () =>
  logs
    .entries()
    .filter((e) => e.event_name === "everlast.usage" && e["everlast.action"] === "studio.finished")
    .map((e) => ({
      outcome: e["everlast.outcome"],
      notebook: e["everlast.notebook.id"],
      user: e["user.id"],
      type: e["everlast.studio.artifact_type"],
    }));

describe("Studio runner usage (FR-022, FR-023)", () => {
  it("adds the report's tokens to notebook N with feature report and emits studio.finished completed", async () => {
    logs = captureLogLines();
    try {
      const f = fixture(async (ctx) => {
        await withGenAiSpan(
          { operation: "generate_content", model: "gemini-2.5-flash" },
          () =>
            Promise.resolve({
              usageMetadata: { promptTokenCount: 5_000, candidatesTokenCount: 800 },
              candidates: [{ finishReason: "STOP" }],
            }),
          geminiUsage,
        );
        return completed(ctx);
      });
      const done = await f.runner.run((await f.queue()).id);
      expect(done.status).toBe("Completed");
    } finally {
      logs.restore();
    }
    const tokens = (await telemetry.metricPoints()).filter(
      (p) => p.name === "everlast.genai.token.usage",
    );
    const byKind = (kind: string) =>
      tokens.find((p) => p.attributes["everlast.token.kind"] === kind);
    expect(byKind("input")).toMatchObject({
      value: 5_000,
      attributes: { "everlast.feature": "report", "everlast.notebook.id": NB, "user.id": OWNER },
    });
    expect(byKind("output")?.value).toBe(800);
    expect(finished()).toEqual([
      { outcome: "completed", notebook: NB, user: OWNER, type: "report" },
    ]);
  });

  it("emits failed and cancelled, and a retried failure keeps its failed event", async () => {
    logs = captureLogLines();
    try {
      let fail = true;
      const f = fixture((ctx) => {
        if (fail) return Promise.reject(new Error("model unavailable"));
        return Promise.resolve(completed(ctx));
      });
      const failed = await f.runner.run((await f.queue()).id);
      expect(failed.status).toBe("Failed");
      fail = false;
      const retry = await f.repo.createRetry({
        previous_id: failed.id,
        owner_id: OWNER,
        snapshot: [{ source_id: SRC_HISTORY, revision: 1 }],
        request_id: "00000000-0000-4000-8000-0000000000aa",
      });
      expect((await f.runner.run(retry.id)).status).toBe("Completed");
      const cancelled = await f.runner.cancel((await f.queue()).id);
      expect(cancelled.status).toBe("Cancelled");
    } finally {
      logs.restore();
    }
    expect(finished().map((e) => e.outcome)).toEqual(["failed", "completed", "cancelled"]);
    const counted = (await telemetry.metricPoints()).filter(
      (p) =>
        p.name === "everlast.notebook.actions" &&
        p.attributes["everlast.action"] === "studio.finished",
    );
    expect(counted.reduce((sum, p) => sum + (p.value ?? 0), 0)).toBe(3);
  });
});
