import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/lib/api/client.ts";
import { ApiError, ApiUnavailableError } from "../src/lib/api/errors.ts";

/** specs/016 T038 — the typed API client (FR-020, FR-025, FR-029). */

const NOTEBOOK = {
  id: "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e",
  title: "Research",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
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
