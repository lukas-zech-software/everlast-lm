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
