import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import type { StudioArtifactDto, StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { DeterministicReportModel } from "@everlast-lm/studio/testing";
import type { AppOverrides, ReportModelClient } from "../src/testing/index.ts";
import { startNotesApi, type ApiErrorBody, type NotesApi } from "./notes-support.ts";

/**
 * TEST-ONLY Studio harness ([018-curation-text-studio] T047/T048, ported from v4.0-legacy
 * apps/api/test/studio-artifacts.test.ts and studio-runtime.integration.test.ts): the real NestJS API over
 * PostgreSQL with a controllable report model TEST DOUBLE that wraps the deterministic model.
 */

type ExtractRequest = Parameters<ReportModelClient["extract"]>[0];
type ComposeRequest = Parameters<ReportModelClient["compose"]>[0];
type ReportBlocks = Awaited<ReturnType<ReportModelClient["compose"]>>;
type ReportFindings = Awaited<ReturnType<ReportModelClient["extract"]>>;

export type ReportMode =
  "ok" | "invalid_citation" | "missing_section" | "insufficient" | "throw_secret";

export const SECRET_MODEL_TEXT = "SECRET-MODEL-OUTPUT-4711";

/** Deterministic report model whose behaviour a test switches; `hold()` parks every call until `open()`. */
export class ControlledReportModel implements ReportModelClient {
  private readonly inner = new DeterministicReportModel();
  private gate: Promise<void> | null = null;
  private release: (() => void) | null = null;
  private entered: (() => void) | null = null;
  mode: ReportMode = "ok";
  extractCalls: ExtractRequest[] = [];
  composeCalls: ComposeRequest[] = [];

  /** Parks the next model call; resolves the returned promise once a call is parked. */
  hold(): Promise<void> {
    this.gate = new Promise((resolve) => (this.release = resolve));
    return new Promise((resolve) => (this.entered = resolve));
  }

  open(): void {
    this.release?.();
    this.gate = null;
    this.release = null;
  }

  private async wait(): Promise<void> {
    if (!this.gate) return;
    this.entered?.();
    this.entered = null;
    await this.gate;
  }

  async extract(request: ExtractRequest): Promise<ReportFindings> {
    this.extractCalls.push(request);
    await this.wait();
    if (this.mode === "insufficient") return [];
    if (this.mode === "throw_secret") throw new Error(`upstream said: ${SECRET_MODEL_TEXT}`);
    return this.inner.extract(request);
  }

  async compose(request: ComposeRequest): Promise<ReportBlocks> {
    this.composeCalls.push(request);
    const blocks = await this.inner.compose(request);
    if (this.mode === "invalid_citation") {
      return blocks.map((b, i) =>
        i === 0
          ? {
              ...b,
              items: b.items.map((item) => ({
                ...item,
                chunk_id: "01890000-0000-7000-8000-999999999999",
              })),
            }
          : b,
      );
    }
    if (this.mode === "missing_section") return blocks.slice(1);
    return blocks;
  }
}

export interface StudioApi extends NotesApi {
  report: ControlledReportModel;
  createReport: (
    as: string,
    notebookId: string,
    body: Record<string, unknown>,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; json: { artifact: StudioArtifactDto; error?: ApiErrorBody } }>;
  getArtifact: (
    as: string,
    notebookId: string,
    artifactId: string,
  ) => Promise<{ status: number; json: { artifact: StudioArtifactDto; error?: ApiErrorBody } }>;
  listArtifacts: (as: string, notebookId: string) => Promise<StudioArtifactSummaryDto[]>;
  /** Polls until the artifact leaves `Queued`/`Running` (inline D16 runner). */
  settle: (as: string, notebookId: string, artifactId: string) => Promise<StudioArtifactDto>;
}

export const HISTORY_TEXT =
  "The Peace of Westphalia was signed in 1648 by Axel Oxenstierna. Sovereignty is the principle that each state " +
  "has exclusive authority over its own territory. The Congress of Vienna met in 1815 under Klemens Metternich. " +
  "The balance of power is a policy in which states form alliances. Otto von Bismarck proclaimed the German " +
  "Empire in 1871.";

export const UNDATED_TEXT =
  "Ada Lovelace described an analytical engine program. A compiler is a program that translates source code. " +
  "Grace Hopper built an early compiler for business data. Charles Babbage designed the difference engine.";

export async function startStudioApi(overrides: AppOverrides = {}): Promise<StudioApi> {
  const report = new ControlledReportModel();
  const notes = await startNotesApi({ reportModel: report, ...overrides });
  const base = (nb: string) => `/api/notebooks/${nb}/studio/artifacts`;
  const api: StudioApi = {
    ...notes,
    report,
    async createReport(as, notebookId, body, headers = {}) {
      const res = await notes.api.fetch(base(notebookId), {
        method: "POST",
        as,
        headers,
        json: { plugin_type: "report", request_id: randomUUID(), ...body },
      });
      const text = await res.text();
      return {
        status: res.status,
        json: (text ? JSON.parse(text) : null) as {
          artifact: StudioArtifactDto;
          error?: ApiErrorBody;
        },
      };
    },
    async getArtifact(as, notebookId, artifactId) {
      const r = await notes.call(as, "GET", `${base(notebookId)}/${artifactId}`);
      return r as { status: number; json: { artifact: StudioArtifactDto; error?: ApiErrorBody } };
    },
    async listArtifacts(as, notebookId) {
      const r = await notes.call(as, "GET", base(notebookId));
      expect(r.status).toBe(200);
      return (r.json as { artifacts: StudioArtifactSummaryDto[] }).artifacts;
    },
    async settle(as, notebookId, artifactId) {
      for (let i = 0; i < 400; i++) {
        const { json } = await api.getArtifact(as, notebookId, artifactId);
        if (json.artifact.status !== "Queued" && json.artifact.status !== "Running") {
          return json.artifact;
        }
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`artifact ${artifactId} did not settle`);
    },
  };
  return api;
}
