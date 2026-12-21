import { describe, expect, expectTypeOf, it } from "vitest";
import { ENDPOINTS, type EndpointName, type EndpointResponse } from "@everlast-lm/contracts";
import type { AuthController } from "../src/auth/auth.controller.ts";
import type { GuestController } from "../src/guest/guest.controller.ts";
import type { ChatControlController } from "../src/chat-control/chat-control.controller.ts";
import type { SourceGuidesController } from "../src/source-guides/source-guides.controller.ts";
import type { NotesController } from "../src/notes/notes.controller.ts";
import type { ChatController } from "../src/chat/chat.controller.ts";
import type { HealthController } from "../src/health/health.controller.ts";
import type { DeletionsController } from "../src/notebooks/deletions.controller.ts";
import type { NotebooksController } from "../src/notebooks/notebooks.controller.ts";
import type { PreferencesController } from "../src/preferences/preferences.controller.ts";
import type { ConnectionsController } from "../src/connections/connections.controller.ts";
import type { SourcesController } from "../src/sources/sources.controller.ts";
import type { LearningController } from "../src/studio/learning.controller.ts";
import type { VisualExportController } from "../src/studio/visual-export.controller.ts";
import type { StudioController } from "../src/studio/studio.controller.ts";

/**
 * specs/016 T073 / specs/017 T037 — every controller method returns the `ENDPOINTS` manifest's response type
 * for its route (FR-029, FR-PL-03). The frontend half lives in apps/web/test/endpoint-types.test.ts (CC-09).
 */

type Returned<C, M extends keyof C> = C[M] extends (...args: never[]) => infer R
  ? Awaited<R>
  : never;

/**
 * Package 4.5.3 manifest entries whose controller had not landed yet (specs/018 T020). Each user story removed its
 * keys; [018-curation-text-studio] T088: the union is `never` — every manifest endpoint has a typed controller route.
 */
export type PendingCurationRoute = never;

/**
 * Package 4.5.4 manifest entries whose NestJS controller route has not landed yet (specs/019 T008). Each story
 * removes its keys until US7 verifies `PendingMultimodalRoute = never`.
 */
export type PendingMultimodalRoute = never;

type ImplementedEndpointName = Exclude<EndpointName, PendingMultimodalRoute>;

/** One entry per manifest endpoint: a missing route or a different return type fails type-checking. */
interface ControllerRoutes {
  saveMessageAsNote: Returned<ChatControlController, "saveMessageAsNote">;
  getNotebookOverview: Returned<ChatControlController, "getOverview">;
  getChatConfiguration: Returned<ChatControlController, "getConfiguration">;
  patchChatConfiguration: Returned<ChatControlController, "patchConfiguration">;
  getMessageFollowUps: Returned<ChatControlController, "getFollowUps">;
  rateMessage: Returned<ChatControlController, "rate">;
  clearMessageRating: Returned<ChatControlController, "clearRating">;
  getSourceGuide: Returned<SourceGuidesController, "get">;
  listNotes: Returned<NotesController, "list">;
  createNote: Returned<NotesController, "create">;
  getNote: Returned<NotesController, "get">;
  updateNote: Returned<NotesController, "update">;
  deleteNote: Returned<NotesController, "remove">;
  convertNoteToEditable: Returned<NotesController, "convertToEditable">;
  convertNotesToSource: Returned<NotesController, "convertToSource">;
  listStudioArtifacts: Returned<StudioController, "list">;
  getReportSuggestions: Returned<StudioController, "suggest">;
  createStudioArtifact: Returned<StudioController, "create">;
  getStudioArtifact: Returned<StudioController, "get">;
  deleteStudioArtifact: Returned<StudioController, "remove">;
  retryStudioArtifact: Returned<StudioController, "retry">;
  cancelStudioArtifact: Returned<StudioController, "cancel">;
  mindmapDrilldown: Returned<StudioController, "drilldown">;
  exportMindmap: Returned<StudioController, "exportMindmap">;
  getLearningProgress: Returned<LearningController, "getProgress">;
  recordLearningProgress: Returned<LearningController, "recordProgress">;
  resetLearningProgress: Returned<LearningController, "resetProgress">;
  gradeQuizAnswer: Returned<LearningController, "grade">;
  explainLearningItem: Returned<LearningController, "explain">;
  exportInfographic: Returned<VisualExportController, "exportInfographic">;
  convertArtifactToSource: Returned<StudioController, "convertToSource">;

