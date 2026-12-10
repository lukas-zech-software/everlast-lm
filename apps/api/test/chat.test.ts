import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HashingTestEmbedder } from "@everlast-lm/cloud";
import { seedReadySource } from "@everlast-lm/db/testing";
import type { GroundedDraft, GroundedModel, GroundedModelInput } from "../src/cloud/tokens.ts";
import { AdkGroundedModel, ModelUnavailableError } from "../src/chat/model.ts";
import { startTestApi, readJson, type TestApi } from "./support.ts";

/**
 * specs/017 T028 — grounded chat over the real NestJS API, PostgreSQL and C-02 retrieval (FR-GC-01, FR-GC-02,
 * FR-GC-03, FR-WM-04, FR-PL-01, NFR-SEC-01, NFR-EVAL-04). Scripted TEST DOUBLE isolates pipeline guarantees.
 */

type Script = (input: GroundedModelInput) => Promise<GroundedDraft> | GroundedDraft;

class ScriptedModel implements GroundedModel {
  readonly id = "scripted-test-model";
  calls: GroundedModelInput[] = [];
  script: Script = () => ({ status: "not_in_sources", sentences: [] });

  async generate(input: GroundedModelInput): Promise<GroundedDraft> {
    this.calls.push(input);
    return this.script(input);
  }
}

/** Cites every retrieved chunk whose text shares a keyword with the question. */
const citeMatching: Script = ({ question, chunks }) => {
  const words = question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
  const hits = chunks.filter((c) => words.some((w) => c.text.toLowerCase().includes(w)));
  if (hits.length === 0)
    return { status: "not_in_sources", missing_topic: question.replace(/\?$/, ""), sentences: [] };
  return {
    status: "answered",
    sentences: hits.map((c) => ({ text: c.text, citations: [c.chunk_id], kind: "claim" as const })),
  };
};

let api: TestApi;
const model = new ScriptedModel();
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const embed = (t: string[]) => embedder.embed(t);

beforeAll(async () => {
  api = await startTestApi({
    overrides: {
      embedder,
      groundedModel: model,
    },
  });
});

afterAll(async () => {
  await (api as TestApi | undefined)?.close();
});

async function userId(as: string): Promise<string> {
  await api.fetch("/api/notebooks", { as });
  return (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
}

async function notebook(as: string): Promise<{ id: string; owner: string }> {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const body = await readJson<{ notebook: { id: string } }>(res);
  return { id: body.notebook.id, owner: await userId(as) };
}

interface CitationView {
  badge_number: number;
  source_id: string;
  source_title: string | null;
  status: string;
  snippet: string | null;
  locator: { page_number: number; physical_page: number; start_offset: number; end_offset: number };
}

interface ChatMessageView {
  id: string;
  role: string;
  kind?: string;
  content: string | null;
  unavailable_reason?: string | null;
  citations: CitationView[];
}

interface FinalPayload {
  messages: ChatMessageView[];
  replayed?: boolean;
}

interface ErrorPayload {
  error: { code: string; message: string };
  request_id?: string;
}

type SseEventData = FinalPayload | ErrorPayload | Record<string, unknown>;

interface SseEvent {
  event: string;
  data: SseEventData;
}

async function turn(
  as: string,
  nb: string,
  message: string,
  sources: string[],
  requestId = randomUUID(),
): Promise<{
  status: number;
  contentType: string;
  json?: ErrorPayload;
  events: SseEvent[];
  final?: FinalPayload;
  error?: ErrorPayload;
}> {
  const res = await api.fetch(`/api/notebooks/${nb}/chat/turns`, {
    method: "POST",
    as,
    json: { message, active_source_ids: sources, request_id: requestId },
  });
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.startsWith("application/json")) {
    return { status: res.status, contentType, json: await readJson<ErrorPayload>(res), events: [] };
  }
  const text = await res.text();
  const events: SseEvent[] = text
    .split("\n\n")
    .filter(Boolean)
    .map((block) => ({
      event: /^event: (.+)$/m.exec(block)![1]!,
      data: JSON.parse(/^data: (.+)$/m.exec(block)![1]!) as SseEventData,
    }));
  const finalEvent = events.find((e) => e.event === "final");
  const errorEvent = events.find((e) => e.event === "error");
  return {
    status: res.status,
    contentType,
    events,
    ...(finalEvent ? { final: finalEvent.data as FinalPayload } : {}),
    ...(errorEvent ? { error: errorEvent.data as ErrorPayload } : {}),
  };
}

