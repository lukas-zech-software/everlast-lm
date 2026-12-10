import {
  ChatTurnErrorEventSchema,
  ChatTurnFinalEventSchema,
  ChatTurnStatusEventSchema,
  ENDPOINTS,
  ErrorEnvelopeSchema,
  type ChatTurnFinalEvent,
  type ChatTurnRequestInput,
  type ChatTurnStatusEvent,
  type EndpointBody,
  type EndpointName,
  type EndpointParams,
  type EndpointQuery,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { ApiError, ApiUnavailableError } from "./errors.ts";

/**
 * Typed API client (FR-020, FR-025, FR-029): the only module in the frontend that calls `fetch`. Every call is named
 * after an `ENDPOINTS` entry, so paths, query params, bodies and response types come from the shared contracts.
 */

export interface ApiClientOptions {
  /** Absolute backend URL, from runtime configuration (FR-019). */
  baseUrl: string;
  getToken: () => Promise<string | null>;
  onUnauthenticated?: () => void;
}

type ParamsArg<N extends EndpointName> = [keyof EndpointParams<N>] extends [never]
  ? { params?: undefined }
  : { params: EndpointParams<N> };

type BodyArg<N extends EndpointName> =
  EndpointBody<N> extends undefined ? { body?: undefined } : { body: EndpointBody<N> };

type QueryArg<N extends EndpointName> =
  EndpointQuery<N> extends undefined ? { query?: undefined } : { query?: EndpointQuery<N> };

export type CallOptions<N extends EndpointName> = ParamsArg<N> &
  BodyArg<N> &
  QueryArg<N> & { headers?: Record<string, string> };

export interface StreamTurnCallbacks {
  onStatus?: (event: ChatTurnStatusEvent) => void;
  signal?: AbortSignal | undefined;
}

export interface ApiClient {
  call: <N extends EndpointName>(name: N, options: CallOptions<N>) => Promise<EndpointResponse<N>>;
  uploadFile: (url: string, headers: Record<string, string>, body: Blob) => Promise<void>;
  streamChatTurn: (
    notebookId: string,
    body: ChatTurnRequestInput,
    callbacks?: StreamTurnCallbacks,
  ) => Promise<ChatTurnFinalEvent>;
}

function buildPath(
  path: string,
  params: Readonly<Record<string, string>> | undefined,
  query: Readonly<Record<string, unknown>> | undefined,
): string {
  const basePath = path.replace(/:(\w+)/g, (_match, key: string) =>
    encodeURIComponent(params?.[key] ?? ""),
  );
  if (!query) return basePath;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (typeof v === "string" && v !== "") search.set(k, v);
  }
  const qs = search.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

async function readJson(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
}

function throwFromFailureResponse(
  status: number,
  json: unknown,
  onUnauthenticated?: () => void,
): never {
  const envelope = ErrorEnvelopeSchema.safeParse(json);
  if (!envelope.success) throw new ApiUnavailableError();
  if (status === 401) onUnauthenticated?.();
  const { error, request_id } = envelope.data;
  throw new ApiError(status, error.code, error.message, request_id);
}

function parseSseBlock(
  block: string,
  onStatus?: (event: ChatTurnStatusEvent) => void,
): ChatTurnFinalEvent | null {
  let eventName = "message";
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  const raw: unknown = JSON.parse(dataLines.join("\n"));
  if (eventName === "status") {
    onStatus?.(ChatTurnStatusEventSchema.parse(raw));
    return null;
  }
  if (eventName === "final") {
    return ChatTurnFinalEventSchema.parse(raw);
  }
  if (eventName === "error") {
    const err = ChatTurnErrorEventSchema.parse(raw);
    throw new ApiError(500, err.error.code, err.error.message, err.request_id);
  }
  return null;
}

async function readSseStream(
  body: ReadableStream<Uint8Array>,
  onStatus?: (event: ChatTurnStatusEvent) => void,
): Promise<ChatTurnFinalEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: ChatTurnFinalEvent | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    for (;;) {
      const splitIndex = buffer.indexOf("\n\n");
      if (splitIndex < 0) break;
      const block = buffer.slice(0, splitIndex);
      buffer = buffer.slice(splitIndex + 2);
      const parsed = parseSseBlock(block, onStatus);
      if (parsed) finalResult = parsed;
    }
  }
  if (buffer.trim()) {
    const parsed = parseSseBlock(buffer, onStatus);
    if (parsed) finalResult = parsed;
  }
  if (!finalResult) throw new ApiUnavailableError();
  return finalResult;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const base = options.baseUrl.replace(/\/+$/, "");
  return {
    async call(name, callOptions) {
      const endpoint = ENDPOINTS[name];
      const headers = new Headers(callOptions.headers);
      const token = await options.getToken();
      if (token !== null) headers.set("Authorization", `Bearer ${token}`);
      const body = callOptions.body === undefined ? undefined : JSON.stringify(callOptions.body);
      if (body !== undefined) headers.set("Content-Type", "application/json");
      const params = callOptions.params as Readonly<Record<string, string>> | undefined;
      const query = callOptions.query as Readonly<Record<string, unknown>> | undefined;

      let response: Response;
      try {
        response = await fetch(`${base}${buildPath(endpoint.path, params, query)}`, {
          method: endpoint.method,
          headers,
          ...(body === undefined ? {} : { body }),
        });
      } catch {
        throw new ApiUnavailableError();
      }
      const json = await readJson(response);
      if (!response.ok) {
        throwFromFailureResponse(response.status, json, options.onUnauthenticated);
      }
      return endpoint.response.parse(json) as EndpointResponse<typeof name>;
    },

    async uploadFile(url, headers, body) {
      let response: Response;
      try {
        response = await fetch(url, { method: "PUT", headers, body });
      } catch {
        throw new ApiUnavailableError();
      }
      if (!response.ok) {
        const json = await readJson(response);
        const envelope = ErrorEnvelopeSchema.safeParse(json);
        if (envelope.success) {
          throw new ApiError(
            response.status,
            envelope.data.error.code,
            envelope.data.error.message,
            envelope.data.request_id,
          );
        }
        throw new ApiError(
          response.status,
          "InternalError",
          `Upload failed with status ${response.status}`,
          "upload",
        );
      }
    },

    async streamChatTurn(notebookId, body, callbacks = {}) {
      const headers = new Headers({ "Content-Type": "application/json" });
      const token = await options.getToken();
      if (token !== null) headers.set("Authorization", `Bearer ${token}`);

      let response: Response;
      try {
        response = await fetch(
          `${base}/api/notebooks/${encodeURIComponent(notebookId)}/chat/turns`,
          {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            ...(callbacks.signal ? { signal: callbacks.signal } : {}),
          },
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        throw new ApiUnavailableError();
      }

      if (!response.ok) {
        const json = await readJson(response);
        throwFromFailureResponse(response.status, json, options.onUnauthenticated);
      }
      if (!response.body) throw new ApiUnavailableError();
      return readSseStream(response.body, callbacks.onStatus);
    },
  };
}
