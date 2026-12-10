import type { z } from "zod";
import {
  AuthConfigResponseSchema,
  LocalLoginBodySchema,
  LocalLoginResponseSchema,
} from "./auth.ts";
import { HealthResponseSchema, ReadinessResponseSchema } from "./health.ts";
import {
  CreateNotebookBodySchema,
  NotebookDeletionSchema,
  NotebookDetailResponseSchema,
  NotebookListResponseSchema,
  NotebookQuotaSchema,
  NotebookResponseSchema,
  RenameNotebookBodySchema,
} from "./notebooks.ts";

/**
 * Endpoint manifest shared by the backend controllers and the frontend API client (FR-PL-03 FR-029,
 * specs/016 contracts/http-api.md). Paths use `:name` parameters.
 */

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface EndpointDefinition {
  readonly method: HttpMethod;
  readonly path: string;
  readonly public: boolean;
  readonly successStatus: number;
  readonly body?: z.ZodType;
  readonly response: z.ZodType;
}

export const ENDPOINTS = {
  health: {
    method: "GET",
    path: "/healthz",
    public: true,
    successStatus: 200,
    response: HealthResponseSchema,
  },
  readiness: {
    method: "GET",
    path: "/readyz",
    public: true,
    successStatus: 200,
    response: ReadinessResponseSchema,
  },
  authConfig: {
    method: "GET",
    path: "/auth/config",
    public: true,
    successStatus: 200,
    response: AuthConfigResponseSchema,
  },
  localLogin: {
    method: "POST",
    path: "/auth/local/login",
    public: true,
    successStatus: 200,
    body: LocalLoginBodySchema,
    response: LocalLoginResponseSchema,
  },
  listNotebooks: {
    method: "GET",
    path: "/api/notebooks",
    public: false,
    successStatus: 200,
    response: NotebookListResponseSchema,
  },
  createNotebook: {
    method: "POST",
    path: "/api/notebooks",
    public: false,
    successStatus: 201,
    body: CreateNotebookBodySchema,
    response: NotebookResponseSchema,
  },
  getNotebook: {
    method: "GET",
    path: "/api/notebooks/:notebookId",
    public: false,
    successStatus: 200,
    response: NotebookDetailResponseSchema,
  },
  renameNotebook: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId",
    public: false,
    successStatus: 200,
    body: RenameNotebookBodySchema,
    response: NotebookResponseSchema,
  },
  deleteNotebook: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId",
    public: false,
    successStatus: 202,
    response: NotebookDeletionSchema,
  },
  getNotebookQuota: {
    method: "GET",
    path: "/api/notebooks/:notebookId/quota",
    public: false,
    successStatus: 200,
    response: NotebookQuotaSchema,
  },
  getNotebookDeletion: {
    method: "GET",
    path: "/api/notebook-deletions/:deletionId",
    public: false,
    successStatus: 200,
    response: NotebookDeletionSchema,
  },
} as const satisfies Record<string, EndpointDefinition>;

export type Endpoints = typeof ENDPOINTS;
export type EndpointName = keyof Endpoints;

/** Parsed (output) response type of an endpoint. */
export type EndpointResponse<N extends EndpointName> = z.output<Endpoints[N]["response"]>;

/** Request body accepted by an endpoint (`undefined` when it takes none). */
export type EndpointBody<N extends EndpointName> = Endpoints[N] extends {
  readonly body: infer B extends z.ZodType;
}
  ? z.input<B>
  : undefined;

type PathParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

/** Route parameters of an endpoint, derived from its path. */
export type EndpointParams<N extends EndpointName> = Readonly<
  Record<PathParamNames<Endpoints[N]["path"]>, string>
>;
