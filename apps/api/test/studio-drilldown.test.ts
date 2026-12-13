import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  OTHER,
  OWNER,
  startStructureApi,
  studio,
  type StructureApi,
} from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T040 — ported from v4.0-legacy apps/api/test/studio-drilldown.test.ts (FR-ST-09,
 * FR-GC-01/02/06, C-02, NFR-EVAL-04). DEV-08: `409 StudioDrilldownUnsupported` for deselected supporting sources,
 * `400 EmptyScope`; history is `GET …/chat/messages`.
 */

let n: StructureApi;

beforeAll(async () => {
  n = await startStructureApi();
});

afterAll(async () => {
  await n.close();
});

interface MindmapCitation {
  source_id: string;
}

interface MindmapNodeView {
  id: string;
  label: string;
  label_citations?: MindmapCitation[];
  summary_citations?: MindmapCitation[];
  children?: MindmapNodeView[];
}

interface DrilldownArtifactEnvelope {
  artifact: {
    id: string;
    status: string;
    payload_json: {
      root_node: MindmapNodeView;
    } | null;
  };
}

interface DrilldownErrorEnvelope {
  error: { code: string };
}

interface ChatHistoryEnvelope {
  messages?: unknown[];
}

interface DrilldownResponseEnvelope {
  node_id: string;
  node_label: string;
  parent_label: string | null;
  prompt: string;
  messages: unknown[];
}

describe("[011-studio-mindmaps-data-tables] T026: Server-side mindmap node drilldown guard and chat integration", () => {
  it("verifies node+parent factual evidence against current active_source_ids before constructing prompt, blocks missing scope (409 StudioDrilldownUnsupported) with zero prompt injection, and persists eligible cited chat turns", async () => {
    const nb = await n.notebook(OWNER);
    const srcA = await n.seed(nb, "Compute.txt", [
      "Cloud Run services run in europe-west4 with stateless containers and automatic scaling.",
    ]);
    const srcB = await n.seed(nb, "Storage.txt", [
      "Cloud SQL PostgreSQL 16 stores relational metadata and pgvector embeddings.",
    ]);

    const created = await n.call<DrilldownArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [srcA.sourceId, srcB.sourceId],
        request_id: crypto.randomUUID(),
      },
    );
    expect(created.status).toBe(202);
    const completed = (await n.waitTerminal(
      nb,
      created.json.artifact.id,
    )) as unknown as DrilldownArtifactEnvelope;
    expect(completed.artifact.status).toBe("Completed");
    const artifactId = completed.artifact.id;
    const rootNode = completed.artifact.payload_json!.root_node;
    const childNode = rootNode.children![0]!;

    // 1. Empty active_source_ids -> 400 EmptyScope
    const emptyScope = await n.call<DrilldownErrorEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/drilldown`,
      {
        node_id: childNode.id,
        active_source_ids: [],
      },
    );
    expect(emptyScope.status).toBe(400);
    expect(emptyScope.json.error.code).toBe("EmptyScope");

    // 2. Forged/unknown node_id -> 404/422
    const badNode = await n.call(OWNER, "POST", `${studio(nb)}/artifacts/${artifactId}/drilldown`, {
      node_id: "nonexistent_node_999",
      active_source_ids: [srcA.sourceId, srcB.sourceId],
    });
    expect([404, 422]).toContain(badNode.status);

    // 3. Find a node citing srcB, and attempt drilldown with ONLY srcA selected -> 409 StudioDrilldownUnsupported
    const findNodeForSource = (
      node: MindmapNodeView,
      targetSource: string,
    ): MindmapNodeView | null => {
      const cites = [...(node.label_citations ?? []), ...(node.summary_citations ?? [])];
      if (cites.some((c) => c.source_id === targetSource)) return node;
      for (const ch of node.children ?? []) {
        const found = findNodeForSource(ch, targetSource);
        if (found) return found;
      }
      return null;
    };
    const nodeB = findNodeForSource(rootNode, srcB.sourceId)!;
    expect(nodeB).not.toBeNull();

    const missingScope = await n.call<DrilldownErrorEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/drilldown`,
      {
        node_id: nodeB.id,
        active_source_ids: [srcA.sourceId], // srcB is deselected!
      },
    );
    expect(missingScope.status).toBe(409);
    expect(missingScope.json.error.code).toBe("StudioDrilldownUnsupported");

    // Verify no chat turn was persisted from the blocked drilldown!
    const historyAfterBlocked = await n.call<ChatHistoryEnvelope>(
      OWNER,
      "GET",
      `/api/notebooks/${nb}/chat/messages`,
    );
    expect(historyAfterBlocked.json.messages ?? []).toHaveLength(0);

    // 4. Eligible drilldown with both sources selected -> 200 with contextual prompt (including parent context for non-root node) and persisted chat messages
    const eligible = await n.call<DrilldownResponseEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/drilldown`,
      {
        node_id: childNode.id,
        active_source_ids: [srcA.sourceId, srcB.sourceId],
      },
    );
    expect(eligible.status).toBe(200);
    expect(eligible.json.node_id).toBe(childNode.id);
    expect(eligible.json.node_label).toBe(childNode.label);
    expect(eligible.json.parent_label).toBe(rootNode.label);
    expect(eligible.json.prompt).toContain(childNode.label);
    expect(eligible.json.prompt).toContain(rootNode.label);
    expect(Array.isArray(eligible.json.messages)).toBe(true);
    expect(eligible.json.messages.length).toBeGreaterThanOrEqual(2);

    // 5. Root node drilldown omits parent label
    const rootDrill = await n.call<DrilldownResponseEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/drilldown`,
      {
        node_id: rootNode.id,
        active_source_ids: [srcA.sourceId, srcB.sourceId],
      },
    );
    expect(rootDrill.status).toBe(200);
    expect(rootDrill.json.parent_label).toBeNull();

    // 6. Non-owner is rejected
    const foreign = await n.call(OTHER, "POST", `${studio(nb)}/artifacts/${artifactId}/drilldown`, {
      node_id: rootNode.id,
      active_source_ids: [srcA.sourceId, srcB.sourceId],
    });
    expect([403, 404]).toContain(foreign.status);
  });
});
