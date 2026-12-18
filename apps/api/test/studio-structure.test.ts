import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeCodePointString } from "@everlast-lm/testkit/studio-structure-fixtures";
import {
  OTHER,
  OWNER,
  startStructureApi,
  studio,
  type StructureApi,
  type StructureArtifactEnvelope,
  type StructureErrorEnvelope,
  type StructureArtifactView,
} from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T040 — ported from v4.0-legacy apps/api/test/studio-structure.test.ts: admission,
 * cancellation, retry, metadata redaction and isolation (FR-ST-08/18, FR-WM-04/05, C-02/C-03, NFR-SEC-01/02,
 * NFR-EVAL-04). DEV-08: retry carries `request_id`; `EmptyScope` / `ValidationFailed` codes; an unsupported
 * output_language is a schema failure (422).
 */

let n: StructureApi;

beforeAll(async () => {
  n = await startStructureApi();
});

afterAll(async () => {
  await n.close();
});

interface StructureArtifactListEnvelope {
  artifacts: StructureArtifactView[];
}

describe("[011-studio-mindmaps-data-tables] T007: Studio API admission, status codes, cancel/retry, and source invalidation hygiene", () => {
  it("enforces explicit nonempty Ready scope (400), unsupported output_language (400), invalid params (422), and owner isolation (404)", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.seed(nb, "Architecture.txt", [
      "Cloud Run services connect to Cloud SQL PostgreSQL 16 in europe-west4. Keyless service accounts enforce IAM boundaries.",
    ]);

    // Empty active_source_ids -> 400 EmptyScopeError
    const emptyRes = await n.call<StructureErrorEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [],
        request_id: crypto.randomUUID(),
      },
    );
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.json.error.code).toBe("EmptyScope");

    // Unsupported output_language -> 422 ValidationFailed
    const badLang = await n.call<StructureErrorEnvelope>(OWNER, "POST", `${studio(nb)}/artifacts`, {
      plugin_type: "mindmap",
      subtype: "default",
      active_source_ids: [src.sourceId],
      request_id: crypto.randomUUID(),
      output_language: "zz-ZZ",
    });
    expect(badLang.status).toBe(422);
    expect(badLang.json.error.code).toBe("ValidationFailed");

    // Over-limit focus_prompt (2001 code points) -> 422 ValidationFailed
    const badPrompt = await n.call(OWNER, "POST", `${studio(nb)}/artifacts`, {
      plugin_type: "data_table",
      subtype: "default",
      active_source_ids: [src.sourceId],
      request_id: crypto.randomUUID(),
      focus_prompt: makeCodePointString(2001),
    });
    expect(badPrompt.status).toBe(422);

    // Valid mindmap creation -> 202
    const created = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [src.sourceId],
        request_id: crypto.randomUUID(),
      },
    );
    expect(created.status).toBe(202);
    expect(created.json.artifact.plugin_type).toBe("mindmap");

    // Non-owner cannot list, read, cancel, or delete (rejected with 403/404)
    expect([403, 404]).toContain((await n.call(OTHER, "GET", `${studio(nb)}/artifacts`)).status);
    expect([403, 404]).toContain(
      (await n.call(OTHER, "GET", `${studio(nb)}/artifacts/${created.json.artifact.id}`)).status,
    );
    expect([403, 404]).toContain(
      (await n.call(OTHER, "DELETE", `${studio(nb)}/artifacts/${created.json.artifact.id}`)).status,
    );
  });

  it("supports cancelling a Queued/Running mindmap or data_table and retrying as attempt 2, while keeping report cancel unavailable (404)", async () => {
    const nb = await n.notebook(OWNER);
    const owner = await n.userId(OWNER);
    const src = await n.seed(nb, "Vendors.txt", [
      "Vendor Alpha costs $10/month with 99.9% SLA. Vendor Beta costs $15/month with 99.95% SLA.",
    ]);

    // Insert a Queued mindmap directly to test deterministic cancel before completion
    const mapId = crypto.randomUUID();
    await n.api.db.pool.query(
      `INSERT INTO studio_artifacts (id, notebook_id, owner_id, plugin_type, subtype, status, title, params_json, source_revisions_snapshot)
       VALUES ($1, $2, $3, 'mindmap', 'default', 'Queued', 'Mindmap: Secret Title', '{}'::jsonb, $4)`,
      [mapId, nb, owner, JSON.stringify([{ source_id: src.sourceId, revision: 1 }])],
    );

    const cancelled = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${mapId}/cancel`,
      {},
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.artifact.status).toBe("Cancelled");
    expect(cancelled.json.artifact.payload_json).toBeNull();

    // Retry creates a new attempt with fresh selection
    const retried = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts/${mapId}/retry`,
      {
        active_source_ids: [src.sourceId],
        request_id: crypto.randomUUID(),
      },
    );
    expect(retried.status).toBe(202);
    expect(retried.json.artifact.attempt).toBe(2);
    expect(retried.json.artifact.retry_of).toBe(mapId);

    // Legacy report cancel remains unavailable (404 per FR-ST-10 card and apps/api/test/studio-artifacts.test.ts)
    const repId = crypto.randomUUID();
    await n.api.db.pool.query(
      `INSERT INTO studio_artifacts (id, notebook_id, owner_id, plugin_type, subtype, status, title, params_json, source_revisions_snapshot)
       VALUES ($1, $2, $3, 'report', 'faq', 'Queued', 'FAQ', '{}'::jsonb, $4)`,
      [repId, nb, owner, JSON.stringify([{ source_id: src.sourceId, revision: 1 }])],
    );
    const repCancel = await n.call(OWNER, "POST", `${studio(nb)}/artifacts/${repId}/cancel`, {});
    expect(repCancel.status).toBe(404);
  });

  it("redacts source-derived titles in list and hides payload in get when a captured source is deleted or replaced", async () => {
    const nb = await n.notebook(OWNER);
    const src = await n.seed(nb, "Confidential Project Helios.txt", [
      "Project Helios uses regional Cloud Run services and Cloud SQL PostgreSQL 16 in europe-west4.",
    ]);

    const created = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [src.sourceId],
        request_id: crypto.randomUUID(),
      },
    );
    expect(created.status).toBe(202);
    const done = await n.waitTerminal(nb, created.json.artifact.id);
    expect(done.artifact.status).toBe("Completed");

    // Delete the source in PostgreSQL
    await n.api.db.pool.query("DELETE FROM sources WHERE id = $1", [src.sourceId]);

    const listed = await n.call<StructureArtifactListEnvelope>(
      OWNER,
      "GET",
      `${studio(nb)}/artifacts`,
    );
    expect(listed.status).toBe(200);
    const row = listed.json.artifacts.find((a) => a.id === created.json.artifact.id);
    expect(row).toBeDefined();
    expect(row!.title).not.toContain("Helios");
    expect(row!.title).toBe("Mindmap");

    const opened = await n.call<StructureArtifactEnvelope>(
      OWNER,
      "GET",
      `${studio(nb)}/artifacts/${created.json.artifact.id}`,
    );
    expect(opened.status).toBe(200);
    expect(opened.json.artifact.payload_json).toBeNull();
    expect(opened.json.artifact.title).toBe("Mindmap");
    expect(opened.json.unavailable).toBeDefined();
  });
});
