import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type CapturedLogLines,
} from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T056 — each notebook action, performed once, adds exactly 1 to
 * `everlast.notebook.actions` and writes exactly 1 `everlast.usage` event for notebook N and user U; rejected and
 * rolled-back actions add nothing (US4 scenarios 1 and 3, SC-006, FR-022–FR-025, FR-WM-04, NFR-OBS-04). Models are
 * TEST DOUBLES.
 */

const telemetry = await createInMemoryTelemetry({ serviceName: "everlast-api" });
// Everything that loads `pg`, `express` or the app is imported after the SDK started (research R5).
const { HISTORY_TEXT, startStudioApi } = await import("../studio-support.ts");
const { LocalObjectStorage } = await import("@everlast-lm/cloud");
const { rawObjectName } = await import("../../src/sources/sources.service.ts");
type StudioApi = Awaited<ReturnType<typeof startStudioApi>>;

let s: StudioApi;
let logs: CapturedLogLines;
let storage: InstanceType<typeof LocalObjectStorage>;

beforeAll(async () => {
  storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-usage-")),
    publicBaseUrl: "http://127.0.0.1:0",
  });
  s = await startStudioApi({ storage });
});
afterAll(async () => {
  await (s as StudioApi | undefined)?.close();
  await telemetry.stop();
});
/** Drops every counter point and log line recorded so far (the setup's own notebook and source actions). */
async function resetUsage(): Promise<void> {
  (logs as CapturedLogLines | undefined)?.restore();
  await telemetry.reset();
  logs = captureLogLines();
}
beforeEach(resetUsage);
afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
});

interface Usage {
  action: string;
  notebookId: string;
  userId: string;
  outcome: string;
  extra: Record<string, unknown>;
}

/** Counter increments (delta points, summed) and usage log events since the last reset. */
async function usage(): Promise<{ counted: Usage[]; logged: Usage[] }> {
  const toUsage = (a: Record<string, unknown>): Usage => {
    const {
      "everlast.action": action,
      "everlast.notebook.id": notebookId,
      "user.id": userId,
      "everlast.outcome": outcome,
      ...rest
    } = a;
    const extra = Object.fromEntries(
      Object.entries(rest).filter(
        ([k]) => k.startsWith("everlast.source.") || k.startsWith("everlast.studio."),
      ),
    );
    return {
      action: String(action),
      notebookId: String(notebookId),
      userId: String(userId),
      outcome: String(outcome),
      extra,
    };
  };
  const counted = (await telemetry.metricPoints())
    .filter((p) => p.name === "everlast.notebook.actions")
    .flatMap((p) => Array.from({ length: p.value ?? 0 }, () => toUsage(p.attributes)));
  const logged = logs
    .entries()
    .filter((e) => e.event_name === "everlast.usage")
    .map((e) => toUsage(e));
  return { counted, logged };
}

async function expectExactly(
  expected: Array<Omit<Usage, "extra"> & { extra?: Record<string, unknown> }>,
) {
  const { counted, logged } = await usage();
  const normalise = (list: Usage[]) =>
    list.map((u) => JSON.stringify({ ...u, extra: u.extra })).sort();
  const wanted = expected.map((u) => ({ ...u, extra: u.extra ?? {} }));
  expect(normalise(counted)).toEqual(normalise(wanted));
  expect(normalise(logged)).toEqual(normalise(wanted));
}