describe("FR-GC-01 strict grounding", () => {
  it("CHAT-01: negative rejection — world-knowledge question gets the explicit refusal and no badges", async () => {
    const nb = await notebook("chat01");
    const guide = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      title: "Python_Style.md",
      pages: ["Use four spaces per indentation level.\n\nPrefer f-strings."],
      embed,
      mediaType: "text/markdown",
    });
    model.script = () => ({
      status: "not_in_sources",
      missing_topic: "the FIFA World Cup",
      sentences: [],
    });
    const { final } = await turn("chat01", nb.id, "Who won the FIFA World Cup in 2022?", [
      guide.sourceId,
    ]);
    const answer = final!.messages[1]!;
    expect(answer).toMatchObject({
      role: "assistant",
      kind: "refusal",
      content: "The selected sources do not contain information about the FIFA World Cup.",
      citations: [],
    });
  });

  it("CHAT-02: grounded synthesis across two sources cites both", async () => {
    const nb = await notebook("chat02");
    const s1 = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      title: "Servers.pdf",
      pages: ["Server Alpha runs on port 8080."],
      embed,
    });
    const s2 = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      title: "Security.pdf",
      pages: ["Port 8080 requires mTLS client certificates."],
      embed,
    });
    model.script = ({ chunks }) => {
      const a = chunks.find((c) => c.text.includes("Server Alpha"))!;
      const b = chunks.find((c) => c.text.includes("mTLS"))!;
      return {
        status: "answered",
        sentences: [
          { text: "Server Alpha runs on port 8080.", citations: [a.chunk_id], kind: "claim" },
          {
            text: "Port 8080 requires mTLS client certificates.",
            citations: [b.chunk_id],
            kind: "claim",
          },
        ],
      };
    };
    const { final } = await turn(
      "chat02",
      nb.id,
      "What security requirement applies to Server Alpha?",
      [s1.sourceId, s2.sourceId],
    );
    const answer = final!.messages[1]!;
    expect(answer.kind).toBe("answer");
    expect(answer.content).toBe(
      "Server Alpha runs on port 8080.[[1]] Port 8080 requires mTLS client certificates.[[2]]",
    );
    expect(
      answer.citations.map((c) => [c.badge_number, c.source_id, c.source_title, c.status]),
    ).toEqual([
      [1, s1.sourceId, "Servers.pdf", "available"],
      [2, s2.sourceId, "Security.pdf", "available"],
    ]);
    expect(answer.citations[0]!.snippet).toBe("Server Alpha runs on port 8080.");
    expect(answer.citations[1]!.locator).toEqual({
      page_number: 1,
      physical_page: 1,
      start_offset: 0,
      end_offset: 44,
    });
  });

  it("CHAT-03: an uncited historical turn that used a now-deselected source is excluded with its content", async () => {
    const nb = await notebook("chat03");
    const a = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      title: "A.pdf",
      pages: ["Alpha budget is 3M."],
      embed,
    });
    const b = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      title: "B.pdf",
      pages: ["Beta secret codename is ORCHID."],
      embed,
    });
    model.script = ({ chunks }) => {
      const alpha = chunks.find((c) => c.text.includes("Alpha"))!;
      return {
        status: "answered",
        sentences: [{ text: "Alpha budget is 3M.", citations: [alpha.chunk_id], kind: "claim" }],
      };
    };
    await turn("chat03", nb.id, "Tell me about alpha and beta", [a.sourceId, b.sourceId]);
    model.calls = [];
    model.script = citeMatching;
    await turn("chat03", nb.id, "What is the alpha budget?", [a.sourceId]);
    const call = model.calls.at(-1)!;
    expect(call.history).toEqual([]); // turn 1 used B (even though uncited) -> both halves excluded
    expect(call.chunks.every((c) => c.source_id === a.sourceId)).toBe(true);
    expect(JSON.stringify(call)).not.toContain("ORCHID");
    // Turn 2 itself only used A, so it becomes eligible history for the next A-only question.
    await turn("chat03", nb.id, "And again the alpha budget?", [a.sourceId]);
    expect(model.calls.at(-1)!.history).toHaveLength(1);
  });

  it("CHAT-04: empty/omitted scope 400, foreign source 403, non-Ready 409, message bounds 1..10,000 code points", async () => {
    const nb = await notebook("chat04");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, { pages: ["Some text."], embed });
    expect((await turn("chat04", nb.id, "hi", [])).status).toBe(400);
    const other = await notebook("chat04");
    const foreign = await seedReadySource(api.db.pool, other.owner, other.id, {
      pages: ["Other notebook."],
      embed,
    });
    const cross = await turn("chat04", nb.id, "hi", [s.sourceId, foreign.sourceId]);
    expect(cross.status).toBe(403);
    expect(cross.json!.error.code).toBe("InvalidScope");
    expect((await turn("chat04-x", nb.id, "hi", [s.sourceId])).status).toBe(403);
    await api.db.pool.query("UPDATE sources SET status = 'Processing' WHERE id = $1", [s.sourceId]);
    expect((await turn("chat04", nb.id, "hi", [s.sourceId])).status).toBe(409);
    await api.db.pool.query("UPDATE sources SET status = 'Ready' WHERE id = $1", [s.sourceId]);
    model.script = citeMatching;
    expect((await turn("chat04", nb.id, "   ", [s.sourceId])).status).toBe(422);
    expect((await turn("chat04", nb.id, "ü".repeat(10_001), [s.sourceId])).status).toBe(422);
    expect((await turn("chat04", nb.id, ` ${"ü".repeat(10_000)} `, [s.sourceId])).status).toBe(200);
    expect((await turn("chat04", nb.id, "?", [s.sourceId])).status).toBe(200);
  });

  it("FR-WM-04: cross-notebook isolation prevents 'OMEGA-991' retrieval leakage and rejects tampered foreign active_source_ids with 403 InvalidScope", async () => {
    const nbA = await notebook("wm04");
    const nbB = await notebook("wm04");
    const sA = await seedReadySource(api.db.pool, nbA.owner, nbA.id, {
      title: "Public.txt",
      pages: ["Routine operations manual for Notebook A."],
      embed,
      mediaType: "text/plain",
    });
    const sB = await seedReadySource(api.db.pool, nbB.owner, nbB.id, {
      title: "Confidential.txt",
      pages: ["OMEGA-991 secret codename is ZEPHYR-442 in Notebook B."],
      embed,
      mediaType: "text/plain",
    });

    model.calls = [];
    model.script = citeMatching;
    const { final } = await turn("wm04", nbA.id, "What is OMEGA-991's secret codename?", [
      sA.sourceId,
    ]);
    expect(final!.messages[1]!.kind).toBe("refusal");
    const call = model.calls.at(-1)!;
    expect(JSON.stringify({ chunks: call.chunks, history: call.history })).not.toContain(
      "ZEPHYR-442",
    );
    expect(JSON.stringify({ chunks: call.chunks, history: call.history })).not.toContain(
      "OMEGA-991",
    );
    expect(JSON.stringify(final)).not.toContain("ZEPHYR-442");

    const tampered = await turn("wm04", nbA.id, "What is OMEGA-991?", [sA.sourceId, sB.sourceId]);
    expect(tampered.status).toBe(403);
    expect(tampered.json!.error.code).toBe("InvalidScope");
  });
});

