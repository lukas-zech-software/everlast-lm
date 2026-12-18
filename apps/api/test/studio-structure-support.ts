import { seedReadySource } from "@everlast-lm/db/testing";
import {
  DeterministicDataTableModel,
  DeterministicMindmapModel,
} from "@everlast-lm/studio/testing";
import type { AppOverrides } from "../src/testing/index.ts";
import { startNotesApi, type NotesApi } from "./notes-support.ts";

/**
 * TEST-ONLY mindmap / data table harness ([019-multimodal-analytics] T040/T050, ported from v4.0-legacy
 * apps/api/test/notes-pg-support.ts usage): the real NestJS API with the deterministic structured Studio models.
 */

export const OWNER = "studio-33-owner";
export const OTHER = "studio-33-other";

export interface StructureArtifactView {
  id: string;
  plugin_type: string;
  status: string;
  title: string;
  attempt?: number;
  retry_of?: string | null;
  payload_json: unknown;
}

export interface StructureArtifactEnvelope {
  artifact: StructureArtifactView;
  unavailable?: { code: string; message: string };
}

export interface StructureErrorEnvelope {
  error: { code: string };
}

export interface StructureResponse<T> {
  status: number;
  json: T;
}

export interface StructureApi extends Omit<NotesApi, "call"> {
  call: <T = unknown>(
    as: string,
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<StructureResponse<T>>;
  seed: (notebookId: string, title: string, pages: string[]) => ReturnType<typeof seedReadySource>;
  waitTerminal: (notebookId: string, id: string) => Promise<StructureArtifactEnvelope>;
}

export const studio = (notebookId: string) => `/api/notebooks/${notebookId}/studio`;

export async function startStructureApi(overrides: AppOverrides = {}): Promise<StructureApi> {
  const notes = await startNotesApi({
    mindmapModel: new DeterministicMindmapModel(),
    dataTableModel: new DeterministicDataTableModel(),
    ...overrides,
  });
  const call = notes.call as StructureApi["call"];
  return {
    ...notes,
    call,
    async seed(notebookId, title, pages) {
      return seedReadySource(notes.api.db.pool, await notes.userId(OWNER), notebookId, {
        title,
        mediaType: "text/plain",
        pages,
        embed: (t) => notes.embedder.embed(t, "RETRIEVAL_DOCUMENT"),
      });
    },
    async waitTerminal(notebookId, id) {
      for (let i = 0; i < 400; i++) {
        const r = await call<StructureArtifactEnvelope>(
          OWNER,
          "GET",
          `${studio(notebookId)}/artifacts/${id}`,
        );
        if (["Completed", "Failed", "Cancelled"].includes(r.json.artifact.status)) return r.json;
        await new Promise((res) => setTimeout(res, 15));
      }
      throw new Error("Studio job never finished");
    },
  };
}