  health: Returned<HealthController, "health">;
  readiness: Returned<HealthController, "readiness">;
  authConfig: Returned<AuthController, "authConfig">;
  localLogin: Returned<AuthController, "localLogin">;
  listNotebooks: Returned<NotebooksController, "list">;
  createNotebook: Returned<NotebooksController, "create">;
  getNotebook: Returned<NotebooksController, "get">;
  renameNotebook: Returned<NotebooksController, "rename">;
  deleteNotebook: Returned<NotebooksController, "delete">;
  getNotebookQuota: Returned<NotebooksController, "quota">;
  setNotebookIcon: Returned<NotebooksController, "setIcon">;
  recordNotebookOpened: Returned<NotebooksController, "recordOpened">;
  getUserPreferences: Returned<PreferencesController, "getUser">;
  patchUserPreferences: Returned<PreferencesController, "patchUser">;
  getNotebookPreferences: Returned<PreferencesController, "getNotebook">;
  patchNotebookPreferences: Returned<PreferencesController, "patchNotebook">;
  getNotebookDeletion: Returned<DeletionsController, "get">;
  listSources: Returned<SourcesController, "list">;
  getSource: Returned<SourcesController, "get">;
  initSourceUploads: Returned<SourcesController, "initUploads">;
  completeSourceUpload: Returned<SourcesController, "completeUpload">;
  createCopiedTextSource: Returned<SourcesController, "createText">;
  dismissFailedSource: Returned<SourcesController, "dismissError">;
  getSourceContent: Returned<SourcesController, "inspectContent">;
  importSource: Returned<SourcesController, "importSource">;
  renameSource: Returned<SourcesController, "rename">;
  deleteSource: Returned<SourcesController, "remove">;
  syncSource: Returned<SourcesController, "sync">;
  getSourceOperation: Returned<SourcesController, "getOperation">;
  getSourceMediaUrl: Returned<SourcesController, "mediaUrl">;
  listDriveConnections: Returned<ConnectionsController, "list">;
  authorizeGoogleDrive: Returned<ConnectionsController, "authorize">;
  revokeGoogleDrive: Returned<ConnectionsController, "revoke">;
  getChatHistory: Returned<ChatController, "getHistory">;
  clearChatHistory: Returned<ChatController, "clearHistory">;
  searchChatHistory: Returned<ChatController, "searchHistory">;
  guestConfig: Returned<GuestController, "getConfig">;
  guestWake: Returned<GuestController, "wake">;
  guestRedeem: Returned<GuestController, "redeem">;
  guestSession: Returned<GuestController, "getSession">;
  acceptGuestDisclaimer: Returned<GuestController, "acceptDisclaimer">;
}

const ROUTES = [
  "saveMessageAsNote",
  "getNotebookOverview",
  "getChatConfiguration",
  "patchChatConfiguration",
  "getMessageFollowUps",
  "rateMessage",
  "clearMessageRating",
  "listStudioArtifacts",
  "getReportSuggestions",
  "createStudioArtifact",
  "getStudioArtifact",
  "deleteStudioArtifact",
  "retryStudioArtifact",
  "cancelStudioArtifact",
  "mindmapDrilldown",
  "exportMindmap",
  "getLearningProgress",
  "recordLearningProgress",
  "resetLearningProgress",
  "gradeQuizAnswer",
  "explainLearningItem",
  "exportInfographic",
  "convertArtifactToSource",
  "getSourceGuide",
  "listNotes",
  "createNote",
  "getNote",
  "updateNote",
  "deleteNote",
  "convertNoteToEditable",
  "convertNotesToSource",

  "health",
  "readiness",
  "authConfig",
  "localLogin",
  "listNotebooks",
  "createNotebook",
  "getNotebook",
  "renameNotebook",
  "deleteNotebook",
  "getNotebookQuota",
  "setNotebookIcon",
  "recordNotebookOpened",
  "getUserPreferences",
  "patchUserPreferences",
  "getNotebookPreferences",
  "patchNotebookPreferences",
  "getNotebookDeletion",
  "listSources",
  "getSource",
  "initSourceUploads",
  "completeSourceUpload",
  "createCopiedTextSource",
  "dismissFailedSource",
  "getSourceContent",
  "importSource",
  "renameSource",
  "deleteSource",
  "syncSource",
  "getSourceOperation",
  "getSourceMediaUrl",
  "listDriveConnections",
  "authorizeGoogleDrive",
  "revokeGoogleDrive",
  "getChatHistory",
  "clearChatHistory",
  "searchChatHistory",
  "guestConfig",
  "guestWake",
  "guestRedeem",
  "guestSession",
  "acceptGuestDisclaimer",
] as const satisfies ReadonlyArray<keyof ControllerRoutes>;

describe("FR-029: controller return types come from ENDPOINTS", () => {
  it("every controller route returns EndpointResponse<N> for its manifest entry", () => {
    expectTypeOf<ControllerRoutes>().toEqualTypeOf<{
      [N in ImplementedEndpointName]: EndpointResponse<N>;
    }>();
  });

  it("the route table covers the whole manifest", () => {
    const pending = new Set<string>();
    expect([...ROUTES].sort()).toEqual(
      Object.keys(ENDPOINTS)
        .filter((k) => !pending.has(k))
        .sort(),
    );
  });

  it("T088: no package 4.5.3 route is pending", () => {
    expectTypeOf<PendingCurationRoute>().toEqualTypeOf<never>();
  });

  it("T070: no package 4.5.4 route is pending", () => {
    expectTypeOf<PendingMultimodalRoute>().toEqualTypeOf<never>();
  });
});
