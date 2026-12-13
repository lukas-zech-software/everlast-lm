/**
 * [020-active-learning-cutover] T037 — the public API as a client sees it (C-03, FR-PL-01, D24/D27): sign-in as the
 * backend announces it, JSON calls, the chat SSE stream with client-side timing, and signed uploads.
 */
import { randomUUID } from "node:crypto";

/** The runner cannot do this check here; it is reported as `UNAVAILABLE`, never as a failure. */
export class Unavailable extends Error {}

export class ApiError extends Error {
  constructor(method, path, status, code, message) {
    super(`${method} ${path} -> ${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

async function failure(method, path, response) {
  const body = await response.json().catch(() => ({}));
  return new ApiError(
    method,
    path,
    response.status,
    body.error?.code ?? "Unknown",
    body.error?.message ?? response.statusText,
  );
}

export function createClient({ baseUrl, fetchFn = fetch, timeoutMs = 180_000 }) {
  const base = baseUrl.replace(/\/+$/, "");
  let token;

  async function request(method, path, body) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await fetchFn(`${base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw await failure(method, path, response);
    return response;
  }

  const call = async (method, path, body) => (await request(method, path, body)).json();

  async function signIn(email, password) {
    const { method } = await call("GET", "/auth/config");
    if (method.kind === "local") {
      token = (await call("POST", "/auth/local/login", { email })).id_token;
      return;
    }
    if (method.kind !== "password") {
      throw new Unavailable(`sign-in method "${method.kind}" needs a browser`);
    }
    if (!password) throw new Unavailable("set GATE_PASSWORD");
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${method.firebase.api_key}`;
    const response = await fetchFn(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true,
        ...(method.firebase.tenant_id && { tenantId: method.firebase.tenant_id }),
      }),
    });
    if (!response.ok) throw new Error(`sign-in failed (${response.status})`);
    token = (await response.json()).idToken;
  }

  /** Raw bytes of an export route. */
  async function download(path, body) {
    return Buffer.from(await (await request("POST", path, body)).arrayBuffer());
  }

  /** One chat turn; `ms` is the time to the full, verified answer (D13: status events are not the answer). */
  async function chatTurn(notebookId, sourceIds, message) {
    const path = `/api/notebooks/${notebookId}/chat/turns`;
    const started = performance.now();
    const response = await request("POST", path, {
      message,
      active_source_ids: sourceIds,
      request_id: randomUUID(),
    });
    const statuses = [];
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop();
      for (const block of blocks) {
        const event = /^event:\s*(.*)$/m.exec(block)?.[1];
        const data = /^data:\s*(.*)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        const payload = JSON.parse(data);
        const ms = performance.now() - started;
        if (event === "status") statuses.push({ ...payload, ms });
        else if (event === "final") return { messages: payload.messages, statuses, ms };
        else if (event === "error") {
          throw new ApiError("POST", path, 200, payload.error.code, payload.error.message);
        }
      }
    }
    throw new Error(`POST ${path}: the stream ended without a final event`);
  }

  async function upload(url, headers, bytes) {
    const response = await fetchFn(url, {
      method: "PUT",
      headers,
      body: bytes,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`upload failed (${response.status})`);
  }

  return { call, signIn, download, chatTurn, upload };
}
