import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  requiredReportSections,
  StudioArtifactDtoSchema,
  StudioArtifactSummaryDtoSchema,
  type StudioReportPayload,
} from "@everlast-lm/contracts";
import { PostgresStudioArtifactRepository } from "@everlast-lm/db";
import { startTestApi } from "./support.ts";
import {
  HISTORY_TEXT,
  SECRET_MODEL_TEXT,
  startStudioApi,
  UNDATED_TEXT,
  type StudioApi,
} from "./studio-support.ts";

/**
 * [018-curation-text-studio] T047 — ported from v4.0-legacy apps/api/test/studio-artifacts.test.ts and the report
 * cases of studio-runtime.integration.test.ts / studio-pr161-list.test.ts (FR-ST-10, C-02, C-03, D12, D13, D16,
 * NFR-SEC-01). Ported changes (DEV-08): the real NestJS API over PostgreSQL replaces the hand-built route; the
 * envelope is `{ error: { code } }` with `EmptyScope` (400), `ValidationFailed` (422), `ArtifactNotFound` (404),
 * `RetryNotAllowed` (409); only `plugin_type: report` is accepted; `request_id` replays return the same artifact;
 * retry is allowed only from `Failed`. The `20 s` attempt deadline with at most two fast retries is characterized
 * by the moved `packages/studio/test/studio-vertex-report-model.test.ts` (Vertex adapter), not re-tested here.
 */

let s: StudioApi;
const OWNER = "studio-owner";
const INTRUDER = "studio-intruder";

beforeAll(async () => {
  s = await startStudioApi();
});
afterAll(async () => {
  await s.close();
});

async function notebookWith(...texts: string[]) {
  const nb = await s.notebook(OWNER);
  const ids: string[] = [];
  for (const [i, text] of texts.entries())
    ids.push(await s.addText(OWNER, nb, text, `Source ${i}`));
  return { nb, ids };
}

const reportOf = (artifact: { payload_json: unknown }) =>
  artifact.payload_json as StudioReportPayload;

describe("FR-ST-10: submit, list, get, delete", () => {
  it("returns 202 Queued with the captured snapshot; the inline job completes with every required section", async () => {
    s.report.mode = "ok";
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const requestId = randomUUID();
    const created = await s.createReport(OWNER, nb, {
      subtype: "briefing_doc",
      active_source_ids: ids,
      request_id: requestId,
    });
    expect(created.status).toBe(202);
    expect(StudioArtifactDtoSchema.parse(created.json.artifact)).toBeTruthy();
    expect(created.json.artifact).toMatchObject({
      status: "Queued",
      plugin_type: "report",
      subtype: "briefing_doc",
      attempt: 1,
      retry_of: null,
      payload_json: null,
      source_revisions_snapshot: [{ source_id: ids[0], revision: 1 }],
    });
    expect(created.json.artifact).not.toHaveProperty("owner_id");

    const replay = await s.createReport(OWNER, nb, {
      subtype: "briefing_doc",
      active_source_ids: ids,
      request_id: requestId,
    });
    expect(replay.status).toBe(202);
    expect(replay.json.artifact.id).toBe(created.json.artifact.id);

    const done = await s.settle(OWNER, nb, created.json.artifact.id);
    expect(done.status).toBe("Completed");
    const payload = reportOf(done);
    expect(payload.sections.map((x) => x.key)).toEqual(
      expect.arrayContaining([...requiredReportSections("briefing_doc")]),
    );
    expect(payload.citations.every((c) => c.source_id === ids[0] && c.revision === 1)).toBe(true);

    const list = await s.listArtifacts(OWNER, nb);
    expect(list).toHaveLength(1);
    expect(StudioArtifactSummaryDtoSchema.parse(list[0])).toEqual(list[0]);
    expect(list[0]).not.toHaveProperty("payload_json");
  });

  it("withholds a completed report after a source is deleted, including on request replay (C-02)", async () => {
    s.report.mode = "ok";
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const body = { subtype: "briefing_doc", active_source_ids: ids, request_id: randomUUID() };
    const created = await s.createReport(OWNER, nb, body);
    const done = await s.settle(OWNER, nb, created.json.artifact.id);
    expect(done.status).toBe("Completed");
    expect(
      (await s.api.fetch(`/api/notebooks/${nb}/sources/${ids[0]}`, { method: "DELETE", as: OWNER }))
        .ok,
    ).toBe(true);
    const detail = await s.api.fetch(`/api/notebooks/${nb}/studio/artifacts/${done.id}`, {
      as: OWNER,
    });
    expect(await detail.json()).toMatchObject({
      artifact: { title: done.title, payload_json: null },
      unavailable: { code: "SourceChanged" },
    });
    const replay = await s.createReport(OWNER, nb, body);
    expect(replay.json).toMatchObject({ artifact: { id: done.id, payload_json: null } });
  });

  it("all four templates complete with their stable section keys (Gate v2.0 #3 shape)", async () => {
    s.report.mode = "ok";
    const { nb, ids } = await notebookWith(HISTORY_TEXT, UNDATED_TEXT);
    for (const subtype of ["briefing_doc", "study_guide", "faq", "timeline"]) {
      const created = await s.createReport(OWNER, nb, { subtype, active_source_ids: ids });
      expect(created.status, subtype).toBe(202);
      const done = await s.settle(OWNER, nb, created.json.artifact.id);
      expect(done.status, subtype).toBe("Completed");
      const keys = reportOf(done).sections.map((x) => x.key);
      expect(keys, subtype).toEqual(expect.arrayContaining([...requiredReportSections(subtype)]));
    }
  });

  it("a Timeline over sources without dated events completes with the explicit notice and no invented dates", async () => {
    s.report.mode = "ok";
    const { nb, ids } = await notebookWith(UNDATED_TEXT);
    const created = await s.createReport(OWNER, nb, {
      subtype: "timeline",
      active_source_ids: ids,
    });
    const done = await s.settle(OWNER, nb, created.json.artifact.id);
    expect(done.status).toBe("Completed");
    const payload = reportOf(done);
    expect(payload.sections.map((x) => x.key)).toEqual(
      expect.arrayContaining(["events", "cast_of_characters"]),
    );
    expect(payload.content_md).toMatch(/no dated events/i);
    expect(payload.content_md).not.toMatch(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  });

  it("deletes an artifact (204), then answers 404 ArtifactNotFound", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const created = await s.createReport(OWNER, nb, { subtype: "faq", active_source_ids: ids });
    await s.settle(OWNER, nb, created.json.artifact.id);
    const path = `/api/notebooks/${nb}/studio/artifacts/${created.json.artifact.id}`;
    expect((await s.call(OWNER, "DELETE", path)).status).toBe(204);
    const again = await s.call(OWNER, "DELETE", path);
    expect(again.status).toBe(404);
    expect((again.json as { error: { code: string } }).error.code).toBe("ArtifactNotFound");
    expect((await s.call(OWNER, "GET", path)).status).toBe(404);
  });
});