describe("notebook usage (FR-022–FR-025)", () => {
  it("counts notebook created (not its idempotent replay), opened and deleted", async () => {
    const as = "usage01";
    const key = randomUUID();
    const created = await s.api.fetch("/api/notebooks", {
      method: "POST",
      as,
      headers: { "idempotency-key": key },
      json: {},
    });
    expect(created.status).toBe(201);
    const notebookId = ((await created.json()) as { notebook: { id: string } }).notebook.id;
    const replay = await s.api.fetch("/api/notebooks", {
      method: "POST",
      as,
      headers: { "idempotency-key": key },
      json: {},
    });
    expect(replay.status).toBeLessThan(300);
    expect((await s.call(as, "POST", `/api/notebooks/${notebookId}/opened`)).status).toBeLessThan(
      300,
    );
    expect((await s.call(as, "DELETE", `/api/notebooks/${notebookId}`)).status).toBeLessThan(300);
    const userId = await s.userId(as);
    await expectExactly([
      { action: "notebook.created", notebookId, userId, outcome: "none" },
      { action: "notebook.opened", notebookId, userId, outcome: "none" },
      { action: "notebook.deleted", notebookId, userId, outcome: "none" },
    ]);
  });

  it("counts sources added (text, upload, web import, notes → source) and removed, by media type", async () => {
    const as = "usage02";
    const notebookId = await s.notebook(as);
    const userId = await s.userId(as);
    await resetUsage();

    const text = await s.call(as, "POST", `/api/notebooks/${notebookId}/sources/text`, {
      attempt_id: randomUUID(),
      text: "Meeting notes: ship v1 on Friday.",
    });
    expect(text.status).toBe(201);
    const textSourceId = (text.json as { source: { id: string } }).source.id;

    const attempt = randomUUID();
    const bytes = Buffer.from("%PDF-1.4 minimal");
    const init = await s.call(as, "POST", `/api/notebooks/${notebookId}/sources/uploads`, {
      files: [{ attempt_id: attempt, file_name: "paper.pdf", declared_bytes: bytes.length }],
    });
    const item = (init.json as { items: Array<{ source: { id: string } }> }).items[0]!;
    // The browser's direct upload, written straight into the local storage double.
    await storage.write(rawObjectName(notebookId, item.source.id), bytes, "application/pdf");
    const done = await s.call(
      as,
      "POST",
      `/api/notebooks/${notebookId}/sources/${item.source.id}/complete`,
      {
        attempt_id: attempt,
      },
    );
    expect(done.status).toBe(200);
    // Completing twice is a replay: no second event.
    await s.call(as, "POST", `/api/notebooks/${notebookId}/sources/${item.source.id}/complete`, {
      attempt_id: attempt,
    });

    const web = await s.call(as, "POST", `/api/notebooks/${notebookId}/sources/import`, {
      attempt_id: randomUUID(),
      kind: "web",
      url: "https://intranet.example.test/page",
    });
    expect(web.status).toBeLessThan(300);

    const note = await s.call(as, "POST", `/api/notebooks/${notebookId}/notes`, {
      content_md: "Memo",
    });
    const noteId = (note.json as { note: { id: string } }).note.id;
    const converted = await s.call(
      as,
      "POST",
      `/api/notebooks/${notebookId}/notes/convert-to-source`,
      {
        note_ids: [noteId],
        request_id: randomUUID(),
      },
    );
    expect(converted.status).toBeLessThan(300);

    expect(
      (await s.call(as, "DELETE", `/api/notebooks/${notebookId}/sources/${textSourceId}`)).status,
    ).toBeLessThan(300);

    const { counted } = await usage();
    const sources = counted.filter((u) => u.action.startsWith("source."));
    expect(
      sources.map((u) => `${u.action}:${String(u.extra["everlast.source.media_type"])}`).sort(),
    ).toEqual(
      [
        "source.added:copied_text",
        "source.added:application/pdf",
        "source.added:text/html",
        "source.added:note_markdown",
        "source.removed:copied_text",
      ].sort(),
    );
    expect(sources.every((u) => u.notebookId === notebookId && u.userId === userId)).toBe(true);
    const { logged } = await usage();
    expect(logged.filter((u) => u.action.startsWith("source.")).length).toBe(sources.length);
  });

  it("counts chat turns as answered, refused and failed", async () => {
    const as = "usage03";
    const notebookId = await s.notebook(as);
    const userId = await s.userId(as);
    const sourceId = await s.addText(as, notebookId, HISTORY_TEXT);
    await resetUsage();
    await s.turn(as, notebookId, "When was the Peace of Westphalia signed?", [sourceId]);
    await s.turn(as, notebookId, "Zyxwvut qqqq unknown topic", [sourceId]);
    vi.spyOn(s.model, "generate").mockRejectedValueOnce(new Error("upstream unavailable"));
    const failed = await s.api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
      method: "POST",
      as,
      json: {
        message: "Peace of Westphalia again?",
        active_source_ids: [sourceId],
        request_id: randomUUID(),
      },
    });
    await failed.text();
    const chat = (await usage()).counted.filter((u) => u.action === "chat.turn");
    expect(chat.map((u) => u.outcome).sort()).toEqual(["answered", "failed", "refused"]);
    expect(chat.every((u) => u.notebookId === notebookId && u.userId === userId)).toBe(true);
  });

  it("counts a saved note and Studio requests, including a retry", async () => {
    const as = "usage04";
    const notebookId = await s.notebook(as);
    const userId = await s.userId(as);
    const sourceId = await s.addText(as, notebookId, HISTORY_TEXT);
    await resetUsage();
    expect(
      (await s.call(as, "POST", `/api/notebooks/${notebookId}/notes`, { content_md: "Memo" }))
        .status,
    ).toBe(201);

    s.report.mode = "throw_secret";
    const report = await s.createReport(as, notebookId, {
      subtype: "briefing_doc",
      active_source_ids: [sourceId],
    });
    expect(report.status).toBe(202);
    expect((await s.settle(as, notebookId, report.json.artifact.id)).status).toBe("Failed");
    s.report.mode = "ok";
    const retry = await s.call(
      as,
      "POST",
      `/api/notebooks/${notebookId}/studio/artifacts/${report.json.artifact.id}/retry`,
      { active_source_ids: [sourceId], request_id: randomUUID() },
    );
    expect(retry.status).toBe(202);
    const retried = (retry.json as { artifact: { id: string } }).artifact.id;
    expect((await s.settle(as, notebookId, retried)).status).toBe("Completed");

    const report2 = { "everlast.studio.artifact_type": "report" };
    await expectExactly([
      { action: "note.saved", notebookId, userId, outcome: "none" },
      { action: "studio.requested", notebookId, userId, outcome: "none", extra: report2 },
      { action: "studio.finished", notebookId, userId, outcome: "failed", extra: report2 },
      { action: "studio.requested", notebookId, userId, outcome: "none", extra: report2 },
      { action: "studio.finished", notebookId, userId, outcome: "completed", extra: report2 },
    ]);
  });

  it("adds nothing for a rejected or rolled-back action", async () => {
    const notebookId = await s.notebook("usage05");
    await resetUsage();
    // Another user opening N is rejected by authorization.
    expect(
      (await s.call("usage06", "POST", `/api/notebooks/${notebookId}/opened`)).status,
    ).toBeGreaterThanOrEqual(400);
    // Deleting a missing source rolls its transaction back.
    expect(
      (await s.call("usage05", "DELETE", `/api/notebooks/${notebookId}/sources/${randomUUID()}`))
        .status,
    ).toBeGreaterThanOrEqual(400);
    // Validation failure: a blank text source.
    expect(
      (
        await s.call("usage05", "POST", `/api/notebooks/${notebookId}/sources/text`, {
          attempt_id: randomUUID(),
          text: " ",
        })
      ).status,
    ).toBe(422);
    await expectExactly([]);
  });
});
