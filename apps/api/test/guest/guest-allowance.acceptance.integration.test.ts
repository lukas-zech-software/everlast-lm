import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createVertexStructuredGenerationFromEnv,
  LocalObjectStorage,
  VertexEmbedder,
  type VertexConfig,
} from "@everlast-lm/cloud";
import { acceptReceivedSource, reserveSources } from "@everlast-lm/db";
import {
  createTestDatabase,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { createWorkerHandler } from "@everlast-lm/worker";
import { AdkGroundedModel, createTestApp, type TestApp } from "../../src/testing/index.ts";

/**
 * [027-fair-guest-allowance] T002 — How many questions can a guest ask after one real upload with the default limits?
 * (FR-GA-07, Gate v4.7 #1). The real worker, API and AI adapters run; only Google's responses are stand-ins.
 *
 * Token sizes per answer: 3,900 for the answer and 1,300 for the follow-up suggestions. They are above the highest
 * averages that the pricing report of 18 to 23 December 2026 allows (research R7).
 */
const ANSWER = { input: 3_400, output: 500 };
const FOLLOW_UPS = { input: 1_100, output: 200 };
const OWN_CALL = { input: 1_100, output: 200 };

const VERTEX: VertexConfig = { project: "everlast-test", location: "europe-west4" };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

interface GenerateRequest {
  contents: unknown;
  config?: Record<string, unknown>;
}

const usage = (tokens: { input: number; output: number }) => ({
  promptTokenCount: tokens.input,
  candidatesTokenCount: tokens.output,
});

const chunkIdIn = (request: GenerateRequest): string => {
  const text = JSON.stringify(request.contents);
  const at = text.indexOf("chunk_id");
  return UUID.exec(text.slice(Math.max(0, at)))?.[0] ?? "";
};

/** Flash-Lite stand-in: a valid Source Guide, overview or follow-up answer, depending on the requested schema. */
function structuredResponse(request: GenerateRequest) {
  const schema = JSON.stringify(request.config?.responseSchema ?? {});
  const supporting_chunk_ids = [chunkIdIn(request)];
  if (schema.includes("suggested_followups")) {
    return {
      text: JSON.stringify({
        suggested_followups: [
          "What else is planned?",
          "Who is responsible?",
          "When does it end?",
        ].map((text) => ({ text, supporting_chunk_ids })),
      }),
      usageMetadata: usage(FOLLOW_UPS),
    };
  }
  if (schema.includes("starter_prompts")) {
    return {
      text: JSON.stringify({
        overview_md: "The source describes a demo project.",
        starter_prompts: ["What is planned?", "Who is responsible?", "When does it end?"],
        supporting_chunk_ids,
      }),
      usageMetadata: usage(OWN_CALL),
    };
  }
  return {
    text: JSON.stringify({
      summary_md: "The source describes a demo project. It lists its steps.",
      key_topics: ["Demo project", "Steps", "Schedule"],
      supporting_chunk_ids,
    }),
    usageMetadata: usage(OWN_CALL),
  };
}

function groundedModel(): AdkGroundedModel {
  const model = new AdkGroundedModel({ ...VERTEX, model: "gemini-test-flash" });
  Object.defineProperty(model.llm, "apiClient", {
    value: {
      vertexai: true,
      models: {
        generateContent: (request: GenerateRequest) =>
          Promise.resolve({
            candidates: [
              {
                content: {
                  role: "model",
                  parts: [
                    {
                      text: JSON.stringify({
                        status: "answered",
                        sentences: [
                          {
                            text: "The project has several steps.",
                            citations: [chunkIdIn(request)],
                            kind: "claim",
                          },
                        ],
                      }),
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: usage(ANSWER),
          }),
      },
    },
  });
  return model;
}

const embedder = () =>
  new VertexEmbedder({
    client: {
      models: {
        embedContent: ({ contents }: { contents: string[] }) =>
          Promise.resolve({
            embeddings: contents.map((text) => ({
              values: Array.from({ length: 768 }, () => 0.02),
              statistics: { tokenCount: Math.ceil(text.length / 4) },
            })),
          }),
      },
    } as unknown as ConstructorParameters<typeof VertexEmbedder>[0]["client"],
  });

const DOCUMENT = Array.from(
  { length: 220 },
  (_, i) => `Step ${i + 1} of the demo project prepares part ${i + 1} and checks its result.`,
).join("\n\n");

describe("Guest allowance with default limits (FR-GA-07, Gate v4.7 #1)", () => {
  let db: TestDatabase;
  let app: TestApp;
  let root: string;
  let storage: LocalObjectStorage;

  beforeAll(async () => {
    db = await createTestDatabase();
    root = mkdtempSync(join(tmpdir(), "everlast-allowance-"));
    storage = new LocalObjectStorage({ root, publicBaseUrl: "http://127.0.0.1:8080" });
    const structured = createVertexStructuredGenerationFromEnv(
      { VERTEX_PROJECT: VERTEX.project },
      () => ({
        models: {
          generateContent: (request: unknown) =>
            Promise.resolve(structuredResponse(request as GenerateRequest)),
        },
      }),
    )!;
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: randomUUID(),
      },
      overrides: {
        storage,
        embedder: embedder(),
        structuredModel: structured,
        topicEmoji: { suggest: () => Promise.resolve("📘") },
        groundedModel: groundedModel(),
        curationLimits: { readyWatcherIntervalMs: 50 },
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(root, { recursive: true, force: true });
  });

  async function call(auth: Record<string, string>, path: string, body: unknown) {
    return fetch(`${app.baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify(body),
    });
  }

  async function ledger(userId: string) {
    const { rows } = await db.pool.query<{ requests_used: number; tokens_used: string }>(
      "SELECT requests_used, tokens_used FROM guest_quota_ledgers WHERE guest_user_id = $1",
      [userId],
    );
    return { requests: rows[0]!.requests_used, tokens: Number(rows[0]!.tokens_used) };
  }

  async function openAttempts(userId: string): Promise<number> {
    const { rows } = await db.pool.query<{ open: number }>(
      `SELECT count(*)::int AS open FROM guest_quota_reservations
       WHERE guest_user_id = $1 AND status = 'reserved'`,
      [userId],
    );
    return rows[0]!.open;
  }

  it("answers as many questions as the request limit says", async () => {
    const guest = await seedTestGuestInvitation(db.pool);
    const redeemed = (await (await call({}, "/guest/redeem", { code: guest.code })).json()) as {
      session_token: string;
      quota: { max_requests: number; max_tokens: number };
    };
    expect(redeemed.quota).toMatchObject({ max_requests: 30, max_tokens: 200_000 });
    const auth = { authorization: `Bearer ${redeemed.session_token}` };
    await call(auth, "/guest/disclaimer/accept", { acknowledged: true, disclaimer_version: "v1" });
    const created = (await (await call(auth, "/api/notebooks", { title: "Demo" })).json()) as {
      notebook: { id: string };
    };
    const notebookId = created.notebook.id;

    // One real upload through the worker.
    const attemptId = randomUUID();
    const bytes = Buffer.from(DOCUMENT, "utf8");
    const [reserved] = await reserveSources(db.pool, guest.guestUserId, notebookId, [
      {
        attempt_id: attemptId,
        title: "project.txt",
        media_type: "text/plain",
        declared_bytes: bytes.length,
      },
    ]);
    const sourceId = reserved!.source!.id;
    const objectName = `notebooks/${notebookId}/sources/${sourceId}/raw`;
    const written = await storage.write(objectName, bytes, "text/plain");
    await acceptReceivedSource(db.pool, {
      sourceId,
      attemptId,
      actualBytes: written.size,
      objectName,
      objectGeneration: written.generation,
    });
    const worker = createWorkerHandler(
      {
        pool: db.pool,
        storage,
        embedder: embedder(),
        ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
      },
      { GUEST_ACCESS_ENABLED: "true" },
    );
    await worker.drain();

    // The Source Guide and the topic emoji follow the upload; then the notebook opens and loads its overview.
    await expect
      .poll(
        async () => {
          const { rows } = await db.pool.query<{ features: string[] | null }>(
            `SELECT array_agg(DISTINCT feature) AS features FROM guest_quota_reservations
             WHERE guest_user_id = $1 AND status <> 'reserved'`,
            [guest.guestUserId],
          );
          return rows[0]!.features ?? [];
        },
        { timeout: 10_000 },
      )
      .toEqual(expect.arrayContaining(["ingestion", "source_guide", "topic_emoji"]));
    const overview = await call(auth, `/api/notebooks/${notebookId}/overview`, {
      active_source_ids: [sourceId],
    });
    expect(overview.status).toBe(200);
    const beforeFirstQuestion = await ledger(guest.guestUserId);

    let answered = 0;
    let blockedStatus = 0;
    while (answered < 60) {
      const turn = await call(auth, `/api/notebooks/${notebookId}/chat/turns`, {
        request_id: randomUUID(),
        message: `What does step ${answered + 1} prepare?`,
        active_source_ids: [sourceId],
      });
      const text = await turn.text();
      if (turn.status !== 200) {
        blockedStatus = turn.status;
        break;
      }
      const final = text
        .split("\n")
        .filter((line) => line.startsWith("data:") && line.includes('"messages"'))
        .map(
          (line) => JSON.parse(line.slice(5)) as { messages: Array<{ id: string; kind: string }> },
        )
        .at(-1);
      const answer = final?.messages.at(-1);
      expect(answer?.kind).toBe("answer");
      answered += 1;
      // The interface asks for follow-up suggestions after every answer.
      await call(auth, `/api/notebooks/${notebookId}/chat/messages/${answer!.id}/follow-ups`, {
        active_source_ids: [sourceId],
      });
    }

    const end = await ledger(guest.guestUserId);
    console.info(
      `ALLOWANCE requests before first question=${beforeFirstQuestion.requests} answers=${answered} ` +
        `blocked=${blockedStatus} requests=${end.requests} tokens=${end.tokens}`,
    );
    expect(blockedStatus).toBe(429);
    expect(answered).toBe(30);
    expect(beforeFirstQuestion.requests).toBe(0);
    expect(end.requests).toBe(30);
    expect(end.tokens).toBeLessThanOrEqual(200_000);
    expect(await openAttempts(guest.guestUserId)).toBe(0);
  }, 90_000);
});