describe("FR-ST-10, C-02: scope and request validation", () => {
  it("rejects an omitted or empty scope with 400 EmptyScope and queues nothing", async () => {
    const { nb } = await notebookWith(HISTORY_TEXT);
    for (const body of [{ subtype: "faq" }, { subtype: "faq", active_source_ids: [] }]) {
      const r = await s.createReport(OWNER, nb, body);
      expect(r.status).toBe(400);
      expect(r.json.error?.code).toBe("EmptyScope");
    }
    expect(await s.listArtifacts(OWNER, nb)).toEqual([]);
  });

  it("rejects unknown plugins, unknown subtypes and custom_prompt on a template with 422", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    for (const body of [
      { plugin_type: "podcast", subtype: "default", active_source_ids: ids },
      { subtype: "poster", active_source_ids: ids },
      { subtype: "faq", active_source_ids: ids, custom_prompt: "Focus on dates" },
      { subtype: "custom", active_source_ids: ids },
      { subtype: "faq", active_source_ids: ids, output_language: "xx-INVALID" },
    ]) {
      const r = await s.createReport(OWNER, nb, body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.json.error?.code).toBe("ValidationFailed");
    }
    expect(await s.listArtifacts(OWNER, nb)).toEqual([]);
  });

  it("a foreign notebook answers 403 before validation; a source of another notebook 403 InvalidScope", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const foreign = await s.createReport(INTRUDER, nb, { subtype: "nonsense" });
    expect(foreign.status).toBe(403);
    expect(foreign.json.error?.code).toBe("Forbidden");
    const other = await notebookWith(HISTORY_TEXT);
    const crossed = await s.createReport(OWNER, other.nb, {
      subtype: "faq",
      active_source_ids: ids,
    });
    expect(crossed.status).toBe(403);
    expect(crossed.json.error?.code).toBe("InvalidScope");
  });

  it("an artifact of another notebook answers 404 (no existence leak)", async () => {
    const a = await notebookWith(HISTORY_TEXT);
    const b = await notebookWith(HISTORY_TEXT);
    const created = await s.createReport(OWNER, a.nb, { subtype: "faq", active_source_ids: a.ids });
    const r = await s.getArtifact(OWNER, b.nb, created.json.artifact.id);
    expect(r.status).toBe(404);
    expect(r.json.error?.code).toBe("ArtifactNotFound");
  });
});

