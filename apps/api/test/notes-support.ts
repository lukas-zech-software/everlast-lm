import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  HashingTestEmbedder,
  LocalObjectStorage,
  type Embedder,
  type EmbeddingTask,
} from "@everlast-lm/cloud";
import { seedReadySource } from "@everlast-lm/db/testing";
import type { GroundedDraft, GroundedModel, GroundedModelInput } from "../src/cloud/tokens.ts";
import type { AppOverrides } from "../src/testing/index.ts";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/**
 * TEST-ONLY notes harness ([018-curation-text-studio] T027/T028, ported from v4.0-legacy
 * apps/api/test/notes-pg-support.ts): the real NestJS API over PostgreSQL with a hashing embedder, local versioned
 * storage and a grounded TEST DOUBLE that cites every retrieved chunk sharing a keyword with the question.
 */

/** Lexical test embedder whose document embeddings can be held open or made to fail. */
export class ControlledEmbedder implements Embedder {
  readonly model: string;
  private readonly inner = new HashingTestEmbedder({ NODE_ENV: "test" });
  private gate: Promise<void> | null = null;
  private release: (() => void) | null = null;
  failDocuments = false;
  documentCalls = 0;

  constructor() {
    this.model = this.inner.model;
  }

  hold(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }

  open(): void {
    this.release?.();
    this.gate = null;
    this.release = null;
  }

  async embed(texts: string[], task: EmbeddingTask): Promise<number[][]> {
    if (task === "RETRIEVAL_DOCUMENT") {
      this.documentCalls += 1;
      if (this.gate) await this.gate;
      if (this.failDocuments)
        throw new Error("embedding backend unavailable: secret upstream detail");
    }
    return this.inner.embed(texts);
  }
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface TurnCitation {
  badge_number: number;
  source_id: string;
  chunk_id: string;
  status: string;
  source_title: string | null;
  source_media_type: string | null;
}

export interface TurnMessage {
  id: string;
  role: "user" | "assistant";
  kind: string;
  content: string | null;
  citations: TurnCitation[];
}

class KeywordGroundedModel implements GroundedModel {
  readonly id = "keyword-test-model";
  calls: GroundedModelInput[] = [];
  generate(input: GroundedModelInput): Promise<GroundedDraft> {
    this.calls.push(input);
    const words = input.question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [];
    const hits = input.chunks.filter((c) => words.some((w) => c.text.toLowerCase().includes(w)));
    if (hits.length === 0) {
      return Promise.resolve({ status: "not_in_sources", missing_topic: "this", sentences: [] });
    }
    return Promise.resolve({
      status: "answered",
      sentences: hits
        .slice(0, 3)
        .map((c) => ({ text: c.text.trim(), citations: [c.chunk_id], kind: "claim" })),
    });
  }
}

export interface NotesApi {
  api: TestApi;
  embedder: ControlledEmbedder;
  model: KeywordGroundedModel;
  seedSources: (as: string, notebookId: string, count: number) => Promise<void>;
  call: (
    as: string,
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<{ status: number; json: unknown }>;
  userId: (as: string) => Promise<string>;
  notebook: (as: string) => Promise<string>;
  addText: (as: string, notebookId: string, text: string, title?: string) => Promise<string>;
  turn: (
    as: string,
    notebookId: string,
    question: string,
    sources: string[],
  ) => Promise<{ messages: TurnMessage[] }>;
  saveNote: (
    as: string,
    notebookId: string,
    messageId: string,
  ) => Promise<{ status: number; json: unknown }>;
  close: () => Promise<void>;
}

export async function startNotesApi(overrides: AppOverrides = {}): Promise<NotesApi> {
  const dir = await mkdtemp(join(tmpdir(), "everlast-notes-"));
  const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: "http://127.0.0.1:0" });
  const embedder = new ControlledEmbedder();
  const model = new KeywordGroundedModel();
  const api = await startTestApi({
    overrides: { embedder, storage, groundedModel: model, ...overrides },
  });
  const call: NotesApi["call"] = async (as, method, path, body) => {
    const res = await api.fetch(path, {
      method,
      as,
      ...(body === undefined ? {} : { json: body }),
    });
    const text = await res.text();
    return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
  };
  const userId = async (as: string) => {
    await api.fetch("/api/notebooks", { as });
    return (
      await api.db.pool.query<{ id: string }>("SELECT id FROM users WHERE subject = $1", [
        `local:${as}`,
      ])
    ).rows[0]!.id;
  };
  return {
    api,
    embedder,
    model,
    async seedSources(as, notebookId, count) {
      for (let i = 0; i < count; i++)
        await seedReadySource(api.db.pool, await userId(as), notebookId, {
          title: `Seed ${i}`,
          pages: [`Seed source ${i}`],
          embed: (t) => embedder.embed(t, "RETRIEVAL_DOCUMENT"),
        });
    },
    call,
    userId,
    async notebook(as) {
      const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
      return (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
    },
    async addText(as, notebookId, text, title = "Pasted text") {
      const seeded = await seedReadySource(api.db.pool, await userId(as), notebookId, {
        title,
        pages: [text],
        embed: (t) => embedder.embed(t, "RETRIEVAL_DOCUMENT"),
        mediaType: "copied_text",
      });
      return seeded.sourceId;
    },
    async turn(as, notebookId, question, sources) {
      const res = await api.fetch(`/api/notebooks/${notebookId}/chat/turns`, {
        method: "POST",
        as,
        json: { message: question, active_source_ids: sources, request_id: randomUUID() },
      });
      const text = await res.text();
      const final = text
        .split("\n\n")
        .filter((b) => b.startsWith("event: final"))
        .map((b) => JSON.parse(/^data: (.+)$/m.exec(b)![1]!) as { messages: TurnMessage[] })[0];
      if (!final) throw new Error(`turn failed: ${res.status} ${text.slice(0, 200)}`);
      return final;
    },
    saveNote(as, notebookId, messageId) {
      return call(as, "POST", `/api/notebooks/${notebookId}/chat/messages/${messageId}/note`, {
        notebook_id: notebookId,
        message_id: messageId,
      });
    },
    async close() {
      await api.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
