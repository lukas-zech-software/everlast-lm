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
  status: "answered" | "insufficient_evidence";
  sentences: DraftSentence[];
  refusal_reason?: string | undefined;
}

export interface HistoryTurn {
  question: string;
  answer: string;
}

export interface GroundedModelInput {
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
  notebook_id: string;
  request_id: string;
  active_source_ids: string[];
  retrieved_chunk_ids: string[];
  retrieved_source_ids: string[];
  prompt_history: HistoryTurn[];
  prompt_chunk_ids: string[];
  published_kind: "answer" | "refusal";
  published_text: string;
  citation_chunk_ids: string[];
  rejected_draft_reason?: string;
}

export type TurnObserver = (observation: TurnObservation) => void;
