import { describe, expect, it } from "vitest";
import type { GoogleGenAI } from "@google/genai";
import {
  AppError,
  GUEST_CALL_TOO_LARGE_MESSAGE,
  type GuestQuotaGate,
} from "@everlast-lm/contracts";
import { captureLogLines } from "@everlast-lm/testkit/telemetry";
import {
  createVertexStructuredGenerationFromEnv,
  getGuestMaxOutputTokens,
  meterGuestCall,
  openGuestAttempt,
  VertexEmbedder,
  type GenerateContentRequest,
} from "../src/index.ts";
import { VertexTopicEmojiClient } from "../src/topic-emoji.ts";

/**
 * [027-fair-guest-allowance] T005 — Every AI adapter reserves the largest possible token use before it sends a call
 * and counts the reported use afterwards (FR-GA-05).
 */

interface Finished {
  reserved: number;
  inputTokens: number;
  outputTokens: number;
}

/** In-memory gate with the token rule of the ledger. */
function fakeGate(limit = 200_000) {
  const state = {
    used: 0,
    reserved: 0,
    reservations: [] as number[],
    finished: [] as Finished[],
    ended: [] as boolean[],
    features: [] as string[],
  };
  const gate: GuestQuotaGate = {
    getLimitsForUser: () => Promise.resolve(null),
    assertAvailable: () => Promise.resolve(),
    beginAttempt: ({ feature }) => {
      state.features.push(feature);
      return Promise.resolve({ attemptId: "attempt", maxOutputTokens: 2_048 });
    },
    reserveTokens: ({ tokens }) => {
      if (state.used + state.reserved + tokens > limit) return Promise.resolve(false);
      state.reserved += tokens;
      state.reservations.push(tokens);
      return Promise.resolve(true);
    },
    finishTokens: ({ reserved, inputTokens, outputTokens }) => {
      state.reserved -= reserved;
      state.used += inputTokens + outputTokens;
      state.finished.push({ reserved, inputTokens, outputTokens });
      return Promise.resolve();
    },
    endAttempt: ({ counted }) => {
      state.ended.push(counted);
      return Promise.resolve();
    },
  };
  return { gate, state };
}

const open = (gate: GuestQuotaGate | undefined) =>
  openGuestAttempt(gate, { userId: "guest", feature: "chat", holdsRequest: true });

const quotaError: unknown = expect.objectContaining({
  code: "GuestQuotaExceeded",
  status: 429,
  message: GUEST_CALL_TOO_LARGE_MESSAGE,
  // The call did not fit; smaller ones may, so the limit is not reported as reached (FR-008, FR-014).
  details: { limit: "tokens", limit_reached: false },
});

