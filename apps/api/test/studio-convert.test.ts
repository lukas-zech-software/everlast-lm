import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NoteDto, SourceDto, StudioReportPayload } from "@everlast-lm/contracts";
import { HISTORY_TEXT, startStudioApi, type StudioApi } from "./studio-support.ts";

/**
 * [018-curation-text-studio] T048 — ported from the v4.0-legacy "Convert to source" cases of
 * apps/api/test/studio-runtime.integration.test.ts (FR-ST-10, FR-NM-03, FR-WM-07, C-01): a Completed report is saved
 * as a read-only note (idempotent per artifact) and that note is converted through the FR-NM-03 path, sharing the
 * notebook's source quota. Ported changes (DEV-08): `201 { note, source }`; a `request_id` replay returns the same
 * source; a report that is not Completed answers `409 ArtifactNotCompleted`.
 */

let s: StudioApi;
const OWNER = "convert-owner";

beforeAll(async () => {
  s = await startStudioApi();
});
afterAll(async () => {
  await s.close();
});

async function completedReport() {
  const nb = await s.notebook(OWNER);
  const src = await s.addText(OWNER, nb, HISTORY_TEXT, "History");
  const created = await s.createReport(OWNER, nb, {
    subtype: "briefing_doc",
    active_source_ids: [src],
  });
  const done = await s.settle(OWNER, nb, created.json.artifact.id);
  expect(done.status).toBe("Completed");
  return { nb, src, artifact: done };
}

const convert = (nb: string, artifactId: string, requestId = randomUUID()) =>
  s.call(OWNER, "POST", `/api/notebooks/${nb}/studio/artifacts/${artifactId}/convert-to-source`, {
    request_id: requestId,
  });

describe("FR-ST-10 → FR-NM-03: convert a report to a source", () => {
  it("saves the report as a read-only note and converts it to a Ready note-source without [n] markers", async () => {
    const { nb, src, artifact } = await completedReport();
    const requestId = randomUUID();
    const r = await convert(nb, artifact.id, requestId);
    expect(r.status).toBe(201);
    const { note, source } = r.json as { note: NoteDto; source: SourceDto };
    expect(note).toMatchObject({
      notebook_id: nb,
      title: artifact.title,
      origin_type: "saved_response",
      read_only: true,
    });
    const payload = artifact.payload_json as StudioReportPayload;
    expect(note.content_md).toBe(payload.content_md);
    expect(note.citations.length).toBe(payload.citations.length);
    expect(note.citations.every((c) => c.source_id === src)).toBe(true);
    expect(source).toMatchObject({ status: "Ready", media_type: "note_markdown" });

    const text = (
      await s.api.db.pool.query<{ text: string }>(
        "SELECT string_agg(text, ' ') AS text FROM chunks WHERE source_id = $1",
        [source.id],
      )
    ).rows[0]!.text;
    expect(text).not.toMatch(/\[\d+\]/);

    const replay = await convert(nb, artifact.id, requestId);
    expect(replay.status).toBe(201);
    expect((replay.json as { source: SourceDto }).source.id).toBe(source.id);

    const notes = (await s.call(OWNER, "GET", `/api/notebooks/${nb}/notes`)).json as {
      notes: Array<{ id: string }>;
    };
    expect(notes.notes.map((n) => n.id)).toEqual([note.id]);
  });

  it("saving the same report twice reuses its note", async () => {
    const { nb, artifact } = await completedReport();
    const first = (await convert(nb, artifact.id)).json as { note: NoteDto; source: SourceDto };
    const second = (await convert(nb, artifact.id)).json as { note: NoteDto; source: SourceDto };
    expect(second.note.id).toBe(first.note.id);
  });

  it("rejects a report that is not Completed with 409 ArtifactNotCompleted", async () => {
    const nb = await s.notebook(OWNER);
    const src = await s.addText(OWNER, nb, HISTORY_TEXT);
    s.report.mode = "insufficient";
    try {
      const created = await s.createReport(OWNER, nb, { subtype: "faq", active_source_ids: [src] });
      const failed = await s.settle(OWNER, nb, created.json.artifact.id);
      const r = await convert(nb, failed.id);
      expect(r.status).toBe(409);
      expect((r.json as { error: { code: string } }).error.code).toBe("ArtifactNotCompleted");
    } finally {
      s.report.mode = "ok";
    }
  });

  it("rejects a report whose captured source changed with 409 SourceSnapshotInvalid", async () => {
    const { nb, src, artifact } = await completedReport();
    await s.api.db.pool.query("UPDATE sources SET active_revision = 2 WHERE id = $1", [src]);
    const r = await convert(nb, artifact.id);
    expect(r.status).toBe(409);
    expect((r.json as { error: { code: string } }).error.code).toBe("SourceSnapshotInvalid");
  });

  it("shares the source quota: at N_max the conversion answers 409 SourceQuotaExceeded and adds no source", async () => {
    const { nb, artifact } = await completedReport();
    await s.seedSources(OWNER, nb, 49);
    const r = await convert(nb, artifact.id);
    expect(r.status).toBe(409);
    expect((r.json as { error: { code: string } }).error.code).toBe("SourceQuotaExceeded");
    const { rows } = await s.api.db.pool.query<{ n: string }>(
      "SELECT count(*) AS n FROM sources WHERE notebook_id = $1",
      [nb],
    );
    expect(Number(rows[0]!.n)).toBe(50);
  });

  it("an unknown artifact answers 404 ArtifactNotFound", async () => {
    const nb = await s.notebook(OWNER);
    const r = await convert(nb, randomUUID());
    expect(r.status).toBe(404);
    expect((r.json as { error: { code: string } }).error.code).toBe("ArtifactNotFound");
  });
});
