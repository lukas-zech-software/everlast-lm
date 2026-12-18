import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { HashingTestEmbedder, LocalObjectStorage } from "@everlast-lm/cloud";
import { seedReadySource } from "@everlast-lm/db/testing";
import { deleteSource } from "@everlast-lm/db";
import {
  LATENCY_TABLE_PAGE,
  POPULATION_STDDEV_QUESTION,
} from "@everlast-lm/testkit/code-execution-fixtures";
import type { GroundedModel, GroundedModelInput } from "../src/cloud/tokens.ts";
import type { GroundedDraft } from "../src/chat/draft.ts";
import { readJson, type TestApi } from "./support.ts";
import {
  latencyComputeDraft,
  ScriptedSandbox,
  startCodeExecutionApi,
} from "./code-execution-support.ts";

/**
 * [010-code-execution-sandbox] T035 (API/v2 part) — Release v2 compatibility with computed chat messages
 * (FR-GC-08, FR-GC-05, FR-GC-06, FR-GC-09, FR-NM-02, DEV-04; spec FR-007, FR-010, FR-011).
 * Verifies that the chat history projection turns computed answers into `ChatMessage` for save-to-note,
 * feedback, and follow-ups without leaking `code_execution_trace` into `Note` records, refuses actions on
 * source-deleted messages, clears all thread state on Clear chat.
 */

class ScriptedModel implements GroundedModel {
  readonly id = "scripted-v2-compat-model";
  script: (input: GroundedModelInput) => Promise<GroundedDraft> | GroundedDraft = ({ chunks }) =>
    latencyComputeDraft(chunks, "pstdev");
  async generate(input: GroundedModelInput): Promise<GroundedDraft> {
    return this.script(input);
  }
}

let api: TestApi;
let storage: LocalObjectStorage;
const model = new ScriptedModel();
const sandbox = new ScriptedSandbox();
const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
const embed = (t: string[]) => embedder.embed(t);

beforeAll(async () => {
  storage = new LocalObjectStorage({
    root: await mkdtemp(join(tmpdir(), "everlast-ce-v2-")),
    publicBaseUrl: "http://127.0.0.1",
  });
  api = await startCodeExecutionApi({
    model,
    embedder,
    storage,
    sandbox,
    structuredModel: {
      generateSourceGuide({ source }) {
        return Promise.resolve({
          summary_md: `Summary of ${source.title}.`,
          key_topics: ["latency"],
          supporting_chunk_ids: [source.chunks[0]!.chunk_id],
        });
      },
      generateOverview({ sources }) {
        return Promise.resolve({
          overview_md: "Overview",
          starter_prompts: ["Prompt 1", "Prompt 2", "Prompt 3"],
          supporting_chunk_ids: [sources[0]!.chunks[0]!.chunk_id],
        });
      },
      generateFollowUps({ sources }) {
        return Promise.resolve({
          suggested_followups: [
            {
              text: "What is the sample standard deviation?",
              supporting_chunk_ids: [sources[0]!.chunks[0]!.chunk_id],
            },
          ],
        });
      },
      generateReportSuggestions: () => Promise.reject(new Error("not used")),
    },
  });
});

afterAll(async () => {
  await (api as TestApi | undefined)?.close();
});

beforeEach(() => {
  sandbox.reset();
  model.script = ({ chunks }) => latencyComputeDraft(chunks, "pstdev");
});

interface CompatMessage {
  id: string;
  code_execution_trace?: unknown;
}

async function setupComputedTurn(as: string) {
  const nbRes = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  const notebookId = (await readJson<{ notebook: { id: string } }>(nbRes)).notebook.id;
  const owner = (
    await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
      `local:${as}`,
    ])
  ).rows[0]!.id;
  const src = await seedReadySource(api.db.pool, owner, notebookId, {
    title: "Latency.pdf",
    pages: [LATENCY_TABLE_PAGE],
    embed,
  });

  const turnRes = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
    method: "POST",
    as,
    json: {
      message: POPULATION_STDDEV_QUESTION,
      active_source_ids: [src.sourceId],
      request_id: randomUUID(),
    },
  });
  const text = await turnRes.text();
  const final = JSON.parse(/event: final\ndata: (.+)/.exec(text)![1]!) as {
    messages: CompatMessage[];
  };
  const answer = final.messages[1]!;
  return { notebookId, owner, src, answer };
}

