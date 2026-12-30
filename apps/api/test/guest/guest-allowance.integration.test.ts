import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  LocalObjectStorage,
  meterGuestCall,
  type StructuredGenerationInput,
} from "@everlast-lm/cloud";
import { GUEST_CALL_TOO_LARGE_MESSAGE } from "@everlast-lm/contracts";
import {
  createTestDatabase,
  seedReadySource,
  seedTestGuestInvitation,
  type TestDatabase,
} from "@everlast-lm/db/testing";
import { ChatService } from "../../src/chat/chat.service.ts";
import { ReadyWatcherService } from "../../src/source-guides/ready-watcher.service.ts";
import { SourceGuidesService } from "../../src/source-guides/source-guides.service.ts";
import {
  createTestApp,
  DeterministicQuizModel,
  DeterministicStructuredModel,
  type GroundedModel,
  type TestApp,
} from "../../src/testing/index.ts";

/**
 * [027-fair-guest-allowance] T011, T018, T020 — What uses a request, what only uses tokens, and that no path passes a
 * limit (FR-GA-05, FR-GA-07, FR-GC-01, FR-SI-01, NFR-SEC-02, Gate v4.7 #2, #3).
 */

/** Tokens per call, chosen so that each kind of call can be recognised in the sum. */
const TOKENS = {
  search: 1,
  answer: 10,
  guide: 100,
  overview: 1_000,
  followUps: 10_000,
  suggestions: 200,
  quiz: 2_000,
  grading: 20_000,
};
type Kind = keyof typeof TOKENS;

interface Account {
  userId: string;
  auth: Record<string, string>;
  notebookId: string;
  sourceId: string;
}

interface TurnMessage {
  id: string;
  kind: string;
}

