import { describe, expect, expectTypeOf, it } from "vitest";
import { ENDPOINTS, type EndpointName, type EndpointResponse } from "@everlast-lm/contracts";
import type { AuthController } from "../src/auth/auth.controller.ts";
import type { ChatController } from "../src/chat/chat.controller.ts";
import type { HealthController } from "../src/health/health.controller.ts";
import type { DeletionsController } from "../src/notebooks/deletions.controller.ts";
import type { NotebooksController } from "../src/notebooks/notebooks.controller.ts";
import type { SourcesController } from "../src/sources/sources.controller.ts";

/**
 * specs/016 T073 / specs/017 T037 — every controller method returns the `ENDPOINTS` manifest's response type
 * for its route (FR-029, FR-PL-03). The frontend half lives in apps/web/test/endpoint-types.test.ts (CC-09).
 */

type Returned<C, M extends keyof C> = C[M] extends (...args: never[]) => infer R
  ? Awaited<R>
  : never;

/** One entry per manifest endpoint: a missing route or a different return type fails type-checking. */
interface ControllerRoutes {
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
  getNotebookDeletion: Returned<DeletionsController, "get">;
  listSources: Returned<SourcesController, "list">;
  getSource: Returned<SourcesController, "get">;
  initSourceUploads: Returned<SourcesController, "initUploads">;
  completeSourceUpload: Returned<SourcesController, "completeUpload">;
  createCopiedTextSource: Returned<SourcesController, "createText">;
  dismissFailedSource: Returned<SourcesController, "dismissError">;
  getSourceContent: Returned<SourcesController, "inspectContent">;
  getChatHistory: Returned<ChatController, "getHistory">;
  clearChatHistory: Returned<ChatController, "clearHistory">;
  searchChatHistory: Returned<ChatController, "searchHistory">;
}

const ROUTES = [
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
  "getNotebookDeletion",
  "listSources",
  "getSource",
  "initSourceUploads",
  "completeSourceUpload",
  "createCopiedTextSource",
  "dismissFailedSource",
  "getSourceContent",
  "getChatHistory",
  "clearChatHistory",
  "searchChatHistory",
] as const satisfies ReadonlyArray<keyof ControllerRoutes>;

describe("FR-029: controller return types come from ENDPOINTS", () => {
  it("every controller route returns EndpointResponse<N> for its manifest entry", () => {
    expectTypeOf<ControllerRoutes>().toEqualTypeOf<{ [N in EndpointName]: EndpointResponse<N> }>();
  });

  it("the route table covers the whole manifest", () => {
    expect([...ROUTES].sort()).toEqual(Object.keys(ENDPOINTS).sort());
  });
});
