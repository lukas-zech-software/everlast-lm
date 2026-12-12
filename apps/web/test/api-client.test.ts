import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/lib/api/client.ts";
import { ApiError, ApiUnavailableError, isRetryLater } from "../src/lib/api/errors.ts";

/** specs/016 T038 — the typed API client (FR-020, FR-025, FR-029). */

const NOTEBOOK = {
  id: "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e",
  title: "Research",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
  icon_emoji: "📓",
  icon_source: "default",
  ready_source_count: 0,
  is_pinned: false,
  last_opened_at: null,
};

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FR-029: calls are built from the ENDPOINTS manifest", () => {
  it("uses the runtime base URL, the manifest path and the bearer token, and returns the typed body", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(jsonResponse(200, { notebook: NOTEBOOK, quota: QUOTA })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const api = createApiClient({
      baseUrl: "http://backend.test:8080/",
      getToken: () => Promise.resolve("tok-1"),
    });
    const result = await api.call("getNotebook", { params: { notebookId: NOTEBOOK.id } });
    expect(result.notebook.title).toBe("Research");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://backend.test:8080/api/notebooks/${NOTEBOOK.id}`);
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok-1");
  });

  it("sends JSON bodies and extra headers", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(201, { notebook: NOTEBOOK })));
    vi.stubGlobal("fetch", fetchMock);
    const api = createApiClient({
      baseUrl: "http://b.test",
      getToken: () => Promise.resolve(null),
    });
    await api.call("createNotebook", { body: {}, headers: { "Idempotency-Key": "k" } });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("idempotency-key")).toBe("k");
    expect(headers.has("authorization")).toBe(false);
  });
});

describe("FR-025: failures", () => {
  it("turns an error envelope into ApiError with status, code, message and request ID", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(409, {
          error: { code: "NotebookQuotaExceeded", message: "Notebook limit of 100 reached" },
          request_id: "req-9",
        }),
      ),
    );
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });
    const error = await api.call("createNotebook", { body: {} }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 409,
      code: "NotebookQuotaExceeded",
      message: "Notebook limit of 100 reached",
      requestId: "req-9",
    });
  });

  it("turns a network failure into ApiUnavailableError", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });
    await expect(api.call("listNotebooks", {})).rejects.toBeInstanceOf(ApiUnavailableError);
  });

  it("reports a non-envelope error response without exposing its body", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("<html>Bad gateway</html>", { status: 502 })),
    );
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });
    const error = await api.call("listNotebooks", {}).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiUnavailableError);
    expect((error as Error).message).not.toContain("<html>");
  });

  it("calls onUnauthenticated on a 401", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(401, { error: { code: "Unauthenticated", message: "x" }, request_id: "r" }),
      ),
    );
    const onUnauthenticated = vi.fn();
    const api = createApiClient({
      baseUrl: "http://b.test",
      getToken: () => Promise.resolve("t"),
      onUnauthenticated,
    });
    await expect(api.call("listNotebooks", {})).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });
});

const QUOTA = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 0,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};

describe("FR-SI-01..04 / FR-GC-01..06: query params, 204, signed upload and SSE turns", () => {
  it("serializes query parameters and handles 204 No Content responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { results: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });

    const hits = await api.call("searchChatHistory", {
      params: { notebookId: NOTEBOOK.id },
      query: { q: "mTLS" },
    });
    expect(hits.results).toEqual([]);
    const [searchUrl] = fetchMock.mock.calls[0] as unknown as [string];
    expect(searchUrl).toBe(`http://b.test/api/notebooks/${NOTEBOOK.id}/chat/search?q=mTLS`);

    await api.call("dismissFailedSource", {
      params: { notebookId: NOTEBOOK.id, sourceId: NOTEBOOK.id },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("uploads bytes to a signed PUT capability and throws ApiError on failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        jsonResponse(413, {
          error: { code: "PayloadTooLarge", message: "Too big" },
          request_id: "r-up",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });
    await api.uploadFile(
      "http://b.test/dev-storage/upload/tok",
      { "content-type": "text/plain" },
      new Blob(["hi"], { type: "text/plain" }),
    );
    const [, upInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(upInit.method).toBe("PUT");

    await expect(
      api.uploadFile(
        "http://b.test/dev-storage/upload/tok",
        { "content-type": "text/plain" },
        new Blob(["hi"]),
      ),
    ).rejects.toMatchObject({ status: 413, code: "PayloadTooLarge" });
  });

  it("streams SSE status, final and error events, and handles pre-stream JSON errors", async () => {
    const sse =
      'event: status\ndata: {"phase":"retrieving"}\n\n' +
      'event: final\ndata: {"messages":[],"replayed":false}\n\n';
    const encoder = new TextEncoder();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode(sse));
              controller.close();
            },
          }),
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
      ),
    );
    const api = createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });
    const phases: string[] = [];
    const result = await api.streamChatTurn(
      NOTEBOOK.id,
      { message: "Hello", active_source_ids: [NOTEBOOK.id], request_id: NOTEBOOK.id },
      { onStatus: (e) => phases.push(e.phase) },
    );
    expect(phases).toEqual(["retrieving"]);
    expect(result).toEqual({ messages: [], replayed: false });

    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        jsonResponse(400, {
          error: { code: "EmptyScope", message: "Select a source" },
          request_id: "r-sse",
        }),
      ),
    );
    await expect(
      api.streamChatTurn(NOTEBOOK.id, {
        message: "Hello",
        active_source_ids: [],
        request_id: NOTEBOOK.id,
      }),
    ).rejects.toMatchObject({ status: 400, code: "EmptyScope" });
  });
});