describe("FR-GC-02 / D13 verification and transport", () => {
  it("CHAT-05: draft citing non-existent 'chk_99999' is withheld; refusal published; no badges", async () => {
    const nb = await notebook("chat05");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      pages: ["Revenue was 10M."],
      embed,
    });
    model.script = ({ chunks }) => ({
      status: "answered",
      sentences: [
        { text: "Revenue was 10M.", citations: [chunks[0]!.chunk_id], kind: "claim" },
        { text: "Profit was 99M.", citations: ["chk_99999"], kind: "claim" },
      ],
    });
    const { events, final } = await turn("chat05", nb.id, "Revenue?", [s.sourceId]);
    expect(final!.messages[1]).toMatchObject({ kind: "refusal", citations: [] });
    expect(JSON.stringify(events)).not.toContain("Profit was 99M");
    const stored = await api.db.pool.query<{ content: string }>(
      "SELECT content FROM chat_messages WHERE notebook_id = $1 AND role = 'assistant'",
      [nb.id],
    );
    expect(stored.rows.map((r) => r.content).join()).not.toContain("99M");
  });

  it("CHAT-06: the stream carries only status events before the single final event", async () => {
    const nb = await notebook("chat06");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      pages: ["Kubernetes cluster has 12 nodes."],
      embed,
    });
    model.script = citeMatching;
    const { events } = await turn(
      "chat06",
      nb.id,
      "How many nodes does the kubernetes cluster have?",
      [s.sourceId],
    );
    expect(events.map((e) => e.event)).toEqual(["status", "status", "status", "final"]);
    expect(events.slice(0, 3).map((e) => Object.keys(e.data))).toEqual([
      ["phase"],
      ["phase"],
      ["phase"],
    ]);
  });

  it("CHAT-LOG-01 / FR-PL-01: a mid-stream model outage emits SSE event: error with envelope and logs only safe fields", async () => {
    const nb = await notebook("chatlog01");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, { pages: ["Text."], embed });
    model.script = () => {
      throw new ModelUnavailableError("Model error 403");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { status, contentType, events, final, error } = await turn(
        "chatlog01",
        nb.id,
        "Text?",
        [s.sourceId],
      );
      expect(status).toBe(200);
      expect(contentType).toContain("text/event-stream");
      expect(final).toBeUndefined();
      expect(events[0]!.event).toBe("status");
      expect(events.at(-1)!.event).toBe("error");
      expect(error!.error.code).toBe("RetryableFailure");
      expect(typeof error!.request_id).toBe("string");
      const lines = spy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(lines).toContainEqual(
        expect.objectContaining({
          scope: "chat.turn",
          cause_name: "ModelUnavailableError",
          cause_message: null,
        }),
      );
      // NFR-SEC-01: chat errors may quote the question or source chunks, so no message is logged.
      expect(JSON.stringify(lines)).not.toContain("Model error 403");
    } finally {
      spy.mockRestore();
    }
  });

  it("CHAT-07: model timeout/rate-limit yields the exact retry message and persists nothing", async () => {
    const nb = await notebook("chat07");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, { pages: ["Text."], embed });
    model.script = () => {
      throw new ModelUnavailableError("429");
    };
    const { error } = await turn("chat07", nb.id, "Text?", [s.sourceId]);
    expect(error!.error).toMatchObject({
      code: "RetryableFailure",
      message: "An error occurred while generating the response. Please try again.",
    });
    expect(
      (await api.db.pool.query("SELECT 1 FROM chat_messages WHERE notebook_id = $1", [nb.id]))
        .rowCount,
    ).toBe(0);
  });

  it("CHAT-08: a revision replaced during generation fails without publishing stale output", async () => {
    const nb = await notebook("chat08");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      pages: ["Stale fact."],
      embed,
    });
    model.script = async (input) => {
      await api.db.pool.query("UPDATE sources SET active_revision = 2 WHERE id = $1", [s.sourceId]);
      return citeMatching(input);
    };
    const { error } = await turn("chat08", nb.id, "Stale fact?", [s.sourceId]);
    expect(error!.error.code).toBe("SourceSnapshotInvalid");
    expect(
      (await api.db.pool.query("SELECT 1 FROM chat_messages WHERE notebook_id = $1", [nb.id]))
        .rowCount,
    ).toBe(0);
  });

  it("CHAT-09: replaying a request_id returns the same turn without duplicating messages", async () => {
    const nb = await notebook("chat09");
    const s = await seedReadySource(api.db.pool, nb.owner, nb.id, {
      pages: ["Replay safe."],
      embed,
    });
    model.script = citeMatching;
    const rid = randomUUID();
    const first = await turn("chat09", nb.id, "replay safe?", [s.sourceId], rid);
    const second = await turn("chat09", nb.id, "replay safe?", [s.sourceId], rid);
    expect(second.final!.replayed).toBe(true);
    expect(second.final!.messages.map((m) => m.id)).toEqual(first.final!.messages.map((m) => m.id));
    expect(
      (await api.db.pool.query("SELECT 1 FROM chat_messages WHERE notebook_id = $1", [nb.id]))
        .rowCount,
    ).toBe(2);
  });
});

describe("NFR-SEC-01 enterprise endpoint", () => {
  it("CHAT-16: the ADK adapter targets Vertex AI with ADC even when a developer API key is in the environment", () => {
    const previous = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "developer-key-must-not-be-used";
    try {
      const adapter = new AdkGroundedModel({
        project: "p",
        location: "europe-west4",
        model: "gemini-2.5-flash",
      });
      const client = adapter.llm.apiClient as unknown as {
        vertexai: boolean;
        apiKey?: string;
        location?: string;
      };
      expect(client.vertexai).toBe(true);
      expect(client.apiKey).toBeUndefined();
      expect(client.location).toBe("europe-west4");
    } finally {
      if (previous === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previous;
    }
  });
});