describe("What a guest's allowance is used for (FR-GA-05, FR-GA-07)", () => {
  let db: TestDatabase;
  let app: TestApp;
  let root: string;
  let calls: Record<Kind, number>;
  let guides: SourceGuidesService;
  let watcher: ReadyWatcherService;
  let mode: "answer" | "refuse" | "clarify" | "fail" | "wait";
  let waiting: (() => void) | undefined;

  const metered = <T>(kind: Kind, send: () => Promise<T>): Promise<T> =>
    meterGuestCall(
      { request: kind, maxOutputTokens: 50, usage: () => ({ inputTokens: TOKENS[kind] }) },
      () => {
        calls[kind] += 1;
        return send();
      },
    );

  const embedder = {
    model: "test-embedder",
    embed: (texts: string[]) =>
      metered("search", () =>
        Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.02))),
      ),
  };

  const groundedModel: GroundedModel = {
    id: "test-grounded-model",
    generate: (input) =>
      metered("answer", async () => {
        if (mode === "fail") throw new Error("model failed");
        if (mode === "wait") {
          await new Promise<void>((resolve, reject) => {
            waiting = resolve;
            input.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
        }
        if (mode === "refuse") return { status: "not_in_sources", sentences: [] };
        if (mode === "clarify") {
          return {
            status: "clarify",
            sentences: [],
            clarification_question: "Which project do you mean?",
          };
        }
        return {
          status: "answered",
          sentences: [
            {
              text: "Grounded demo answer.",
              citations: [input.chunks[0]!.chunk_id],
              kind: "claim",
            },
          ],
        };
      }),
  };

  const structured = new DeterministicStructuredModel();
  const quiz = new DeterministicQuizModel();

  beforeAll(async () => {
    db = await createTestDatabase();
    root = mkdtempSync(join(tmpdir(), "everlast-guest-allowance-"));
    app = await createTestApp({
      databaseUrl: db.url,
      env: {
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "demo-owner@example.com",
        GUEST_SESSION_SECRET: randomUUID(),
      },
      overrides: {
        storage: new LocalObjectStorage({ root, publicBaseUrl: "http://127.0.0.1:8080" }),
        embedder,
        // The watcher for new sources runs only when a test starts it, so that it cannot change the sums.
        curationLimits: { readyWatcherIntervalMs: 3_600_000 },
        groundedModel,
        topicEmoji: { suggest: () => Promise.resolve(null) },
        structuredModel: {
          generateSourceGuide: (i) => metered("guide", () => structured.generateSourceGuide(i)),
          generateOverview: (i) => metered("overview", () => structured.generateOverview(i)),
          generateFollowUps: (i) => metered("followUps", () => structured.generateFollowUps(i)),
          generateReportSuggestions: (i) =>
            metered("suggestions", () => structured.generateReportSuggestions(i)),
        },
        learningModels: {
          quizModel: {
            id: quiz.id,
            extract: (input) => metered("quiz", () => quiz.extract(input)),
            compose: (input) => metered("quiz", () => quiz.compose(input)),
          },
        },
        quizGrader: {
          model: "test-grader",
          location: "eu",
          generateStructured: <T>(input: StructuredGenerationInput<T>) =>
            metered<T>("grading", () => {
              const parsed = input.schema.safeParse({ correct: true, rationale: "Same meaning." });
              return parsed.success
                ? Promise.resolve(parsed.data)
                : Promise.reject(new Error("unexpected schema"));
            }),
        },
      },
    });
    guides = app.app.get(SourceGuidesService);
    watcher = app.app.get(ReadyWatcherService);
  });

  afterAll(async () => {
    await app.close();
    await db.drop();
    rmSync(root, { recursive: true, force: true });
  });

  beforeEach(() => {
    mode = "answer";
    calls = {
      search: 0,
      answer: 0,
      guide: 0,
      overview: 0,
      followUps: 0,
      suggestions: 0,
      quiz: 0,
      grading: 0,
    };
  });

  async function request(
    auth: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) {
    const res = await fetch(`${app.baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json", ...auth },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, text, json: () => JSON.parse(text) as unknown };
  }

  async function account(
    kind: "guest" | "owner",
    limits: Parameters<typeof seedTestGuestInvitation>[1] = {},
  ): Promise<Account> {
    let auth: Record<string, string>;
    if (kind === "guest") {
      const { code } = await seedTestGuestInvitation(db.pool, limits);
      const redeemed = (await request({}, "POST", "/guest/redeem", { code })).json() as {
        session_token: string;
      };
      auth = { authorization: `Bearer ${redeemed.session_token}` };
      await request(auth, "POST", "/guest/disclaimer/accept", {
        acknowledged: true,
        disclaimer_version: "v1",
      });
    } else {
      auth = { authorization: `Bearer ${app.token(`owner-${randomUUID()}`)}` };
    }
    const { notebook } = (
      await request(auth, "POST", "/api/notebooks", { title: "Demo" })
    ).json() as { notebook: { id: string } };
    const { rows } = await db.pool.query<{ owner_id: string }>(
      "SELECT owner_id FROM notebooks WHERE id = $1",
      [notebook.id],
    );
    const userId = rows[0]!.owner_id;
    const { sourceId } = await seedReadySource(db.pool, userId, notebook.id, {
      title: "demo.txt",
      // Four facts, so that a quiz gets every type of question.
      pages: [
        "Everlast LM answers questions from the sources that the user selected.",
        "Each answer cites the 3 source passages that support it.",
        "Uploads may have 200 megabytes and 500,000 words.",
        "A notebook holds 50 sources from several file types.",
      ],
      embed: (texts) => Promise.resolve(texts.map(() => Array.from({ length: 768 }, () => 0.02))),
    });
    return { userId, auth, notebookId: notebook.id, sourceId };
  }

  async function ledger(userId: string) {
    const { rows } = await db.pool.query<{
      requests: number;
      held: number;
      tokens: number;
      reserved: number;
    }>(
      `SELECT requests_used AS requests, active_reservations AS held, tokens_used::int AS tokens,
              tokens_reserved::int AS reserved
       FROM guest_quota_ledgers WHERE guest_user_id = $1`,
      [userId],
    );
    return rows[0];
  }

  async function attemptCount(a: Account): Promise<number> {
    const { rows } = await db.pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM guest_quota_reservations WHERE guest_user_id = $1",
      [a.userId],
    );
    return rows[0]!.count;
  }

  const api = (a: Account, method: string, path: string, body?: unknown) =>
    request(a.auth, method, `/api/notebooks/${a.notebookId}${path}`, body);

  const scope = (a: Account) => ({ active_source_ids: [a.sourceId] });

  async function ask(a: Account, requestId: string = randomUUID()) {
    const res = await api(a, "POST", "/chat/turns", {
      request_id: requestId,
      message: "What does Everlast LM do?",
      ...scope(a),
    });
    const final = res.text
      .split("\n")
      .filter((line) => line.startsWith("data:") && line.includes('"messages"'))
      .map((line) => JSON.parse(line.slice(5)) as { messages: TurnMessage[] })
      .at(-1);
    return { status: res.status, answer: final?.messages.at(-1) };
  }

  /** Requests and tokens that `run` used, with nothing left open. */
  async function used(a: Account, run: () => Promise<unknown>) {
    const before = (await ledger(a.userId))!;
    await run();
    const after = (await ledger(a.userId))!;
    expect(after).toMatchObject({ held: 0, reserved: 0 });
    return { requests: after.requests - before.requests, tokens: after.tokens - before.tokens };
  }

  async function createQuiz(a: Account) {
    const created = await api(a, "POST", "/studio/artifacts", {
      plugin_type: "quiz",
      subtype: "default",
      request_id: randomUUID(),
      ...scope(a),
    });
    if (created.status !== 202) return { status: created.status, artifact: undefined };
    const { artifact } = created.json() as { artifact: { id: string } };
    interface Quiz {
      artifact: {
        id: string;
        status: string;
        payload_json: { questions: Array<{ id: string; type: string }> } | null;
      };
    }
    let current: Quiz["artifact"] | undefined;
    await expect
      .poll(async () => {
        current = ((await api(a, "GET", `/studio/artifacts/${artifact.id}`)).json() as Quiz)
          .artifact;
        return current.status;
      })
      .toMatch(/Completed|Failed/);
    await expect.poll(async () => (await ledger(a.userId))?.held ?? 0).toBe(0);
    return { status: created.status, artifact: current };
  }

  async function createNote(a: Account): Promise<string> {
    const created = await api(a, "POST", "/notes", {
      title: "Note",
      content_md: "Everlast LM is a demo.",
    });
    return (created.json() as { note: { id: string } }).note.id;
  }

  it("uses one request per answered question; refusals, questions back, errors and replays use none", async () => {
    const guest = await account("guest");
    const requestId = randomUUID();
    expect(await used(guest, () => ask(guest, requestId))).toEqual({
      requests: 1,
      tokens: TOKENS.search + TOKENS.answer,
    });
    expect(await used(guest, () => ask(guest, requestId))).toEqual({ requests: 0, tokens: 0 });

    for (const [next, kind] of [
      ["refuse", "refusal"],
      ["clarify", "clarification"],
    ] as const) {
      mode = next;
      let turn: Awaited<ReturnType<typeof ask>> | undefined;
      const use = await used(guest, async () => {
        turn = await ask(guest);
      });
      expect(turn?.answer?.kind).toBe(kind);
      expect(use).toEqual({ requests: 0, tokens: TOKENS.search + TOKENS.answer });
    }
    mode = "fail";
    const failed = await used(guest, () => ask(guest));
    expect(failed.requests).toBe(0);
    expect(failed.tokens).toBeGreaterThan(TOKENS.search);
  });

  it("uses no request for a cancelled question, and one when the reader leaves after the answer", async () => {
    const guest = await account("guest");
    mode = "wait";
    waiting = undefined;
    const cancelled = await used(guest, async () => {
      const turn = ask(guest);
      await expect.poll(() => waiting !== undefined).toBe(true);
      expect((await api(guest, "DELETE", "/chat")).status).toBe(200);
      expect((await turn).answer).toBeUndefined();
    });
    expect(cancelled.requests).toBe(0);

    mode = "answer";
    const left = await used(guest, async () => {
      const turn = app.app.get(ChatService).runTurn({
        ownerId: guest.userId,
        notebookId: guest.notebookId,
        message: "What does Everlast LM do?",
        activeSourceIds: [guest.sourceId],
        requestId: randomUUID(),
      });
      for await (const event of turn) if (event.type === "final") break;
    });
    expect(left.requests).toBe(1);
  });

  it("uses one request per note action and Studio item, including their search", async () => {
    const guest = await account("guest");
    const noteId = await createNote(guest);
    // The note becomes a source (1 embedding), the sources are searched (1), then the model answers.
    expect(
      await used(guest, () =>
        api(guest, "POST", "/notes/assistant", {
          request_id: randomUUID(),
          action: "related_ideas",
          note_ids: [noteId],
          ...scope(guest),
        }),
      ),
    ).toEqual({ requests: 1, tokens: 2 * TOKENS.search + TOKENS.answer });
    expect(calls).toMatchObject({ search: 2, answer: 1 });

    const item = await used(guest, async () => {
      expect((await createQuiz(guest)).artifact?.status).toBe("Completed");
    });
    expect(item).toEqual({ requests: 1, tokens: calls.quiz * TOKENS.quiz });
  });

  it("uses tokens but no request for the app's own calls, imports and quiz grading", async () => {
    const guest = await account("guest");
    const { answer } = await ask(guest);
    const quizItem = (await createQuiz(guest)).artifact!;
    const question = quizItem.payload_json!.questions.find((q) => q.type === "short_answer")!;
    const noteId = await createNote(guest);

    const own: Array<[Kind, () => Promise<{ status: number }>]> = [
      ["overview", () => api(guest, "POST", "/overview", scope(guest))],
      [
        "followUps",
        () => api(guest, "POST", `/chat/messages/${answer!.id}/follow-ups`, scope(guest)),
      ],
      [
        "search",
        () =>
          api(guest, "POST", "/notes/convert-to-source", {
            request_id: randomUUID(),
            note_ids: [noteId],
          }),
      ],
      [
        "grading",
        () =>
          api(guest, "POST", `/studio/artifacts/${quizItem.id}/grade`, {
            question_id: question.id,
            answer: "An answer in my own words",
          }),
      ],
    ];
    for (const [kind, run] of own) {
      const before = calls[kind];
      const use = await used(guest, async () => {
        expect((await run()).status, kind).toBeLessThan(300);
      });
      expect(calls[kind], kind).toBe(before + 1);
      expect(use, kind).toEqual({ requests: 0, tokens: TOKENS[kind] });
    }

    // The Source Guide starts in the background; the suggestions need it.
    const guide = await used(guest, async () => {
      await api(guest, "GET", `/sources/${guest.sourceId}/guide`);
      await expect.poll(() => calls.guide).toBeGreaterThan(0);
      await expect.poll(async () => (await ledger(guest.userId))?.reserved).toBe(0);
    });
    expect(guide.requests).toBe(0);
    expect(guide.tokens).toBeGreaterThanOrEqual(TOKENS.guide);
    await expect
      .poll(async () => (await api(guest, "GET", `/sources/${guest.sourceId}/guide`)).text)
      .toContain("GuideReady");
    expect(
      await used(guest, () => api(guest, "POST", "/studio/report-suggestions", scope(guest))),
    ).toEqual({ requests: 0, tokens: TOKENS.suggestions });
  });

  it("answers no more questions than the limit when many arrive at once (Gate v4.7 #2)", async () => {
    const guest = await account("guest", { maxAiRequests: 3 });
    const turns = await Promise.all(Array.from({ length: 10 }, () => ask(guest)));
    expect(turns.filter((t) => t.status === 200)).toHaveLength(3);
    expect(turns.filter((t) => t.status === 429)).toHaveLength(7);
    expect(await ledger(guest.userId)).toMatchObject({ requests: 3, held: 0, reserved: 0 });
  });

  it("never starts a call that could pass the token limit, also in parallel (Gate v4.7 #2)", async () => {
    const guest = await account("guest", { maxTotalTokens: 1_000 });
    // 900 of 1,000 tokens are used: one call of at most 56 tokens fits at a time.
    await db.pool.query(
      "UPDATE guest_quota_ledgers SET tokens_used = 900 WHERE guest_user_id = $1",
      [guest.userId],
    );
    const turns = await Promise.all(Array.from({ length: 6 }, () => ask(guest)));
    const end = (await ledger(guest.userId))!;
    expect(end).toMatchObject({ held: 0, reserved: 0 });
    expect(end.tokens).toBe(900 + calls.search * TOKENS.search + calls.answer * TOKENS.answer);
    expect(end.tokens).toBeLessThanOrEqual(1_000);
    expect(end.requests).toBe(turns.filter((t) => t.answer?.kind === "answer").length);
  });

  it("names the limit when the tokens run out during a question", async () => {
    const guest = await account("guest", { maxTotalTokens: 1_000 });
    await db.pool.query(
      "UPDATE guest_quota_ledgers SET tokens_used = 944 WHERE guest_user_id = $1",
      [guest.userId],
    );
    const turn = await api(guest, "POST", "/chat/turns", {
      request_id: randomUUID(),
      message: "What does Everlast LM do?",
      ...scope(guest),
    });
    expect(turn.text).toContain("GuestQuotaExceeded");
    expect(turn.text).toContain('"limit":"tokens","limit_reached":false');
    expect(turn.text).toContain(GUEST_CALL_TOO_LARGE_MESSAGE);
    expect(calls).toMatchObject({ search: 1, answer: 0 });
    expect(await ledger(guest.userId)).toMatchObject({ requests: 0, held: 0, reserved: 0 });
  });

  it("creates a Source Guide later when its call did not fit at first (FR-GA-05, FR-SI-02)", async () => {
    const guest = await account("guest", { maxTotalTokens: 1_000 });
    // Another call holds 60 of the last 100 tokens; the guide needs 55.
    await db.pool.query(
      "UPDATE guest_quota_ledgers SET tokens_used = 900, tokens_reserved = 60 WHERE guest_user_id = $1",
      [guest.userId],
    );
    const primary = `/sources/${guest.sourceId}/guide`;
    for (const path of [primary, `${primary}?language=de-DE`]) {
      expect((await api(guest, "GET", path)).text).toContain("GuidePending");
      await guides.idle();
      expect(calls.guide).toBe(0);
    }
    const { rows } = await db.pool.query("SELECT 1 FROM source_guides WHERE source_id = $1", [
      guest.sourceId,
    ]);
    expect(rows).toHaveLength(0);

    await db.pool.query(
      "UPDATE guest_quota_ledgers SET tokens_used = 0, tokens_reserved = 0 WHERE guest_user_id = $1",
      [guest.userId],
    );
    for (const path of [primary, `${primary}?language=de-DE`]) {
      await api(guest, "GET", path);
      await guides.idle();
      expect((await api(guest, "GET", path)).text).toContain("GuideReady");
    }
    expect(calls.guide).toBe(2);
  });

  it("keeps everything readable and starts no AI call once a limit is reached (Gate v4.7 #3)", async () => {
    const guest = await account("guest");
    const { answer } = await ask(guest);
    const quizItem = (await createQuiz(guest)).artifact!;
    const question = quizItem.payload_json!.questions.find((q) => q.type === "short_answer")!;
    const noteId = await createNote(guest);
    for (const limit of ["requests", "tokens"] as const) {
      await db.pool.query(
        limit === "requests"
          ? "UPDATE guest_quota_ledgers SET requests_used = max_ai_requests WHERE guest_user_id = $1"
          : "UPDATE guest_quota_ledgers SET requests_used = 1, tokens_used = max_total_tokens WHERE guest_user_id = $1",
        [guest.userId],
      );
      const before = { ...calls };
      const rejected = [
        await api(guest, "POST", "/chat/turns", {
          request_id: randomUUID(),
          message: "One more?",
          ...scope(guest),
        }),
        await api(guest, "POST", "/notes/assistant", {
          request_id: randomUUID(),
          action: "summarize",
          note_ids: [noteId],
          active_source_ids: [],
        }),
        await api(guest, "POST", "/notes/convert-to-source", {
          request_id: randomUUID(),
          note_ids: [noteId],
        }),
        await api(guest, "POST", "/studio/artifacts", {
          plugin_type: "quiz",
          subtype: "default",
          request_id: randomUUID(),
          ...scope(guest),
        }),
      ];
      for (const res of rejected) {
        expect(res.status).toBe(429);
        expect(res.json()).toMatchObject({
          error: { code: "GuestQuotaExceeded", details: { limit } },
        });
      }
      // T035: the overview names the limit as well.
      const overview = await api(guest, "POST", "/overview", scope(guest));
      expect(overview.status).toBe(429);
      expect(overview.json()).toMatchObject({ error: { details: { limit } } });
      await api(guest, "POST", `/chat/messages/${answer!.id}/follow-ups`, scope(guest));
      await api(guest, "GET", `/sources/${guest.sourceId}/guide`);
      await api(guest, "POST", "/studio/report-suggestions", scope(guest));
      // Grading falls back to comparing the text.
      const graded = await api(guest, "POST", `/studio/artifacts/${quizItem.id}/grade`, {
        question_id: question.id,
        answer: "Something else",
      });
      expect(graded.status).toBe(200);
      for (const path of ["/chat", "/notes", "/sources", `/studio/artifacts/${quizItem.id}`]) {
        expect((await api(guest, "GET", path)).status, path).toBe(200);
      }
      await guides.idle();
      expect(calls).toEqual(before);

      // The watcher for new sources must not start a guide for this guest either. It also serves other accounts.
      const attempts = await attemptCount(guest);
      const { tokens } = (await ledger(guest.userId))!;
      await watcher.tick();
      await watcher.idle();
      expect(await attemptCount(guest)).toBe(attempts);
      expect((await ledger(guest.userId))!.tokens).toBe(tokens);
    }
  });

  it("neither limits nor counts an owner account (NFR-SEC-02)", async () => {
    const owner = await account("owner");
    for (let i = 0; i < 3; i++) expect((await ask(owner)).answer?.kind).toBe("answer");
    expect((await createQuiz(owner)).artifact?.status).toBe("Completed");
    expect(await ledger(owner.userId)).toBeUndefined();
    const { rows } = await db.pool.query(
      "SELECT 1 FROM guest_quota_reservations WHERE guest_user_id = $1",
      [owner.userId],
    );
    expect(rows).toHaveLength(0);
  });

  it("rejects a guest's recording before it takes a source slot, and admits an owner's (FR-SI-01)", async () => {
    const upload = {
      files: [{ attempt_id: randomUUID(), file_name: "talk.mp3", declared_bytes: 1_000 }],
    };
    const guest = await account("guest");
    expect((await api(guest, "POST", "/sources/uploads", upload)).json()).toMatchObject({
      items: [{ admitted: false, error: { code: "GuestFileTypeUnavailable" } }],
    });
    const { rows } = await db.pool.query("SELECT 1 FROM sources WHERE notebook_id = $1", [
      guest.notebookId,
    ]);
    expect(rows).toHaveLength(1);
    const owner = await account("owner");
    expect((await api(owner, "POST", "/sources/uploads", upload)).json()).toMatchObject({
      items: [{ admitted: true }],
    });
  });
});
