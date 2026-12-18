import { describe, expect, it } from "vitest";
import { SourceSnapshotInvalidError, type StudioMindmapPayload } from "@everlast-lm/contracts";
import { redactUnavailableTitles } from "../src/studio/artifact-availability.ts";
import { buildMindmapExportScene } from "../src/studio/map-export.ts";

/**
 * [019-multimodal-analytics] T040 — ported from v4.0-legacy apps/api/test/studio-pr161-list.test.ts (FR-017,
 * FR-ST-09). DEV-08: the list redaction is a function of the NestJS studio module.
 */
describe("T040 Studio list stays available and consistent with get", () => {
  it("keeps report titles like get(), redacts new kinds, and one failing check does not fail the whole list", async () => {
    const snapshot = [{ source_id: "s", revision: 1 }];
    const calls: string[] = [];
    const rows = [
      { plugin_type: "report", title: "My FAQ", source_revisions_snapshot: snapshot },
      { plugin_type: "mindmap", title: "Secret source title", source_revisions_snapshot: snapshot },
      {
        plugin_type: "data_table",
        title: "Another secret",
        source_revisions_snapshot: [{ source_id: "boom", revision: 1 }],
      },
    ] as const;
    const list = await redactUnavailableTitles(
      rows.map((r) => ({ ...r, source_revisions_snapshot: [...r.source_revisions_snapshot] })),
      (snap) => {
        calls.push(snap[0]!.source_id);
        if (snap[0]!.source_id === "boom") return Promise.reject(new Error("connection reset"));
        return Promise.reject(new SourceSnapshotInvalidError("changed"));
      },
    );
    const titles = Object.fromEntries(list.map((a) => [a.plugin_type, a.title]));
    expect(titles.report).toBe("My FAQ");
    expect(titles.mindmap).toBe("Mindmap");
    expect(titles.data_table).toBe("Data table");
    expect(calls).toContain("boom");
  });
});

describe("T040 exported node labels stay inside their boxes (FR-ST-09)", () => {
  it("long labels are shortened with an ellipsis, and kept whole in a <title>", () => {
    const long = "An exceptionally long mindmap node label that would overflow its box";
    const cite = { badge_number: 1, source_id: "s", chunk_id: "c", revision: 1, snippet: "x" };
    const payload: StudioMindmapPayload = {
      root_node: {
        id: "root",
        label: long,
        summary: "s",
        label_citations: [cite],
        summary_citations: [cite],
        children: [],
      },
      node_count: 1,
      max_depth: 1,
      initial_expanded_depth: 2,
      insufficient_evidence_note: null,
      citations: [cite],
    };
    const scene = buildMindmapExportScene("Map", payload, {
      format: "svg",
      expanded_node_ids: ["root"],
    });
    const text = /<text[^>]*>([^<]*)<\/text>/.exec(scene.svg)![1]!;
    expect(text.length).toBeLessThanOrEqual(24);
    expect(text.endsWith("…")).toBe(true);
    expect(scene.svg).toContain(`<title>${long}</title>`);
  });
});
