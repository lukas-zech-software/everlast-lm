import {
  ChatTurnErrorEventSchema,
  ChatTurnFinalEventSchema,
  ChatTurnStatusEventSchema,
  ENDPOINTS,
  ErrorEnvelopeSchema,
  NoteAssistantFinalEventSchema,
  NoteAssistantStatusEventSchema,
  type ChatTurnFinalEvent,
  type ChatTurnRequestInput,
  type ChatTurnStatusEvent,
  type EndpointBody,
  type EndpointName,
  type EndpointParams,
  type EndpointQuery,
  type EndpointResponse,
  type NoteAssistantBody,
  type NoteAssistantFinalEvent,
  type NoteAssistantStatusEvent,
} from "@everlast-lm/contracts";
import { isSameAccount } from "../auth/token-account.ts";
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
  onGuestSessionExpired?: (contactEmail?: string) => void;
  onGuestQuotaExceeded?: (details?: Record<string, unknown>) => void;
  onDisclaimerRequired?: () => void;
  onEnvironmentPaused?: () => void;
  /**
   * Starts a paused environment (FR-019). `true` sends the refused request once more. That is safe: the API refuses
   * it before it does anything.
   */
  wakeEnvironment?: () => Promise<boolean>;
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

export interface StreamCallbacks<S> {
  onStatus?: (event: S) => void;
  signal?: AbortSignal | undefined;
}

export type StreamTurnCallbacks = StreamCallbacks<ChatTurnStatusEvent>;

