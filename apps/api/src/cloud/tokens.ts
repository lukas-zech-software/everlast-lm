import type { SourceGuide, UnifiedDocumentChunk } from "@everlast-lm/contracts";

/**
 * Dependency injection tokens and port types for cloud/model adapters (FR-PL-01, NFR-SEC-01, D23).
 * Tests and eval harnesses override these via `AppOverrides` in `@everlast-lm/api/testing`.
 */

export const OBJECT_STORAGE = Symbol("OBJECT_STORAGE");
export const EMBEDDER = Symbol("EMBEDDER");
export const GROUNDED_MODEL = Symbol("GROUNDED_MODEL");
export const JOB_NOTIFIER = Symbol("JOB_NOTIFIER");
export const TURN_OBSERVER = Symbol("TURN_OBSERVER");

export interface DraftSentence {
  text: string;
  citations: string[];
  kind: "claim" | "meta";
}

export interface GroundedDraft {
  status: "answered" | "not_in_sources";
  missing_topic?: string | undefined;
  sentences: DraftSentence[];
}

export interface HistoryTurn {
  question: string;
  answer: string;
}

export interface GroundedModelInput {
  operationalProbe?: boolean | undefined;
  question: string;
  chunks: UnifiedDocumentChunk[];
  history: HistoryTurn[];
  signal?: AbortSignal | undefined;
  guides?: SourceGuide[] | undefined;
}

export interface GroundedModel {
  readonly id: string;
  generate: (input: GroundedModelInput) => Promise<GroundedDraft>;
}

/** The model returned output that failed structured draft parsing (treated as unverifiable). */
export class UnverifiableDraftError extends Error {
  constructor(message = "Model returned an unverifiable draft") {
    super(message);
    this.name = "UnverifiableDraftError";
  }
}

export type JobNotifier = () => void;

export interface TurnObservation {
  requestId: string;
  notebookId: string;
  snapshot: Array<{ source_id: string; revision: number }>;
  retrieved: Array<{ chunk_id: string; source_id: string; revision: number; text: string }>;
  modelInput: GroundedModelInput | null;
  draft: GroundedDraft | null;
  result:
    | {
        kind: "answer";
        content: string;
        citations: Array<{
          badge_number: number;
          source_id: string;
          chunk_id: string;
          revision: number;
        }>;
      }
    | {
        kind: "refusal";
        content: string;
        reason: "not_in_sources" | "invalid_citation" | "uncited_claim" | "unverifiable";
      };
}

export type TurnObserver = (observation: TurnObservation) => void;
