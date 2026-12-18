import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  OTHER,
  OWNER,
  startStructureApi,
  studio,
  type StructureApi,
} from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T040 — ported from v4.0-legacy apps/api/test/studio-map-export.test.ts (FR-ST-09,
 * NFR-SEC-02). DEV-08: the route is `POST …/export-mindmap`; the source is deleted through the database.
 */

let n: StructureApi;

beforeAll(async () => {
  n = await startStructureApi();
});

afterAll(async () => {
  await n.close();
});

interface MapNodeView {
  id: string;
  label: string;
  children: MapNodeView[];
}

interface MapArtifactEnvelope {
  artifact: {
    id: string;
    status: string;
    payload_json: {
      root_node: MapNodeView;
    } | null;
  };
}

interface MapExportSceneResponse {
  format: string;
  scale: number;
  svg: string;
  width: number;
  height: number;
}

describe("[011-studio-mindmaps-data-tables] T027: Mindmap export scene validation, allowlisted SVG primitives, and source invalidation", () => {
  it("validates ancestor-closed expanded_node_ids, emits self-contained escaped SVG without scripts/events/foreignObject/external URLs, and blocks export after source deletion", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.seed(nb, "Architecture.txt", [
      "Cloud Run services run in europe-west4. Cloud SQL PostgreSQL 16 stores relational data. Vertex AI Gemini 2.5 Flash powers Studio.",
    ]);

    const created = await n.call<MapArtifactEnvelope>(OWNER, "POST", `${studio(nb)}/artifacts`, {
      plugin_type: "mindmap",
      subtype: "default",
      active_source_ids: [src.sourceId],
      request_id: crypto.randomUUID(),
    });
    const completed = (await n.waitTerminal(
      nb,
      created.json.artifact.id,
    )) as unknown as MapArtifactEnvelope;
    expect(completed.artifact.status).toBe("Completed");
    const artifactId = completed.artifact.id;
    const root = completed.artifact.payload_json!.root_node;
    const branch = root.children[0]!;
    const child = branch.children[0]!;

    // 1. Orphan node in expanded_node_ids (child without branch parent) -> 422 ValidationError
    const orphanExport = await n.call(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/export-mindmap`,
      {
        format: "svg",
        expanded_node_ids: [root.id, child.id],
      },
    );
    expect(orphanExport.status).toBe(422);

    // 2. Valid SVG scene export
    const svgRes = await n.call<MapExportSceneResponse>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/export-mindmap`,
      {
        format: "svg",
        expanded_node_ids: [root.id, branch.id, child.id],
      },
    );
    expect(svgRes.status).toBe(200);
    expect(svgRes.json.format).toBe("svg");
    expect(svgRes.json.scale).toBe(1);
    expect(svgRes.json.svg).toContain("<svg");
    expect(svgRes.json.svg).toContain(root.label);
    expect(svgRes.json.svg).toContain(branch.label);
    expect(svgRes.json.svg).toContain(child.label);
    expect(svgRes.json.svg).not.toMatch(/<script|onload|onerror|foreignObject|href\s*=|url\(/i);

    // 3. Valid PNG scene export returns 2x scale metadata and full SVG scene for browser Canvas rasterization
    const pngRes = await n.call<MapExportSceneResponse>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/export-mindmap`,
      {
        format: "png",
        expanded_node_ids: [root.id, branch.id, child.id],
      },
    );
    expect(pngRes.status).toBe(200);
    expect(pngRes.json.format).toBe("png");
    expect(pngRes.json.scale).toBe(2);
    expect(pngRes.json.width).toBeGreaterThan(200);
    expect(pngRes.json.height).toBeGreaterThan(100);

    // 4. Non-owner cannot export
    expect([403, 404]).toContain(
      (
        await n.call(OTHER, "POST", `${studio(nb)}/artifacts/${artifactId}/export-mindmap`, {
          format: "svg",
          expanded_node_ids: [root.id],
        })
      ).status,
    );

    // 5. Deleting the source invalidates export immediately (409 SourceSnapshotInvalid)
    await n.api.db.pool.query("DELETE FROM sources WHERE id = $1", [src.sourceId]);
    const revokedExport = await n.call(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${artifactId}/export-mindmap`,
      {
        format: "svg",
        expanded_node_ids: [root.id],
      },
    );
    expect(revokedExport.status).toBe(409);
  });
});