describe("D13, C-03: validation failures publish no payload", () => {
  // A composed report without a required section is refused by the moved report pipeline as InsufficientEvidence
  // (never padded); a published payload missing one fails the runner validator as CitationValidationFailed
  // (packages/studio/test/studio-validation.test.ts). Either way the job is Failed without payload.
  for (const [mode, code] of [
    ["invalid_citation", "CitationValidationFailed"],
    ["missing_section", "InsufficientEvidence"],
    ["insufficient", "InsufficientEvidence"],
  ] as const) {
    it(`${mode} → Failed ${code} without payload`, async () => {
      s.report.mode = mode;
      try {
        const { nb, ids } = await notebookWith(HISTORY_TEXT);
        const created = await s.createReport(OWNER, nb, {
          subtype: "briefing_doc",
          active_source_ids: ids,
        });
        const done = await s.settle(OWNER, nb, created.json.artifact.id);
        expect(done.status).toBe("Failed");
        expect(done.failure?.code).toBe(code);
        expect(done.payload_json).toBeNull();
      } finally {
        s.report.mode = "ok";
      }
    });
  }

  it("a model error is a GenerationError whose message, logs and body carry neither prompt nor model text (NFR-SEC-01)", async () => {
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
    );
    const prompt = "PRIVATE-PROMPT-0815 compare the treaties";
    s.report.mode = "throw_secret";
    try {
      const { nb, ids } = await notebookWith(HISTORY_TEXT);
      const created = await s.createReport(OWNER, nb, {
        subtype: "custom",
        custom_prompt: prompt,
        active_source_ids: ids,
      });
      expect(created.status).toBe(202);
      const done = await s.settle(OWNER, nb, created.json.artifact.id);
      expect(done.status).toBe("Failed");
      expect(done.failure?.code).toBe("GenerationError");
      const body = JSON.stringify(done.failure);
      expect(body).not.toContain(SECRET_MODEL_TEXT);
      expect(body).not.toContain("PRIVATE-PROMPT");
      expect(JSON.stringify(await s.listArtifacts(OWNER, nb))).not.toContain(SECRET_MODEL_TEXT);
    } finally {
      s.report.mode = "ok";
      for (const spy of spies) spy.mockRestore();
    }
    expect(logs.join("\n")).not.toContain(SECRET_MODEL_TEXT);
    expect(logs.join("\n")).not.toContain("PRIVATE-PROMPT");
  });
});

describe("C-02, C-03: snapshot fencing", () => {
  it("a captured source deleted before publication fails the job with SourceChanged and no payload", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT, UNDATED_TEXT);
    const parked = s.report.hold();
    const created = await s.createReport(OWNER, nb, { subtype: "faq", active_source_ids: ids });
    await parked;
    await s.api.db.pool.query("DELETE FROM sources WHERE id = $1", [ids[1]]);
    s.report.open();
    const done = await s.settle(OWNER, nb, created.json.artifact.id);
    expect(done.status).toBe("Failed");
    expect(done.failure?.code).toBe("SourceChanged");
    expect(done.payload_json).toBeNull();
  });

  it("revoked notebook access before publication fails the job with Unauthorized", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const parked = s.report.hold();
    const created = await s.createReport(OWNER, nb, { subtype: "faq", active_source_ids: ids });
    await parked;
    const other = await s.userId(INTRUDER);
    const owner = await s.userId(OWNER);
    await s.api.db.pool.query("UPDATE notebooks SET owner_id = $1 WHERE id = $2", [other, nb]);
    s.report.open();
    await new Promise((r) => setTimeout(r, 100));
    const repo = new PostgresStudioArtifactRepository(s.api.db.pool);
    let row = await repo.getById(created.json.artifact.id);
    for (let i = 0; i < 200 && (row?.status === "Queued" || row?.status === "Running"); i++) {
      await new Promise((r) => setTimeout(r, 25));
      row = await repo.getById(created.json.artifact.id);
    }
    expect(row?.status).toBe("Failed");
    expect(row?.failure?.code).toBe("Unauthorized");
    expect(row?.payload_json).toBeNull();
    await s.api.db.pool.query("UPDATE notebooks SET owner_id = $1 WHERE id = $2", [owner, nb]);
  });
});

