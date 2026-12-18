import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  captureLogLines,
  createInMemoryTelemetry,
  type CapturedLogLines,
} from "@everlast-lm/testkit/telemetry";

/**
 * [021-observability-telemetry] T030 — no user content leaves the process through telemetry (US1 scenario 5, FR-030,
 * SC-002, NFR-SEC-01, NFR-OBS-01). Unique markers go into the prompt, source chunks, notebook and source titles, a
 * file name, a web-source URL path and query, note text and model output. A chat turn, a Studio report, a web-source
 * import and note saves run against the real API and PostgreSQL; models are TEST DOUBLES. Every exported span name,
 * attribute, event, link and resource attribute, every metric attribute value and every captured log line is scanned;
 * the filter is on (production default), so a leak means a registry, allowlist or call-site bug — never a test to
 * relax.
 */

const telemetry = await createInMemoryTelemetry({
  serviceName: "everlast-api",
  env: { GCP_PROJECT_ID: "everlast-test" },
});
const { HISTORY_TEXT, startStudioApi, SECRET_MODEL_TEXT } = await import("../studio-support.ts");
type StudioApi = Awaited<ReturnType<typeof startStudioApi>>;

const MARK = {
  prompt: "ZQPROMPT7731",
  chunk: "ZQCHUNK7732",
  notebookTitle: "ZQNBTITLE7733",
  sourceTitle: "ZQSRCTITLE7734",
  fileName: "ZQFILENAME7735",
  urlPath: "ZQURLPATH7736",
  urlQuery: "ZQURLQUERY7737",
  note: "ZQNOTE7738",
};
const MARKERS = [...Object.values(MARK), SECRET_MODEL_TEXT];
const AS = "redaction01";

let s: StudioApi;
let logs: CapturedLogLines;

beforeAll(async () => {
  s = await startStudioApi();
});
afterAll(async () => {
  await (s as StudioApi | undefined)?.close();
  await telemetry.stop();
});

function serialise(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? String(v) : v));
}

describe("telemetry redaction (FR-030, SC-002)", () => {
  it("exports 0 markers in spans, metrics and logs across chat, Studio, web import and notes", async () => {
    logs = captureLogLines();
    try {
      const nb = await s.notebook(AS);
      expect(
        (
          await s.call(AS, "PATCH", `/api/notebooks/${nb}`, {
            title: `Notebook ${MARK.notebookTitle}`,
          })
        ).status,
      ).toBe(200);
      const sourceId = await s.addText(
        AS,
        nb,
        `${MARK.chunk} ${HISTORY_TEXT}`,
        `Source ${MARK.sourceTitle}`,
      );

      const upload = await s.call(AS, "POST", `/api/notebooks/${nb}/sources/uploads`, {
        files: [
          { attempt_id: randomUUID(), file_name: `${MARK.fileName}.pdf`, declared_bytes: 1024 },
        ],
      });
      expect(upload.status).toBe(200);

      const web = await s.call(AS, "POST", `/api/notebooks/${nb}/sources/import`, {
        attempt_id: randomUUID(),
        kind: "web",
        url: `https://intranet.example.test/${MARK.urlPath}?q=${MARK.urlQuery}`,
      });
      expect(web.status).toBeLessThan(500);

      const turn = await s.turn(AS, nb, `${MARK.prompt} When was the Peace of Westphalia signed?`, [
        sourceId,
      ]);
      const answer = turn.messages.find((m) => m.role === "assistant") ?? turn.messages.at(-1)!;
      expect((await s.saveNote(AS, nb, answer.id)).status).toBeLessThan(300);
      expect(
        (
          await s.call(AS, "POST", `/api/notebooks/${nb}/notes`, {
            content_md: `Memo ${MARK.note}`,
          })
        ).status,
      ).toBe(201);

      s.report.mode = "ok";
      const report = await s.createReport(AS, nb, {
        subtype: "briefing_doc",
        active_source_ids: [sourceId],
      });
      expect(report.status).toBe(202);
      expect((await s.settle(AS, nb, report.json.artifact.id)).status).toBe("Completed");
      // An upstream error that quotes model output (`SECRET_MODEL_TEXT`) must not leak either.
      s.report.mode = "throw_secret";
      const failing = await s.createReport(AS, nb, {
        subtype: "briefing_doc",
        active_source_ids: [sourceId],
      });
      expect(failing.status).toBe(202);
      expect((await s.settle(AS, nb, failing.json.artifact.id)).status).toBe("Failed");
    } finally {
      logs.restore();
    }

    const spans = telemetry.spans();
    expect(spans.length).toBeGreaterThan(0);
    const exported = serialise(
      spans.map((span) => ({
        name: span.name,
        attributes: span.attributes,
        events: span.events,
        links: span.links,
        status: span.status,
        resource: span.resource.attributes,
      })),
    );
    const metrics = serialise((await telemetry.metricPoints()).map((p) => [p.name, p.attributes]));
    const logText = logs.lines().join("\n");
    for (const marker of MARKERS) {
      expect(exported, `span leak: ${marker}`).not.toContain(marker);
      expect(metrics, `metric leak: ${marker}`).not.toContain(marker);
      expect(logText, `log leak: ${marker}`).not.toContain(marker);
    }
  });
});
