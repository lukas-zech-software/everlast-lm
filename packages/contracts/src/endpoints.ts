import { z } from "zod";
import {
  AuthConfigResponseSchema,
  LocalLoginBodySchema,
  LocalLoginResponseSchema,
} from "./auth.ts";
import {
  ChatHistoryResponseSchema,
  ChatSearchQuerySchema,
  ChatSearchResponseSchema,
  ClearChatResponseSchema,
} from "./chat.ts";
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
import {
  CompleteSourceUploadBodySchema,
  CreateCopiedTextBodySchema,
  InitSourceUploadsBodySchema,
  InitSourceUploadsResponseSchema,
  InspectorContentDtoSchema,
  SourceContentQuerySchema,
  SourceListResponseSchema,
  SourceResponseSchema,
} from "./sources.ts";

/**
 * Endpoint manifest shared by the backend controllers and the frontend API client (FR-PL-03 FR-029,
 * specs/016 & specs/017 contracts/http-api.md). Paths use `:name` parameters.
 */

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface EndpointDefinition {
  readonly method: HttpMethod;
  readonly path: string;
  readonly public: boolean;
  readonly successStatus: number;
  readonly query?: z.ZodType;
  readonly body?: z.ZodType;
  readonly response: z.ZodType;
}

const EmptyResponseSchema = z.undefined();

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
  listSources: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources",
    public: false,
    successStatus: 200,
    response: SourceListResponseSchema,
  },
  getSource: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources/:sourceId",
    public: false,
    successStatus: 200,
    response: SourceResponseSchema,
  },
  initSourceUploads: {
    method: "POST",
    path: "/api/notebooks/:notebookId/sources/uploads",
    public: false,
    successStatus: 200,
    body: InitSourceUploadsBodySchema,
    response: InitSourceUploadsResponseSchema,
  },
  completeSourceUpload: {
    method: "POST",
    path: "/api/notebooks/:notebookId/sources/:sourceId/complete",
    public: false,
    successStatus: 200,
    body: CompleteSourceUploadBodySchema,
    response: SourceResponseSchema,
  },
  createCopiedTextSource: {
    method: "POST",
    path: "/api/notebooks/:notebookId/sources/text",
    public: false,
    successStatus: 201,
    body: CreateCopiedTextBodySchema,
    response: SourceResponseSchema,
  },
  dismissFailedSource: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/sources/:sourceId/error",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  getSourceContent: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources/:sourceId/content",
    public: false,
    successStatus: 200,
    query: SourceContentQuerySchema,
    response: InspectorContentDtoSchema,
  },
  getChatHistory: {
    method: "GET",
    path: "/api/notebooks/:notebookId/chat",
    public: false,
    successStatus: 200,
    response: ChatHistoryResponseSchema,
  },
  clearChatHistory: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/chat",
    public: false,
    successStatus: 200,
    response: ClearChatResponseSchema,
  },
  searchChatHistory: {
    method: "GET",
    path: "/api/notebooks/:notebookId/chat/search",
    public: false,
    successStatus: 200,
    query: ChatSearchQuerySchema,
    response: ChatSearchResponseSchema,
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

/** Query params accepted by an endpoint (`undefined` when it takes none). */
export type EndpointQuery<N extends EndpointName> = Endpoints[N] extends {
  readonly query: infer Q extends z.ZodType;
}
  ? z.input<Q>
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