describe("Metering of guest AI calls (FR-GA-05)", () => {
  it("reserves request bytes plus output limit before the call and counts the reported tokens", async () => {
    const { gate, state } = fakeGate();
    const attempt = await open(gate);
    const request = { contents: "Größe: 😀" };
    const result = await attempt.run(() => {
      expect(getGuestMaxOutputTokens()).toBe(2_048);
      return meterGuestCall(
        { request, maxOutputTokens: 512, usage: () => ({ inputTokens: 40, outputTokens: 9 }) },
        () => {
          expect(state.reserved).toBe(Buffer.byteLength(JSON.stringify(request)) + 512);
          return Promise.resolve("done");
        },
      );
    });
    expect(result).toBe("done");
    expect(state).toMatchObject({ used: 49, reserved: 0 });
    await attempt.end({ counted: true });
    await attempt.end({ counted: false });
    expect(state.ended).toEqual([true]);
  });

  it("asks for the exact number near the limit, and sends nothing when it does not fit", async () => {
    const { gate, state } = fakeGate(1_000);
    const attempt = await open(gate);
    let sent = 0;
    const call = (exact: number) =>
      attempt.run(() =>
        meterGuestCall(
          {
            request: "x".repeat(4_000),
            maxOutputTokens: 100,
            countInput: () => Promise.resolve(exact),
            usage: () => ({ inputTokens: exact, outputTokens: 10 }),
          },
          () => {
            sent += 1;
            return Promise.resolve("ok");
          },
        ),
      );
    await call(700);
    expect(state.reservations).toEqual([800]);
    await expect(call(700)).rejects.toEqual(quotaError);
    expect(sent).toBe(1);
    expect(state).toMatchObject({ used: 710, reserved: 0 });
  });

  it("counts large requests exactly, so that parallel calls do not block each other", async () => {
    const { gate, state } = fakeGate();
    const attempt = await open(gate);
    await attempt.run(() =>
      Promise.all(
        Array.from({ length: 3 }, () =>
          meterGuestCall(
            {
              request: "x".repeat(120_000),
              maxOutputTokens: 2_048,
              countInput: () => Promise.resolve(30_000),
              usage: () => ({ inputTokens: 30_000, outputTokens: 1_000 }),
            },
            () => Promise.resolve(null),
          ),
        ),
      ),
    );
    expect(state.reservations).toEqual([32_048, 32_048, 32_048]);
  });

  it("sends nothing when the exact number is needed but cannot be read", async () => {
    const { gate, state } = fakeGate(1_000);
    const attempt = await open(gate);
    let sent = 0;
    await expect(
      attempt.run(() =>
        meterGuestCall(
          {
            request: "x".repeat(4_000),
            countInput: () => Promise.reject(new Error("counter unavailable")),
            usage: () => undefined,
          },
          () => {
            sent += 1;
            return Promise.resolve(null);
          },
        ),
      ),
    ).rejects.toThrow("counter unavailable");
    expect(sent).toBe(0);
    expect(state.reserved).toBe(0);
  });

  it("counts the input and the whole output limit when the use is unknown, and nothing when Google rejected the call", async () => {
    const { gate, state } = fakeGate();
    const attempt = await open(gate);
    const run = (send: () => Promise<unknown>) =>
      attempt.run(() =>
        meterGuestCall(
          { request: "x".repeat(400), maxOutputTokens: 50, usage: () => undefined },
          send,
        ),
      );
    await run(() => Promise.resolve(null));
    await expect(run(() => Promise.reject(new Error("timed out")))).rejects.toThrow("timed out");
    await expect(
      run(() => Promise.reject(Object.assign(new Error("busy"), { status: 429 }))),
    ).rejects.toThrow("busy");
    expect(state.finished).toEqual([
      { reserved: 450, inputTokens: 100, outputTokens: 50 },
      { reserved: 450, inputTokens: 100, outputTokens: 50 },
      { reserved: 450, inputTokens: 0, outputTokens: 0 },
    ]);
    expect(state.reserved).toBe(0);
  });

  it("counts the exact input of an aborted call when it is known (FR-GA-05)", async () => {
    const { gate, state } = fakeGate();
    const attempt = await open(gate);
    const send = () => Promise.reject(new DOMException("aborted", "AbortError"));
    await expect(
      attempt.run(() =>
        meterGuestCall(
          {
            request: "x".repeat(60_000),
            maxOutputTokens: 50,
            countInput: () => Promise.resolve(20_000),
            usage: () => undefined,
          },
          send,
        ),
      ),
    ).rejects.toThrow("aborted");
    expect(state.finished).toEqual([{ reserved: 20_050, inputTokens: 20_000, outputTokens: 50 }]);
  });

  it("reports the reached limit even when a library replaced the error", async () => {
    const { gate } = fakeGate(10);
    const attempt = await open(gate);
    await expect(
      attempt.run(async () => {
        await meterGuestCall({ request: "too long for it", usage: () => undefined }, () =>
          Promise.resolve(null),
        ).catch(() => undefined);
        throw new Error("Model error UNKNOWN");
      }),
    ).rejects.toEqual(quotaError);
  });

  it("does nothing outside a guest attempt and for owner accounts", async () => {
    const usage = () => ({ inputTokens: 5, outputTokens: 5 });
    await expect(
      meterGuestCall({ request: "x", usage }, () => Promise.resolve("ok")),
    ).resolves.toBe("ok");
    const { gate, state } = fakeGate();
    const ownerGate: GuestQuotaGate = { ...gate, beginAttempt: () => Promise.resolve(null) };
    for (const attempt of [await open(undefined), await open(ownerGate)]) {
      expect(attempt.maxOutputTokens).toBeUndefined();
      await attempt.run(() => meterGuestCall({ request: "x", usage }, () => Promise.resolve("ok")));
      await attempt.end({ counted: true });
    }
    expect(state).toMatchObject({ reservations: [], finished: [], ended: [] });
  });
});

