import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase, createNotebook } from "@everlast-lm/db";
import { testOnlyProbe } from "../src/testing/index.ts";
import { readJson, startTestApi, type TestApi } from "./support.ts";

/**
 * specs/016 T047 — transport building blocks later packages reuse, proven on test-only routes registered only by
 * `createTestApp({ testRoutes: true })` (FR-005, FR-006, FR-010, FR-015).
 */

const ORIGIN = "http://localhost:3000";
let api: TestApi;
let notebookId: string;

beforeAll(async () => {
  api = await startTestApi({ testRoutes: true, env: { AUTH_MODE: "local", CORS_ORIGIN: ORIGIN } });
  const owner = (
    await readJson<{ user_id: string }>(await api.fetch("/__test/whoami", { as: "owner" }))
  ).user_id;
  await api.fetch("/__test/whoami", { as: "stranger" });
  notebookId = (await createNotebook(createDatabase(api.db.pool), owner, {})).notebook.id;
});

afterAll(async () => {
  await api.close();
});

describe("FR-006: embeddable media responses", () => {
  it("sends private no-store, cross-origin resource policy and Vary: Origin", async () => {
    const res = await api.fetch(`/__test/notebooks/${notebookId}/media`, { as: "owner" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(res.headers.get("vary")).toMatch(/Origin/);
  });

  it("re-checks authentication and ownership on every request", async () => {
    expect((await api.fetch(`/__test/notebooks/${notebookId}/media`)).status).toBe(401);
    expect(
      (await api.fetch(`/__test/notebooks/${notebookId}/media`, { as: "stranger" })).status,
    ).toBe(403);
  });
});

describe("FR-010: raw uploads to a foreign notebook are refused before the body is read", () => {
  it("answers 403 with zero body bytes read", async () => {
    testOnlyProbe.rawBytesRead = 0;
    const res = await api.fetch(`/__test/notebooks/${notebookId}/raw`, {
      method: "POST",
      as: "stranger",
      headers: { "content-type": "application/octet-stream" },
      body: new Uint8Array(64 * 1024),
    });
    expect(res.status).toBe(403);
    expect(testOnlyProbe.rawBytesRead).toBe(0);
    const own = await api.fetch(`/__test/notebooks/${notebookId}/raw`, {
      method: "POST",
      as: "owner",
      headers: { "content-type": "application/octet-stream" },
      body: new Uint8Array(1024),
    });
    expect(own.status).toBe(201);
    expect(testOnlyProbe.rawBytesRead).toBe(1024);
  });
});

describe("FR-015: a stream failure after the first event", () => {
  it("ends with an SSE error event and no JSON envelope", async () => {
    const res = await api.fetch("/__test/sse?fail=1", { as: "owner" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const text = await res.text();
    const events = text.trim().split("\n\n");
    expect(events[0]).toBe('event: progress\ndata: {"step":1}');
    expect(events).toHaveLength(2);
    const [name = "", data = ""] = (events[1] ?? "").split("\n");
    expect(name).toBe("event: error");
    const payload = JSON.parse(data.replace(/^data: /, "")) as {
      error: { code: string; message: string };
      request_id: string;
    };
    expect(payload.error.code).toBe("InternalError");
    expect(payload.request_id).toBe(res.headers.get("x-request-id"));
  });
});

describe("FR-005: CORS", () => {
  const preflight = (origin: string) =>
    fetch(`${api.baseUrl}/api/notebooks`, {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization,content-type,idempotency-key",
      },
    });

  it("allows the configured origin with the needed headers and exposes X-Request-Id", async () => {
    const res = await preflight(ORIGIN);
    expect(res.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
      "idempotency-key",
    );
    const simple = await api.fetch("/healthz", { headers: { origin: ORIGIN } });
    expect(simple.headers.get("access-control-expose-headers")).toMatch(/X-Request-Id/i);
  });

  it("gives another origin no Access-Control-Allow-Origin", async () => {
    const res = await preflight("https://evil.example");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});
