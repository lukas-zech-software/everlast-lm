import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import {
  ComplianceBundleResponseSchema,
  ENDPOINTS,
} from "@everlast-lm/contracts";
import { createTestDatabase, seedReadySource, type TestDatabase } from "@everlast-lm/db/testing";
import { startTestApi, type TestApi } from "./support.ts";

/**
 * Author-blind holdout verification for FR-WM-09 (Package 4.5.9):
 * Validates contracts, PostgreSQL repository aggregation, C-02 explicit Ready scope,
 * zero deselected-source or raw-content leakage (NFR-EVAL-04, NFR-SEC-01), and feature-flag gating.
 */

const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
let sharedDb: TestDatabase;
let enabledApi: TestApi;
let disabledApi: TestApi;

beforeAll(async () => {
  sharedDb = await createTestDatabase();
  enabledApi = await startTestApi({
    db: sharedDb,
    env: {
      COMPLIANCE_EXPORT_ENABLED: "true",
      GCS_COMPLIANCE_ARCHIVE_BUCKET: "proj-everlast-dev-compliance-archive",
      COMPLIANCE_ARCHIVE_RETENTION_DAYS: "45",
    },
    overrides: { embedder, curationLimits: { readyWatcherIntervalMs: 3_600_000 } },
  });
  disabledApi = await startTestApi({
    db: sharedDb,
    env: {
      COMPLIANCE_EXPORT_ENABLED: "false",
    },
    overrides: { embedder, curationLimits: { readyWatcherIntervalMs: 3_600_000 } },
  });
});

afterAll(async () => {
  await disabledApi.close();
  await enabledApi.close();
  await sharedDb.drop();
});

async function callApi(
  api: TestApi,
  as: string,
  method: string,
  path: string,
  json?: unknown,
): Promise<{ status: number; body: Record<string, unknown> & { error?: { code?: string } } }> {
  const res = await api.fetch(path, {
    method,
    as,
    ...(json === undefined ? {} : { json }),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: (text ? JSON.parse(text) : {}) as Record<string, unknown> & {
      error?: { code?: string };
    },
  };
}

async function resolveUserId(as: string): Promise<string> {
  const res = await sharedDb.pool.query<{ id: string }>(
    "SELECT id FROM users WHERE subject = $1",
    [`local:${as}`],
  );
  return res.rows[0]!.id;
}

describe("Holdout FR-WM-09: Scoped Notebook Compliance Bundle Export", () => {
  it("registers ENDPOINTS.exportComplianceBundle on POST /api/notebooks/:notebookId/compliance-bundle", () => {
    const endpoint = (ENDPOINTS as Record<string, unknown>).exportComplianceBundle as
      | { method: string; path: string; public: boolean; successStatus: number }
      | undefined;
    expect(endpoint).toBeDefined();
    expect(endpoint).toMatchObject({
      method: "POST",
      path: "/api/notebooks/:notebookId/compliance-bundle",
      public: false,
      successStatus: 200,
    });
  });

  it("exports only selected Ready sources without deselected-source or raw-chunk leakage (NFR-EVAL-04, NFR-SEC-01)", async () => {
    const created = await callApi(enabledApi, "holdout-alice", "POST", "/api/notebooks", {
      title: "Audit Notebook",
    });
    const notebook = created.body.notebook as { id: string; title: string };
    const ownerId = await resolveUserId("holdout-alice");

    const s1 = await seedReadySource(sharedDb.pool, ownerId, notebook.id, {
      title: "Policy Alpha.pdf",
      pages: ["confidentialPayloadAlpha one two\n\nconfidentialPayloadBeta three four five"],
      embed: (texts) => embedder.embed(texts),
    });
    const s2Deselected = await seedReadySource(sharedDb.pool, ownerId, notebook.id, {
      title: "Deselected Secret.pdf",
      pages: ["deselectedSecretGamma six seven"],
      embed: (texts) => embedder.embed(texts),
    });

    const exported = await callApi(
      enabledApi,
      "holdout-alice",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: [s1.sourceId, s1.sourceId] },
    );

    expect(exported.status).toBe(200);
    const parsed = ComplianceBundleResponseSchema.parse(exported.body);
    expect(parsed.bundle.schema_version).toBe("1.0");
    expect(parsed.bundle.notebook_id).toBe(notebook.id);
    expect(parsed.bundle.notebook_title).toBe("Audit Notebook");
    expect(parsed.bundle.archive_bucket).toBe("proj-everlast-dev-compliance-archive");
    expect(parsed.bundle.retention_days).toBe(45);
    expect(parsed.bundle.scoped_sources).toHaveLength(1);
    expect(parsed.bundle.scoped_sources[0]).toMatchObject({
      source_id: s1.sourceId,
      revision: s1.revision,
      title: "Policy Alpha.pdf",
      chunk_count: 2,
    });
    expect(parsed.bundle.totals).toEqual({
      source_count: 1,
      total_words: parsed.bundle.scoped_sources[0]!.word_count,
      total_chunks: 2,
    });

    const serialized = JSON.stringify(exported.body);
    expect(serialized).not.toContain(s2Deselected.sourceId);
    expect(serialized).not.toContain("Deselected Secret.pdf");
    expect(serialized).not.toContain("confidentialPayloadAlpha");
    expect(serialized).not.toContain("deselectedSecretGamma");
  });

  it("enforces feature flag, C-02 EmptyScope/InvalidScope/SourceNotReady, and Owner isolation", async () => {
    const created = await callApi(enabledApi, "holdout-owner", "POST", "/api/notebooks", {
      title: "Scoped Guard Notebook",
    });
    const notebook = created.body.notebook as { id: string };
    const ownerId = await resolveUserId("holdout-owner");

    const ready = await seedReadySource(sharedDb.pool, ownerId, notebook.id, {
      title: "Ready.pdf",
      pages: ["ready text"],
      embed: (texts) => embedder.embed(texts),
    });
    const failed = await seedReadySource(sharedDb.pool, ownerId, notebook.id, {
      title: "Failed.pdf",
      pages: ["failed text"],
      embed: (texts) => embedder.embed(texts),
    });
    await sharedDb.pool.query(
      "UPDATE sources SET status = 'Failed', active_revision = NULL WHERE id = $1",
      [failed.sourceId],
    );

    const whenDisabled = await callApi(
      disabledApi,
      "holdout-owner",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: [ready.sourceId] },
    );
    expect(whenDisabled.status).toBe(403);
    expect(whenDisabled.body.error?.code).toBe("ComplianceExportDisabled");

    const emptyScope = await callApi(
      enabledApi,
      "holdout-owner",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: [] },
    );
    expect(emptyScope.status).toBe(400);
    expect(emptyScope.body.error?.code).toBe("EmptyScope");

    const nonReady = await callApi(
      enabledApi,
      "holdout-owner",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: [failed.sourceId] },
    );
    expect(nonReady.status).toBe(409);
    expect(nonReady.body.error?.code).toBe("SourceNotReady");

    const unknownSource = await callApi(
      enabledApi,
      "holdout-owner",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: ["00000000-0000-7000-8000-000000000099"] },
    );
    expect(unknownSource.status).toBe(403);
    expect(unknownSource.body.error?.code).toBe("InvalidScope");

    const foreignUser = await callApi(
      enabledApi,
      "holdout-intruder",
      "POST",
      `/api/notebooks/${notebook.id}/compliance-bundle`,
      { active_source_ids: [ready.sourceId] },
    );
    expect(foreignUser.status).toBe(403);
    expect(foreignUser.body.error?.code).toBe("Forbidden");
  });
});