describe("AI adapters inside a guest attempt (FR-GA-05)", () => {
  it("meters structured generation and counts instructions, contents and schema", async () => {
    const { gate, state } = fakeGate();
    const requests: GenerateContentRequest[] = [];
    const client = createVertexStructuredGenerationFromEnv({ VERTEX_PROJECT: "p" }, () => ({
      models: {
        generateContent: (request) => {
          requests.push(request);
          expect(state.reservations).toHaveLength(1);
          return Promise.resolve({
            text: "not json",
            usageMetadata: { promptTokenCount: 70, candidatesTokenCount: 8, thoughtsTokenCount: 2 },
          });
        },
      },
    }))!;
    const attempt = await open(gate);
    // A failed answer still counts its tokens.
    await expect(
      attempt.run(() =>
        client.generateFollowUps({ answer: "a", sources: [], output_language: "en" }),
      ),
    ).rejects.toThrow();
    expect(requests[0]?.config.maxOutputTokens).toBe(2_048);
    expect(state.reservations[0]).toBeGreaterThanOrEqual(
      Buffer.byteLength(JSON.stringify(requests[0])) + 2_048,
    );
    expect(state.finished[0]).toMatchObject({ inputTokens: 70, outputTokens: 10 });
  });

  it("uses Google's exact count for structured generation near the limit", async () => {
    const { gate, state } = fakeGate(8_000);
    const counted: unknown[] = [];
    const client = createVertexStructuredGenerationFromEnv({ VERTEX_PROJECT: "p" }, () => ({
      models: {
        generateContent: () =>
          Promise.resolve({
            text: JSON.stringify({ suggested_followups: [] }),
            usageMetadata: { promptTokenCount: 2_000, candidatesTokenCount: 10 },
          }),
        countTokens: (request: unknown) => {
          counted.push(request);
          return Promise.resolve({ totalTokens: 2_000 });
        },
      },
    }))!;
    const attempt = await open(gate);
    await attempt
      .run(() =>
        client.generateFollowUps({ answer: "x".repeat(9_000), sources: [], output_language: "en" }),
      )
      .catch(() => undefined);
    expect(counted).toHaveLength(1);
    expect(counted[0]).toMatchObject({
      config: { systemInstruction: expect.any(String) as unknown },
    });
    expect(state.used).toBe(2_010);
  });

  it("passes on a refused call without treating it as a failure of Google (FR-GA-05)", async () => {
    const { gate } = fakeGate(1_000);
    let sent = 0;
    const client = createVertexStructuredGenerationFromEnv({ VERTEX_PROJECT: "p" }, () => ({
      models: {
        generateContent: () => {
          sent += 1;
          return Promise.resolve({ text: "{}" });
        },
      },
    }))!;
    const attempt = await open(gate);
    let inner: unknown;
    const log = captureLogLines();
    try {
      await attempt.run(() =>
        client
          .generateFollowUps({ answer: "a", sources: [], output_language: "en" })
          .catch((err: unknown) => {
            inner = err;
          }),
      );
    } finally {
      log.restore();
    }
    expect(inner).toEqual(quotaError);
    expect(log.lines().join("\n")).not.toContain("generation failed");
    expect(sent).toBe(0);
  });

  it("refuses a cached context, because its size is not part of the request", async () => {
    const { gate } = fakeGate();
    let sent = 0;
    const client = createVertexStructuredGenerationFromEnv({ VERTEX_PROJECT: "p" }, () => ({
      models: {
        generateContent: () => {
          sent += 1;
          return Promise.resolve({ text: "{}" });
        },
      },
    }))!;
    const attempt = await open(gate);
    await expect(
      attempt.run(() =>
        client.generateStructured({
          contents: {},
          responseSchema: {},
          schema: { safeParse: (data: unknown) => ({ success: true as const, data }) },
          cachedContent: "projects/p/locations/eu/cachedContents/1",
        }),
      ),
    ).rejects.toThrow();
    expect(sent).toBe(0);
  });

  it("meters every embedding call, including retries", async () => {
    const { gate, state } = fakeGate();
    let calls = 0;
    const embedder = new VertexEmbedder({
      client: {
        models: {
          embedContent: ({ contents }: { contents: string[] }) => {
            calls += 1;
            expect(state.reservations).toHaveLength(calls);
            if (calls === 1) {
              return Promise.reject(Object.assign(new Error("busy"), { status: 429 }));
            }
            return Promise.resolve({
              embeddings: contents.map(() => ({
                values: Array.from({ length: 768 }, () => 1),
                statistics: { tokenCount: 12 },
              })),
            });
          },
        },
      } as unknown as GoogleGenAI,
    });
    const attempt = await open(gate);
    await attempt.run(() => embedder.embed(["one chunk of text"], "RETRIEVAL_DOCUMENT"));
    expect(calls).toBe(2);
    expect(state.finished.map((f) => f.inputTokens)).toEqual([0, 12]);
    // Embeddings have no output, so only the input is reserved.
    expect(state.reservations[0]).toBeLessThan(200);
  });

  it("meters the topic emoji", async () => {
    const { gate, state } = fakeGate();
    const client = new VertexTopicEmojiClient({
      env: { VERTEX_PROJECT: "p" },
      genai: {
        models: {
          generateContent: () =>
            Promise.resolve({
              text: "📘",
              usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 3 },
            }),
        },
      },
    });
    const attempt = await open(gate);
    await attempt.run(() => client.selectEmoji({ title: "Demo", mediaType: "text/plain" }));
    expect(state.used).toBe(83);
  });

  it("is an AppError, so that the API answers with status 429", async () => {
    const { gate } = fakeGate(1);
    const attempt = await open(gate);
    const error = await attempt
      .run(() =>
        meterGuestCall({ request: "xx", usage: () => undefined }, () => Promise.resolve(1)),
      )
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppError);
  });
});
