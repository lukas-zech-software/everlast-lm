import {
  ENDPOINTS,
  ErrorEnvelopeSchema,
  type EndpointBody,
  type EndpointName,
  type EndpointParams,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { ApiError, ApiUnavailableError } from "./errors.ts";

/**
 * Typed API client (FR-020, FR-025, FR-029): the only module in the frontend that calls `fetch`. Every call is named
 * after an `ENDPOINTS` entry, so paths, bodies and response types come from the shared contracts.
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

export type CallOptions<N extends EndpointName> = ParamsArg<N> &
  BodyArg<N> & { headers?: Record<string, string> };

export interface ApiClient {
  call: <N extends EndpointName>(name: N, options: CallOptions<N>) => Promise<EndpointResponse<N>>;
}

function buildPath(path: string, params: Readonly<Record<string, string>> | undefined): string {
  return path.replace(/:(\w+)/g, (_match, key: string) => encodeURIComponent(params?.[key] ?? ""));
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return undefined;
  }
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

      let response: Response;
      try {
        response = await fetch(`${base}${buildPath(endpoint.path, params)}`, {
          method: endpoint.method,
          headers,
          ...(body === undefined ? {} : { body }),
        });
      } catch {
        throw new ApiUnavailableError();
      }
      const json = await readJson(response);
      if (!response.ok) {
        const envelope = ErrorEnvelopeSchema.safeParse(json);
        if (!envelope.success) throw new ApiUnavailableError();
        if (response.status === 401) options.onUnauthenticated?.();
        const { error, request_id } = envelope.data;
        throw new ApiError(response.status, error.code, error.message, request_id);
      }
      return endpoint.response.parse(json) as EndpointResponse<typeof name>;
    },
  };
}
