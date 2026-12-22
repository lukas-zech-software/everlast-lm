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
import {
  ActiveSourceScopeBodySchema,
  ChatConfigurationBodySchema,
  ChatConfigurationResponseSchema,
  FollowUpsResponseSchema,
  MessageFeedbackBodySchema,
  MessageFeedbackResponseSchema,
  NotebookOverviewResponseSchema,
} from "./chat-control.ts";
import {
  AuthorizeDriveBodySchema,
  AuthorizeDriveResponseSchema,
  DelegatedConnectionListResponseSchema,
} from "./connections.ts";
import { SourceGuideQuerySchema, SourceGuideResponseSchema } from "./guides.ts";
import {
  SourceImportAcceptedSchema,
  SourceImportRequestSchema,
  SourceOperationDtoSchema,
  SourceRenameInputSchema,
  SourceSyncAcceptedSchema,
  SourceSyncRequestSchema,
} from "./source-import.ts";
import {
  MindmapDrilldownRequestSchema,
  MindmapExportRequestSchema,
  StudioMindmapExportSceneSchema,
} from "./studio-structure.ts";
import {
  ConvertNotesToSourceBodySchema,
  CreateNoteBodySchema,
  NoteListResponseSchema,
  NoteResponseSchema,
  SaveResponseNoteRequestSchema,
  SaveResponseNoteResponseSchema,
  UpdateNoteBodySchema,
} from "./notes.ts";
import {
  NotebookPreferencesResponseSchema,
  PatchNotebookPreferencesBodySchema,
  PatchUserPreferencesBodySchema,
  SetNotebookIconBodySchema,
  UserPreferencesResponseSchema,
} from "./preferences.ts";
import {
  ConvertArtifactToSourceBodySchema,
  ConvertArtifactToSourceResponseSchema,
  CreateStudioArtifactBodySchema,
  ReportSuggestionsResultSchema,
  RetryStudioArtifactBodySchema,
  StudioArtifactListResponseSchema,
  StudioArtifactResponseSchema,
  StudioDrilldownResponseDtoSchema,
  LearningProgressResponseSchema,
  StudioExplainResponseSchema,
} from "./studio.ts";
import {
  GradeQuizQuestionRequestSchema,
  GradeQuizQuestionResponseSchema,
  RecordLearningProgressRequestSchema,
  ResetLearningProgressRequestSchema,
  StudioExplainRequestSchema,
} from "./studio-learning.ts";
import {
  InfographicExportRequestSchema,
  StudioInfographicExportSceneSchema,
} from "./studio-visuals.ts";
import {
  AcceptGuestDisclaimerBodySchema,
  AcceptGuestDisclaimerResponseSchema,
  GuestConfigResponseSchema,
  GuestRedeemBodySchema,
  GuestRedeemResponseSchema,
  GuestSessionResponseSchema,
  GuestWakeBodySchema,
  GuestWakeResponseSchema,
} from "./guest.ts";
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
  SourceMediaUrlResponseSchema,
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
  // ---- Package 4.5.3 Knowledge Curation & Text Studio (specs/018 contracts/http-api.md) ----
  // Workspace & preferences (FR-WM-02, FR-WM-03, FR-UI-02)
  setNotebookIcon: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId/icon",
    public: false,
    successStatus: 200,
    body: SetNotebookIconBodySchema,
    response: NotebookResponseSchema,
  },
  recordNotebookOpened: {
    method: "POST",
    path: "/api/notebooks/:notebookId/opened",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  getNotebookPreferences: {
    method: "GET",
    path: "/api/notebooks/:notebookId/preferences",
    public: false,
    successStatus: 200,
    response: NotebookPreferencesResponseSchema,
  },
  patchNotebookPreferences: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId/preferences",
    public: false,
    successStatus: 200,
    body: PatchNotebookPreferencesBodySchema,
    response: NotebookPreferencesResponseSchema,
  },
  getUserPreferences: {
    method: "GET",
    path: "/api/preferences",
    public: false,
    successStatus: 200,
    response: UserPreferencesResponseSchema,
  },
  patchUserPreferences: {
    method: "PATCH",
    path: "/api/preferences",
    public: false,
    successStatus: 200,
    body: PatchUserPreferencesBodySchema,
    response: UserPreferencesResponseSchema,
  },
  // Source Guides (FR-SI-02)
  getSourceGuide: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources/:sourceId/guide",
    public: false,
    successStatus: 200,
    query: SourceGuideQuerySchema,
    response: SourceGuideResponseSchema,
  },
  // Overview, chat configuration, follow-ups, feedback, save-note (FR-GC-04/05/07/09, FR-NM-02)
  getNotebookOverview: {
    method: "POST",
    path: "/api/notebooks/:notebookId/overview",
    public: false,
    successStatus: 200,
    body: ActiveSourceScopeBodySchema,
    response: NotebookOverviewResponseSchema,
  },
  getChatConfiguration: {
    method: "GET",
    path: "/api/notebooks/:notebookId/chat/configuration",
    public: false,
    successStatus: 200,
    response: ChatConfigurationResponseSchema,
  },
  patchChatConfiguration: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId/chat/configuration",
    public: false,
    successStatus: 200,
    body: ChatConfigurationBodySchema,
    response: ChatConfigurationResponseSchema,
  },
  getMessageFollowUps: {
    method: "POST",
    path: "/api/notebooks/:notebookId/chat/messages/:messageId/follow-ups",
    public: false,
    successStatus: 200,
    body: ActiveSourceScopeBodySchema,
    response: FollowUpsResponseSchema,
  },
  rateMessage: {
    method: "POST",
    path: "/api/notebooks/:notebookId/chat/messages/:messageId/feedback",
    public: false,
    successStatus: 200,
    body: MessageFeedbackBodySchema,
    response: MessageFeedbackResponseSchema,
  },
  clearMessageRating: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/chat/messages/:messageId/feedback",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  saveMessageAsNote: {
    method: "POST",
    path: "/api/notebooks/:notebookId/chat/messages/:messageId/note",
    public: false,
    successStatus: 201,
    body: SaveResponseNoteRequestSchema,
    response: SaveResponseNoteResponseSchema,
  },
  // Notes (FR-NM-01, FR-NM-03); the Note Assistant is an SSE route outside the manifest, like chat turns
  listNotes: {
    method: "GET",
    path: "/api/notebooks/:notebookId/notes",
    public: false,
    successStatus: 200,
    response: NoteListResponseSchema,
  },
  createNote: {
    method: "POST",
    path: "/api/notebooks/:notebookId/notes",
    public: false,
    successStatus: 201,
    body: CreateNoteBodySchema,
    response: NoteResponseSchema,
  },
  getNote: {
    method: "GET",
    path: "/api/notebooks/:notebookId/notes/:noteId",
    public: false,
    successStatus: 200,
    response: NoteResponseSchema,
  },
  updateNote: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId/notes/:noteId",
    public: false,
    successStatus: 200,
    body: UpdateNoteBodySchema,
    response: NoteResponseSchema,
  },
  deleteNote: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/notes/:noteId",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  convertNoteToEditable: {
    method: "POST",
    path: "/api/notebooks/:notebookId/notes/:noteId/convert-to-editable",
    public: false,
    successStatus: 201,
    response: NoteResponseSchema,
  },
  convertNotesToSource: {
    method: "POST",
    path: "/api/notebooks/:notebookId/notes/convert-to-source",
    public: false,
    successStatus: 201,
    body: ConvertNotesToSourceBodySchema,
    response: SourceResponseSchema,
  },
  // Studio reports (FR-ST-10, FR-ST-11, C-03)
  listStudioArtifacts: {
    method: "GET",
    path: "/api/notebooks/:notebookId/studio/artifacts",
    public: false,
    successStatus: 200,
    response: StudioArtifactListResponseSchema,
  },
  createStudioArtifact: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts",
    public: false,
    successStatus: 202,
    body: CreateStudioArtifactBodySchema,
    response: StudioArtifactResponseSchema,
  },
  getStudioArtifact: {
    method: "GET",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId",
    public: false,
    successStatus: 200,
    response: StudioArtifactResponseSchema,
  },
  deleteStudioArtifact: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  retryStudioArtifact: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/retry",
    public: false,
    successStatus: 202,
    body: RetryStudioArtifactBodySchema,
    response: StudioArtifactResponseSchema,
  },
  convertArtifactToSource: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/convert-to-source",
    public: false,
    successStatus: 201,
    body: ConvertArtifactToSourceBodySchema,
    response: ConvertArtifactToSourceResponseSchema,
  },
  getReportSuggestions: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/report-suggestions",
    public: false,
    successStatus: 200,
    body: ActiveSourceScopeBodySchema,
    response: ReportSuggestionsResultSchema,
  },
  // ---- Package 4.5.4 Multimodal Ingestion & Analytics (specs/019 contracts/http-api.md) ----
  importSource: {
    method: "POST",
    path: "/api/notebooks/:notebookId/sources/import",
    public: false,
    successStatus: 202,
    body: SourceImportRequestSchema,
    response: SourceImportAcceptedSchema,
  },
  renameSource: {
    method: "PATCH",
    path: "/api/notebooks/:notebookId/sources/:sourceId",
    public: false,
    successStatus: 200,
    body: SourceRenameInputSchema,
    response: SourceResponseSchema,
  },
  deleteSource: {
    method: "DELETE",
    path: "/api/notebooks/:notebookId/sources/:sourceId",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  syncSource: {
    method: "POST",
    path: "/api/notebooks/:notebookId/sources/:sourceId/sync",
    public: false,
    successStatus: 202,
    body: SourceSyncRequestSchema,
    response: SourceSyncAcceptedSchema,
  },
  getSourceOperation: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources/:sourceId/operations/:operationId",
    public: false,
    successStatus: 200,
    response: SourceOperationDtoSchema,
  },
  getSourceMediaUrl: {
    method: "GET",
    path: "/api/notebooks/:notebookId/sources/:sourceId/media",
    public: false,
    successStatus: 200,
    response: SourceMediaUrlResponseSchema,
  },
  listDriveConnections: {
    method: "GET",
    path: "/api/connections/google-drive",
    public: false,
    successStatus: 200,
    response: DelegatedConnectionListResponseSchema,
  },
  authorizeGoogleDrive: {
    method: "POST",
    path: "/api/connections/google-drive/authorize",
    public: false,
    successStatus: 201,
    body: AuthorizeDriveBodySchema,
    response: AuthorizeDriveResponseSchema,
  },
  revokeGoogleDrive: {
    method: "DELETE",
    path: "/api/connections/google-drive/:connectionId",
    public: false,
    successStatus: 204,
    response: EmptyResponseSchema,
  },
  cancelStudioArtifact: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/cancel",
    public: false,
    successStatus: 200,
    response: StudioArtifactResponseSchema,
  },
  mindmapDrilldown: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/drilldown",
    public: false,
    successStatus: 200,
    body: MindmapDrilldownRequestSchema,
    response: StudioDrilldownResponseDtoSchema,
  },
  exportMindmap: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/export-mindmap",
    public: false,
    successStatus: 200,
    body: MindmapExportRequestSchema,
    response: StudioMindmapExportSceneSchema,
  },
  getLearningProgress: {
    method: "GET",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/progress",
    public: false,
    successStatus: 200,
    response: LearningProgressResponseSchema,
  },
  recordLearningProgress: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/progress",
    public: false,
    successStatus: 200,
    body: RecordLearningProgressRequestSchema,
    response: LearningProgressResponseSchema,
  },
  resetLearningProgress: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/progress/reset",
    public: false,
    successStatus: 200,
    body: ResetLearningProgressRequestSchema,
    response: LearningProgressResponseSchema,
  },
  gradeQuizAnswer: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/grade",
    public: false,
    successStatus: 200,
    body: GradeQuizQuestionRequestSchema,
    response: GradeQuizQuestionResponseSchema,
  },
  explainLearningItem: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/explain",
    public: false,
    successStatus: 200,
    body: StudioExplainRequestSchema,
    response: StudioExplainResponseSchema,
  },
  exportInfographic: {
    method: "POST",
    path: "/api/notebooks/:notebookId/studio/artifacts/:artifactId/export-infographic",
    public: false,
    successStatus: 200,
    body: InfographicExportRequestSchema,
    response: StudioInfographicExportSceneSchema,
  },
  // Package 4.5.8 (FR-GA-01..06; specs/022 contracts/http-api.md)
  guestConfig: {
    method: "GET",
    path: "/guest/config",
    public: true,
    successStatus: 200,
    response: GuestConfigResponseSchema,
  },
  guestWake: {
    method: "POST",
    path: "/guest/wake",
    public: true,
    successStatus: 200,
    body: GuestWakeBodySchema,
    response: GuestWakeResponseSchema,
  },
  guestRedeem: {
    method: "POST",
    path: "/guest/redeem",
    public: true,
    successStatus: 200,
    body: GuestRedeemBodySchema,
    response: GuestRedeemResponseSchema,
  },
  guestSession: {
    method: "GET",
    path: "/guest/session",
    public: false,
    successStatus: 200,
    response: GuestSessionResponseSchema,
  },
  acceptGuestDisclaimer: {
    method: "POST",
    path: "/guest/disclaimer/accept",
    public: false,
    successStatus: 200,
    body: AcceptGuestDisclaimerBodySchema,
    response: AcceptGuestDisclaimerResponseSchema,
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