/** [018-curation-text-studio] T025 — package 4.5.3 endpoints, guide admission and the Note Assistant stream (FR-PL-02). */
describe("[018] T025 curation endpoints", () => {
  const NB = NOTEBOOK.id;
  const NOTE = {
    id: "00000000-0000-4000-8000-000000000011",
    notebook_id: NB,
    title: "Idea",
    content_md: "Body",
    origin_type: "manual",
    read_only: false,
    source_message_id: null,
    citations: [],
    display_order: 1,
    revision: 2,
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: "2026-12-10T10:00:00.000Z",
  };
  const api = () =>
    createApiClient({ baseUrl: "http://b.test", getToken: () => Promise.resolve("t") });

  it("patches a note with its revision and parses the note DTO", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(200, { note: NOTE })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await api().call("updateNote", {
      params: { notebookId: NB, noteId: NOTE.id },
      body: { content_md: "Body", revision: 1 },
    });
    expect(result.note.revision).toBe(2);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://b.test/api/notebooks/${NB}/notes/${NOTE.id}`);
    expect(init.method).toBe("PATCH");
  });

  it("records a notebook open as 204 and asks for a guide language", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        jsonResponse(200, { guide: { status: "GuidePending", language: "de-DE", revision: 1 } }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      api().call("recordNotebookOpened", { params: { notebookId: NB } }),
    ).resolves.toBeUndefined();
    const guide = await api().call("getSourceGuide", {
      params: { notebookId: NB, sourceId: NOTE.id },
      query: { language: "de-DE" },
    });
    expect(guide.guide.status).toBe("GuidePending");
    const [url] = fetchMock.mock.calls[1] as unknown as [string];
    expect(url).toBe(`http://b.test/api/notebooks/${NB}/sources/${NOTE.id}/guide?language=de-DE`);
  });

  it("maps 429 GuideAdmissionLimited to a retry-later ApiError (FR-SI-02)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          jsonResponse(429, {
            error: { code: "GuideAdmissionLimited", message: "Too many guides" },
            request_id: "r-1",
          }),
        ),
      ),
    );
    const err = await api()
      .call("getSourceGuide", { params: { notebookId: NB, sourceId: NOTE.id } })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 429, code: "GuideAdmissionLimited" });
    expect(isRetryLater(err)).toBe(true);
    expect(isRetryLater(new ApiError(409, "RevisionConflict", "x", "r"))).toBe(false);
  });

  it("streams the Note Assistant: status phases, then the final messages and note-source", async () => {
    const message = {
      id: "00000000-0000-4000-8000-000000000021",
      turn_id: "00000000-0000-4000-8000-000000000022",
      role: "assistant",
      kind: "answer",
      content: "Summary",
      unavailable_reason: null,
      citations: [],
      code_execution_trace: null,
      created_at: "2026-12-10T10:00:00.000Z",
    };
    const sse = [
      `event: status\ndata: ${JSON.stringify({ phase: "converting" })}\n\n`,
      `event: status\ndata: ${JSON.stringify({ phase: "synthesizing" })}\n\n`,
      `event: final\ndata: ${JSON.stringify({ messages: [message], note_source_id: NOTE.id })}\n\n`,
    ].join("");
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const phases: string[] = [];
    const final = await api().streamNoteAssistant(
      NB,
      { note_ids: [NOTE.id], action: "summarize", request_id: message.turn_id },
      { onStatus: (e) => phases.push(e.phase) },
    );
    expect(phases).toEqual(["converting", "synthesizing"]);
    expect(final.note_source_id).toBe(NOTE.id);
    expect(final.messages[0]?.content).toBe("Summary");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://b.test/api/notebooks/${NB}/notes/assistant`);
    expect(init.method).toBe("POST");
  });
});
