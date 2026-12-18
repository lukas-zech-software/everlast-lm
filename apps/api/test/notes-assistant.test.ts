import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteDto } from "@everlast-lm/contracts";
import type { GroundedDraft, GroundedModel, GroundedModelInput } from "../src/cloud/tokens.ts";
import { startNotesApi, type NotesApi, type TurnMessage } from "./notes-support.ts";

/**
 * [018-curation-text-studio] T058 — ported from v4.0-legacy apps/api/test/notes-assistant.test.ts (FR-NM-04,
 * FR-NM-03, C-02, D13, NFR-SEC-01). Real PostgreSQL, v1 ingestion of the note snapshot, a scripted grounded model
 * and the production verifier. Ported changes (DEV-08): the route is the SSE `runNoteAssistant`
 * (`status converting → synthesizing → final { messages, note_source_id }`), body fields `note_ids`, `action`,
 * `active_source_ids`, `request_id`; the empty comparison scope is `400 EmptyScope`; failures after the stream
 * started arrive as an `error` event.
 */

const NOTE_SECRET = "Deployment requires zero downtime";

/** Cites every chunk it receives; scriptable per test. */
class ScriptedModel implements GroundedModel {
  readonly id = "scripted-note-assistant";
  calls: GroundedModelInput[] = [];
  script: (input: GroundedModelInput) => Promise<GroundedDraft> = (input) =>
    Promise.resolve({
      status: "answered",
      sentences: input.chunks.map((c) => ({
        text: c.text.trim(),
        citations: [c.chunk_id],
        kind: "claim" as const,
      })),
    });
  generate(input: GroundedModelInput): Promise<GroundedDraft> {
    this.calls.push(input);
    return this.script(input);
  }
}

interface SseFrame {
  event: string;
  data: unknown;
}
interface FinalFrame {
  messages: TurnMessage[];
  note_source_id: string | null;
}

let n: NotesApi;
const model = new ScriptedModel();
const OWNER = "assistant-owner";

beforeAll(async () => {
  n = await startNotesApi({ groundedModel: model });
});
afterAll(async () => {
  await n.close();
});
beforeEach(() => {
  model.calls = [];
  model.script = new ScriptedModel().script;
});

function parseFrames(text: string): SseFrame[] {
  return text
    .split("\n\n")
    .filter((b) => b.startsWith("event: "))
    .map((b) => ({
      event: /^event: (.+)$/m.exec(b)?.[1] ?? "",
      data: JSON.parse(/^data: (.+)$/m.exec(b)?.[1] ?? "null") as unknown,
    }));
}