describe("C-03: retry", () => {
  it("retries only a Failed artifact (409 RetryNotAllowed otherwise) with a fresh explicit scope", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT, UNDATED_TEXT);
    s.report.mode = "insufficient";
    const created = await s.createReport(OWNER, nb, {
      subtype: "briefing_doc",
      active_source_ids: ids,
    });
    const failed = await s.settle(OWNER, nb, created.json.artifact.id);
    s.report.mode = "ok";
    expect(failed.status).toBe("Failed");
    const path = `/api/notebooks/${nb}/studio/artifacts/${failed.id}/retry`;

    const empty = await s.call(OWNER, "POST", path, { request_id: randomUUID() });
    expect(empty.status).toBe(400);
    expect((empty.json as { error: { code: string } }).error.code).toBe("EmptyScope");

    const requestId = randomUUID();
    const retried = await s.call(OWNER, "POST", path, {
      active_source_ids: [ids[0]],
      request_id: requestId,
    });
    expect(retried.status).toBe(202);
    const next = (retried.json as { artifact: { id: string } }).artifact;
    expect(next).toMatchObject({
      attempt: 2,
      retry_of: failed.id,
      source_revisions_snapshot: [{ source_id: ids[0], revision: 1 }],
    });
    const replay = await s.call(OWNER, "POST", path, {
      active_source_ids: [ids[0]],
      request_id: requestId,
    });
    expect((replay.json as { artifact: { id: string } }).artifact.id).toBe(next.id);
    const done = await s.settle(OWNER, nb, next.id);
    expect(done.status).toBe("Completed");

    const notFailed = await s.call(
      OWNER,
      "POST",
      `/api/notebooks/${nb}/studio/artifacts/${done.id}/retry`,
      { active_source_ids: ids, request_id: randomUUID() },
    );
    expect(notFailed.status).toBe(409);
    expect((notFailed.json as { error: { code: string } }).error.code).toBe("RetryNotAllowed");
  });

  it("exposes no cancel action (404) and leaves the job untouched", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const created = await s.createReport(OWNER, nb, { subtype: "faq", active_source_ids: ids });
    const cancel = await s.call(
      OWNER,
      "POST",
      `/api/notebooks/${nb}/studio/artifacts/${created.json.artifact.id}/cancel`,
      {},
    );
    expect(cancel.status).toBe(404);
    expect((await s.settle(OWNER, nb, created.json.artifact.id)).status).toBe("Completed");
  });
});

describe("FR-UI-02: effective output language captured at submission", () => {
  it("uses Accept-Language without stored preferences; an explicit output_language wins; the model receives it", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    s.report.extractCalls = [];
    const de = await s.createReport(
      OWNER,
      nb,
      { subtype: "faq", active_source_ids: ids },
      { "accept-language": "de-DE,de;q=0.9" },
    );
    expect(de.json.artifact.output_language).toBe("de-DE");
    await s.settle(OWNER, nb, de.json.artifact.id);
    expect(s.report.extractCalls.at(-1)?.output_language).toBe("de-DE");
    const fr = await s.createReport(
      OWNER,
      nb,
      { subtype: "faq", active_source_ids: ids, output_language: "fr-FR" },
      { "accept-language": "de-DE" },
    );
    expect(fr.json.artifact.output_language).toBe("fr-FR");
    await s.settle(OWNER, nb, fr.json.artifact.id);
  });
});

describe("D16: restart sweep before listening", () => {
  it("marks reports left Queued/Running Failed (GenerationError) on the next start; Retry stays possible", async () => {
    const { nb, ids } = await notebookWith(HISTORY_TEXT);
    const owner = await s.userId(OWNER);
    const repo = new PostgresStudioArtifactRepository(s.api.db.pool);
    const snapshot = [{ source_id: ids[0]!, revision: 1 }];
    const base = {
      notebook_id: nb,
      owner_id: owner,
      subtype: "faq" as const,
      title: "FAQ",
      params_json: {},
      snapshot,
    };
    const queued = await repo.createQueued(base);
    const running = await repo.createQueued(base);
    await repo.markRunning(running.id);
    const restarted = await startTestApi({ db: s.api.db });
    try {
      for (const id of [queued.id, running.id]) {
        const row = await repo.getById(id);
        expect(row).toMatchObject({ status: "Failed", failure: { code: "GenerationError" } });
      }
      const retry = await restarted.fetch(
        `/api/notebooks/${nb}/studio/artifacts/${queued.id}/retry`,
        {
          method: "POST",
          as: OWNER,
          json: { active_source_ids: [ids[0]], request_id: randomUUID() },
        },
      );
      expect(retry.status).toBe(202);
    } finally {
      await restarted.close();
    }
  });
});