describe("T035 Release v2 compatibility with computed chat messages (FR-GC-08, FR-GC-09, FR-NM-02)", () => {
  it("CE-V2-01: saving a computed response to a note, rating it with feedback, and generating follow-ups succeed without leaking code_execution_trace into Note records", async () => {
    const { notebookId, src, answer } = await setupComputedTurn("v2-compat-1");
    expect(answer.code_execution_trace).toBeTruthy();

    // 1. Save computed response to note
    const saveRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/note`,
      {
        method: "POST",
        as: "v2-compat-1",
        json: { notebook_id: notebookId, message_id: answer.id },
      },
    );
    expect(saveRes.status).toBe(201);
    const saved = (
      await readJson<{ note: { content_md: string } & Record<string, unknown> }>(saveRes)
    ).note;
    expect(saved).toMatchObject({
      notebook_id: notebookId,
      source_message_id: answer.id,
      title: POPULATION_STDDEV_QUESTION,
      origin_type: "saved_response",
      read_only: true,
    });
    expect(saved.content_md).toContain("(Computed)[[1]]");
    expect(saved).not.toHaveProperty("code_execution_trace");
    expect(JSON.stringify(saved)).not.toContain("# FIXTURE:pstdev");

    // 2. Submit feedback on the computed message
    const fbRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/feedback`,
      {
        method: "POST",
        as: "v2-compat-1",
        json: { rating: "up" },
      },
    );
    expect(fbRes.status).toBe(200);
    expect(await readJson(fbRes)).toMatchObject({
      feedback: { message_id: answer.id, rating: "up" },
    });

    // 3. Generate follow-ups for the computed message
    const fuRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/follow-ups`,
      {
        method: "POST",
        as: "v2-compat-1",
        json: { active_source_ids: [src.sourceId] },
      },
    );
    expect(fuRes.status).toBe(200);
    const fu = await readJson<{ follow_ups: unknown[] }>(fuRes);
    expect(fu.follow_ups).toEqual([
      { text: "What is the sample standard deviation?", supporting_chunk_ids: [src.chunkIds[0]] },
    ]);
  });

  it("CE-V2-02: once a cited source of a computed message is deleted, projectVisibleMessages hides it from v2 readers so save-to-note, feedback and follow-ups cannot leak redacted content", async () => {
    const { notebookId, owner, src, answer } = await setupComputedTurn("v2-compat-2");
    const other = await seedReadySource(api.db.pool, owner, notebookId, {
      title: "Other.pdf",
      pages: [LATENCY_TABLE_PAGE],
      embed,
    });
    await deleteSource(api.db.pool, owner, notebookId, src.sourceId);

    // Save to note must return 404 MessageNotFound (hidden messages are filtered out of configureChatMessageReader)
    const saveRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/note`,
      {
        method: "POST",
        as: "v2-compat-2",
        json: { notebook_id: notebookId, message_id: answer.id },
      },
    );
    expect(saveRes.status).toBe(404);

    // Feedback must be rejected (422) because the message is no longer visible
    const fbRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/feedback`,
      {
        method: "POST",
        as: "v2-compat-2",
        json: { rating: "down" },
      },
    );
    expect(fbRes.status).toBe(422);

    // Follow-ups must return 404 MessageNotFound
    const fuRes = await api.fetch(
      `/api/notebooks/${notebookId}/chat/messages/${answer.id}/follow-ups`,
      {
        method: "POST",
        as: "v2-compat-2",
        json: { active_source_ids: [other.sourceId] },
      },
    );
    expect(fuRes.status).toBe(404);
  });

  it("CE-V2-03: DELETE /api/notebooks/:id/chat clears messages, traces, charts, feedback and follow-ups together under the owning app pool", async () => {
    const { notebookId, src, answer } = await setupComputedTurn("v2-compat-3");
    await api.fetch(`/api/notebooks/${notebookId}/chat/messages/${answer.id}/feedback`, {
      method: "POST",
      as: "v2-compat-3",
      json: { rating: "up" },
    });
    await api.fetch(`/api/notebooks/${notebookId}/chat/messages/${answer.id}/follow-ups`, {
      method: "POST",
      as: "v2-compat-3",
      json: { active_source_ids: [src.sourceId] },
    });

    const clearRes = await api.fetch(`/api/notebooks/${notebookId}/chat`, {
      method: "DELETE",
      as: "v2-compat-3",
    });
    expect(clearRes.status).toBe(200);

    const historyRes = await api.fetch(`/api/notebooks/${notebookId}/chat`, { as: "v2-compat-3" });
    expect((await readJson<{ messages: unknown[] }>(historyRes)).messages).toEqual([]);

    const remaining = await api.db.pool.query<{ n: number }>(
      `SELECT (SELECT count(*) FROM chart_artifacts WHERE notebook_id = $1 AND state = 'published')::int AS n,
              (SELECT count(*) FROM message_feedback WHERE notebook_id = $1)::int AS f,
              (SELECT count(*) FROM message_followups WHERE notebook_id = $1)::int AS u`,
      [notebookId],
    );
    expect(remaining.rows[0]).toEqual({ n: 0, f: 0, u: 0 });
  });
});