async function run(
  nb: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<{ status: number; frames: SseFrame[]; json: unknown; text: string }> {
  const res = await n.api.fetch(`/api/notebooks/${nb}/notes/assistant`, {
    method: "POST",
    as: OWNER,
    headers,
    json: { request_id: randomUUID(), active_source_ids: [], ...body },
  });
  const text = await res.text();
  const sse = res.headers.get("content-type")?.startsWith("text/event-stream") ?? false;
  return {
    status: res.status,
    frames: sse ? parseFrames(text) : [],
    json: sse || !text ? null : (JSON.parse(text) as unknown),
    text,
  };
}

const finalOf = (frames: SseFrame[]) =>
  frames.find((f) => f.event === "final")?.data as FinalFrame | undefined;
const errorOf = (frames: SseFrame[]) =>
  (frames.find((f) => f.event === "error")?.data as { error: { code: string } } | undefined)?.error
    .code;
const codeOf = (json: unknown) => (json as { error: { code: string } }).error.code;

async function note(nb: string, title: string, content: string): Promise<NoteDto> {
  const res = await n.call(OWNER, "POST", `/api/notebooks/${nb}/notes`, {
    title,
    content_md: content,
  });
  return (res.json as { note: NoteDto }).note;
}

async function slots(nb: string) {
  const res = await n.call(OWNER, "GET", `/api/notebooks/${nb}/notes`);
  return (res.json as { source_slots: { used: number; limit: number } }).source_slots;
}

async function chatMessages(nb: string) {
  const res = await n.call(OWNER, "GET", `/api/notebooks/${nb}/chat`);
  return (res.json as { messages: TurnMessage[] }).messages;
}

async function setup() {
  const nb = await n.notebook(OWNER);
  const ext = await n.addText(OWNER, nb, "Migration requires a 4-hour maintenance window.");
  const a = await note(nb, "A", `${NOTE_SECRET}.`);
  const b = await note(nb, "B", "Beta idea about rollouts.");
  return { nb, ext, ids: [a.id, b.id] };
}

describe("FR-NM-04: Note Assistant actions over the note snapshot", () => {
  it("summarize converts, synthesizes and publishes a validated chat turn cited to the note-source", async () => {
    const { nb, ext, ids } = await setup();
    const r = await run(nb, { action: "summarize", note_ids: ids, active_source_ids: [ext] });
    expect(r.status).toBe(200);
    expect(r.frames.map((f) => f.event)).toEqual(["status", "status", "final"]);
    expect(r.frames.slice(0, 2).map((f) => (f.data as { phase: string }).phase)).toEqual([
      "converting",
      "synthesizing",
    ]);
    const final = finalOf(r.frames);
    expect(final?.note_source_id).toEqual(expect.any(String));
    expect(model.calls).toHaveLength(1);
    // Summarize/Outline read the note-source alone, even when sources are selected (FR-016).
    expect(model.calls[0]?.chunks.every((c) => c.source_id === final?.note_source_id)).toBe(true);
    expect(model.calls[0]?.task).toMatch(/summar/i);
    const [question, answer] = final?.messages ?? [];
    expect(question).toMatchObject({ role: "user" });
    expect(answer).toMatchObject({ role: "assistant", kind: "answer" });
    expect(answer?.citations.length).toBeGreaterThan(0);
    expect(answer?.citations.every((c) => c.source_media_type === "note_markdown")).toBe(true);
    expect((await chatMessages(nb)).map((m) => m.id)).toEqual(final?.messages.map((m) => m.id));
    expect((await slots(nb)).used).toBe(2);
  });

  it("outline also reads only the note-source", async () => {
    const { nb, ext, ids } = await setup();
    const r = await run(nb, { action: "outline", note_ids: ids, active_source_ids: [ext] });
    const final = finalOf(r.frames);
    expect(model.calls[0]?.chunks.every((c) => c.source_id === final?.note_source_id)).toBe(true);
    expect(model.calls[0]?.task).toMatch(/outline/i);
  });

  it("related ideas and critique add the explicitly selected sources", async () => {
    const { nb, ext, ids } = await setup();
    for (const action of ["related_ideas", "critique"]) {
      model.calls = [];
      const r = await run(nb, { action, note_ids: ids, active_source_ids: [ext] });
      const final = finalOf(r.frames);
      const sources = new Set(model.calls[0]?.chunks.map((c) => c.source_id));
      expect(sources).toEqual(new Set([ext, final?.note_source_id]));
      const kinds = new Set(final?.messages[1]?.citations.map((c) => c.source_media_type));
      expect(kinds).toEqual(new Set(["note_markdown", "copied_text"]));
    }
  });

  it("related ideas and critique without a selected source answer 400 EmptyScope with no conversion or model call", async () => {
    const { nb, ids } = await setup();
    for (const action of ["related_ideas", "critique"]) {
      const r = await run(nb, { action, note_ids: ids, active_source_ids: [] });
      expect(r.status).toBe(400);
      expect(codeOf(r.json)).toBe("EmptyScope");
    }
    expect(model.calls).toHaveLength(0);
    expect((await slots(nb)).used).toBe(1);
  });

  it("answers in the effective output language", async () => {
    const { nb, ids } = await setup();
    await run(nb, { action: "summarize", note_ids: ids }, { "accept-language": "de-DE" });
    expect(model.calls[0]?.preferences?.output_language).toBe("de-DE");
  });

  it("a request_id replay returns the published turn without a second model call", async () => {
    const { nb, ids } = await setup();
    const request_id = randomUUID();
    const first = finalOf(
      (await run(nb, { action: "summarize", note_ids: ids, request_id })).frames,
    );
    const again = finalOf(
      (await run(nb, { action: "summarize", note_ids: ids, request_id })).frames,
    );
    expect(model.calls).toHaveLength(1);
    expect(again?.messages.map((m) => m.id)).toEqual(first?.messages.map((m) => m.id));
  });

  it("a refusal is published as a refusal", async () => {
    const { nb, ids } = await setup();
    model.script = () =>
      Promise.resolve({ status: "not_in_sources", missing_topic: "x", sentences: [] });
    const final = finalOf((await run(nb, { action: "summarize", note_ids: ids })).frames);
    expect(final?.messages[1]).toMatchObject({ role: "assistant", kind: "refusal" });
  });
});

describe("FR-NM-04: note-source reuse", () => {
  it("reuses the note-source for the same notes at the same revisions without a new slot", async () => {
    const { nb, ids } = await setup();
    const first = finalOf((await run(nb, { action: "summarize", note_ids: ids })).frames);
    const used = (await slots(nb)).used;
    const second = finalOf(
      (await run(nb, { action: "outline", note_ids: [...ids].reverse() })).frames,
    );
    expect(first?.note_source_id).toEqual(expect.any(String));
    expect(second?.note_source_id).toBe(first?.note_source_id);
    expect((await slots(nb)).used).toBe(used);
  });

  it("an edited note creates one new note-source and takes one slot", async () => {
    const { nb, ids } = await setup();
    const first = finalOf((await run(nb, { action: "summarize", note_ids: ids })).frames);
    const used = (await slots(nb)).used;
    await n.call(OWNER, "PATCH", `/api/notebooks/${nb}/notes/${ids[0]}`, {
      content_md: "Edited body.",
      revision: 1,
    });
    const second = finalOf((await run(nb, { action: "summarize", note_ids: ids })).frames);
    expect(second?.note_source_id).not.toBe(first?.note_source_id);
    expect((await slots(nb)).used).toBe(used + 1);
  });
});

describe("FR-NM-04: validation and failures", () => {
  it("validates selection size, action and note ownership before any conversion", async () => {
    const { nb, ids } = await setup();
    const many = Array.from({ length: 51 }, () => randomUUID());
    expect((await run(nb, { action: "summarize", note_ids: many })).status).toBe(422);
    expect((await run(nb, { action: "summarize", note_ids: [] })).status).toBe(422);
    expect((await run(nb, { action: "rewrite", note_ids: ids })).status).toBe(422);
    const missing = await run(nb, { action: "summarize", note_ids: [randomUUID()] });
    expect(missing.status).toBe(404);
    expect(codeOf(missing.json)).toBe("NoteNotFound");
    const other = await n.notebook(OWNER);
    const foreignNote = await note(other, "Other", "Other notebook body.");
    expect((await run(nb, { action: "summarize", note_ids: [foreignNote.id] })).status).toBe(404);
    expect(model.calls).toHaveLength(0);
    expect((await slots(nb)).used).toBe(1);
  });

  it("a foreign notebook answers 403", async () => {
    const { nb, ids } = await setup();
    const res = await n.api.fetch(`/api/notebooks/${nb}/notes/assistant`, {
      method: "POST",
      as: "someone-else",
      json: { action: "summarize", note_ids: ids, active_source_ids: [], request_id: randomUUID() },
    });
    expect(res.status).toBe(403);
  });

  it("an exhausted quota fails the conversion with no model call", async () => {
    const { nb, ids } = await setup();
    await n.seedSources(OWNER, nb, 49);
    const r = await run(nb, { action: "summarize", note_ids: ids });
    expect(errorOf(r.frames)).toBe("SourceQuotaExceeded");
    expect(model.calls).toHaveLength(0);
    expect((await slots(nb)).used).toBe(50);
  });

  it("a failed conversion makes no model call and releases the slot", async () => {
    const { nb, ids } = await setup();
    n.embedder.failDocuments = true;
    try {
      const r = await run(nb, { action: "summarize", note_ids: ids });
      expect(errorOf(r.frames)).toBe("RetryableFailure");
    } finally {
      n.embedder.failDocuments = false;
    }
    expect(model.calls).toHaveLength(0);
    expect((await slots(nb)).used).toBe(1);
  });

  it("a comparison source deleted mid-run publishes nothing", async () => {
    const { nb, ext, ids } = await setup();
    model.script = async (input) => {
      await n.api.db.pool.query("DELETE FROM sources WHERE id = $1", [ext]);
      return new ScriptedModel().script(input);
    };
    const r = await run(nb, { action: "related_ideas", note_ids: ids, active_source_ids: [ext] });
    expect(errorOf(r.frames)).toBe("SourceSnapshotInvalid");
    expect(await chatMessages(nb)).toHaveLength(0);
  });

  it("logs and error events never contain note content or model output", async () => {
    const { nb, ids } = await setup();
    const logs: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) =>
      vi.spyOn(console, k).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(" "));
      }),
    );
    model.script = (input) => Promise.reject(new Error(`model echoed: ${input.chunks[0]?.text}`));
    try {
      const r = await run(nb, { action: "summarize", note_ids: ids });
      expect(errorOf(r.frames)).toBeDefined();
      expect(r.text).not.toContain(NOTE_SECRET);
    } finally {
      for (const s of spies) s.mockRestore();
    }
    expect(logs.join("\n")).not.toContain(NOTE_SECRET);
  });
});