export interface ApiClient {
  readonly baseUrl?: string;
  call: <N extends EndpointName>(name: N, options: CallOptions<N>) => Promise<EndpointResponse<N>>;
  uploadFile: (url: string, headers: Record<string, string>, body: Blob) => Promise<void>;
  /** Authorized binary read of an API path (charts, table exports); a `body` makes it a JSON POST. */
  fetchBlob: (path: string, body?: unknown) => Promise<Blob>;
  streamChatTurn: (
    notebookId: string,
    body: ChatTurnRequestInput,
    callbacks?: StreamTurnCallbacks,
  ) => Promise<ChatTurnFinalEvent>;
  /** Note Assistant SSE (FR-NM-04, specs/018): `status` (`converting`, `synthesizing`) → `final` or `error`. */
  streamNoteAssistant: (
    notebookId: string,
    body: NoteAssistantBody,
    callbacks?: StreamCallbacks<NoteAssistantStatusEvent>,
  ) => Promise<NoteAssistantFinalEvent>;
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

type FailureCallbackOptions = Pick<
  ApiClientOptions,
  | "onUnauthenticated"
  | "onGuestSessionExpired"
  | "onGuestQuotaExceeded"
  | "onDisclaimerRequired"
  | "onEnvironmentPaused"
>;

function isPaused(status: number, details: Record<string, unknown> | undefined): boolean {
  return (
    status === 503 &&
    (details?.environment_state === "paused" || details?.environment_state === "starting")
  );
}

function notifyFailureCallbacks(
  status: number,
  code: string,
  details: Record<string, unknown> | undefined,
  options: FailureCallbackOptions,
): void {
  if (code === "GuestSessionExpired") {
    const email = typeof details?.contact_email === "string" ? details.contact_email : undefined;
    options.onGuestSessionExpired?.(email);
    return;
  }
  if (status === 401) {
    options.onUnauthenticated?.();
    return;
  }
  if (code === "GuestQuotaExceeded") {
    options.onGuestQuotaExceeded?.(details);
    return;
  }
  if (code === "DisclaimerRequired") {
    options.onDisclaimerRequired?.();
    return;
  }
  if (isPaused(status, details)) options.onEnvironmentPaused?.();
}

function throwFromFailureResponse(
  status: number,
  json: unknown,
  options: FailureCallbackOptions,
): never {
  const envelope = ErrorEnvelopeSchema.safeParse(json);
  if (!envelope.success) throw new ApiUnavailableError();
  const { error, request_id } = envelope.data;
  notifyFailureCallbacks(status, error.code, error.details, options);
  throw new ApiError(status, error.code, error.message, request_id, error.details);
}

interface SseSchemas<S, F> {
  status: { parse: (raw: unknown) => S };
  final: { parse: (raw: unknown) => F };
}

const CHAT_TURN_SSE: SseSchemas<ChatTurnStatusEvent, ChatTurnFinalEvent> = {
  status: ChatTurnStatusEventSchema,
  final: ChatTurnFinalEventSchema,
};

const NOTE_ASSISTANT_SSE: SseSchemas<NoteAssistantStatusEvent, NoteAssistantFinalEvent> = {
  status: NoteAssistantStatusEventSchema,
  final: NoteAssistantFinalEventSchema,
};

function parseSseBlock<S, F>(
  block: string,
  schemas: SseSchemas<S, F>,
  onStatus?: (event: S) => void,
  failureCallbacks?: FailureCallbackOptions,
): F | null {
  let eventName = "message";
  const dataLines: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (dataLines.length === 0) return null;
  const raw: unknown = JSON.parse(dataLines.join("\n"));
  if (eventName === "status") {
    onStatus?.(schemas.status.parse(raw));
    return null;
  }
  if (eventName === "final") {
    return schemas.final.parse(raw);
  }
  if (eventName === "error") {
    const err = ChatTurnErrorEventSchema.parse(raw);
    if (failureCallbacks) {
      notifyFailureCallbacks(500, err.error.code, err.error.details, failureCallbacks);
    }
    throw new ApiError(500, err.error.code, err.error.message, err.request_id);
  }
  return null;
}

async function readSseStream<S, F>(
  body: ReadableStream<Uint8Array>,
  schemas: SseSchemas<S, F>,
  onStatus?: (event: S) => void,
  failureCallbacks?: FailureCallbackOptions,
): Promise<F> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: F | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    for (;;) {
      const splitIndex = buffer.indexOf("\n\n");
      if (splitIndex < 0) break;
      const block = buffer.slice(0, splitIndex);
      buffer = buffer.slice(splitIndex + 2);
      const parsed = parseSseBlock(block, schemas, onStatus, failureCallbacks);
      if (parsed) finalResult = parsed;
    }
  }
  if (buffer.trim()) {
    const parsed = parseSseBlock(buffer, schemas, onStatus, failureCallbacks);
    if (parsed) finalResult = parsed;
  }
  if (!finalResult) throw new ApiUnavailableError();
  return finalResult;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const base = options.baseUrl.replace(/\/+$/, "");

  async function sendAs(token: string | null, path: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token !== null) headers.set("Authorization", `Bearer ${token}`);
    try {
      return await fetch(`${base}${path}`, { ...init, headers });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      throw new ApiUnavailableError();
    }
  }

  /**
   * Sends an authorized request, and once more if it was refused because the environment was paused. Never under
   * another account: somebody else may have signed in while the environment started (NFR-SEC-02).
   */
  async function send(path: string, init: RequestInit): Promise<Response> {
    const token = await options.getToken();
    const response = await sendAs(token, path, init);
    if (response.status !== 503 || !options.wakeEnvironment) return response;
    const envelope = ErrorEnvelopeSchema.safeParse(await readJson(response.clone()));
    const paused = envelope.success && isPaused(503, envelope.data.error.details);
    if (!paused || !(await options.wakeEnvironment())) return response;
    const current = await options.getToken();
    return isSameAccount(token, current) ? sendAs(current, path, init) : response;
  }

  /** Posts JSON and reads an SSE answer; errors before the stream arrive as a JSON envelope. */
  async function postSse<S, F>(
    path: string,
    body: unknown,
    schemas: SseSchemas<S, F>,
    callbacks: StreamCallbacks<S>,
  ): Promise<F> {
    const response = await send(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      ...(callbacks.signal ? { signal: callbacks.signal } : {}),
    });

    if (!response.ok) {
      const json = await readJson(response);
      throwFromFailureResponse(response.status, json, options);
    }
    if (!response.body) throw new ApiUnavailableError();
    return readSseStream(response.body, schemas, callbacks.onStatus, options);
  }

  return {
    baseUrl: base,
    async call(name, callOptions) {
      const endpoint = ENDPOINTS[name];
      const headers = new Headers(callOptions.headers);
      const body = callOptions.body === undefined ? undefined : JSON.stringify(callOptions.body);
      if (body !== undefined) headers.set("Content-Type", "application/json");
      const params = callOptions.params as Readonly<Record<string, string>> | undefined;
      const query = callOptions.query as Readonly<Record<string, unknown>> | undefined;

      const response = await send(buildPath(endpoint.path, params, query), {
        method: endpoint.method,
        headers,
        ...(body === undefined ? {} : { body }),
      });
      const json = await readJson(response);
      if (!response.ok) {
        throwFromFailureResponse(response.status, json, options);
      }
      return endpoint.response.parse(json) as EndpointResponse<typeof name>;
    },

    async fetchBlob(path, body) {
      // Only API paths: the bearer token never goes to another origin.
      if (!path.startsWith("/api/")) throw new ApiUnavailableError();
      const response = await send(
        path,
        body === undefined
          ? {}
          : {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      if (!response.ok) {
        throwFromFailureResponse(response.status, await readJson(response), options);
      }
      return response.blob();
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

    streamChatTurn(notebookId, body, callbacks = {}) {
      return postSse(
        `/api/notebooks/${encodeURIComponent(notebookId)}/chat/turns`,
        body,
        CHAT_TURN_SSE,
        callbacks,
      );
    },

    streamNoteAssistant(notebookId, body, callbacks = {}) {
      return postSse(
        `/api/notebooks/${encodeURIComponent(notebookId)}/notes/assistant`,
        body,
        NOTE_ASSISTANT_SSE,
        callbacks,
      );
    },
  };
}
