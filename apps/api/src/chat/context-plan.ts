import {
  ContextPlanSchema,
  type SourceGuide,
  type UnifiedDocumentChunk,
} from "@everlast-lm/contracts";
import type { z } from "zod";

export type ContextPlan = z.infer<typeof ContextPlanSchema>;

export const CHUNK_MARKER_TOKENS = 50;

/** Retain retrieved evidence and add guides with original support while the complete prompt can fit (NFR-PERF-01). */
export function fitGuideContext(
  retrieved: UnifiedDocumentChunk[],
  candidates: SourceGuide[],
  guideEvidence: UnifiedDocumentChunk[],
  budget: number,
): { chunks: UnifiedDocumentChunk[]; guides: SourceGuide[]; guideTokens: number } {
  const chunks = [...retrieved];
  const guides: SourceGuide[] = [];
  const selectedIds = new Set(retrieved.map((chunk) => chunk.chunk_id));
  const supportById = new Map(guideEvidence.map((chunk) => [chunk.chunk_id, chunk]));
  let remaining =
    budget - retrieved.reduce((sum, chunk) => sum + chunk.token_count + CHUNK_MARKER_TOKENS, 0);
  let guideTokens = 0;
  for (const guide of candidates) {
    const support = supportById.get(guide.supporting_chunk_ids[0] ?? "");
    if (support?.source_id !== guide.source_id || support.revision !== guide.revision) continue;
    const includeSupport = !selectedIds.has(support.chunk_id);
    const summaryTokens = Math.ceil(guide.summary_md.length / 4) + CHUNK_MARKER_TOKENS;
    const cost = summaryTokens + (includeSupport ? support.token_count + CHUNK_MARKER_TOKENS : 0);
    if (cost > remaining) continue;
    if (includeSupport) {
      chunks.push(support);
      selectedIds.add(support.chunk_id);
    }
    guides.push(guide);
    guideTokens += summaryTokens;
    remaining -= cost;
  }
  return { chunks, guides, guideTokens };
}

const BROAD_PATTERNS = [
  /\bsummari[sz]e\s+(?:all\s+(?:selected\s+)?|(?:the\s+)?selected\s+)sources\b/i,
  /summarize\s+(the\s+)?(main\s+)?themes\s+across\s+(all|\d+)/i,
  /overview\s+across\s+(all|\d+)\s+sources/i,
  /themes\s+across\s+all/i,
  /across\s+all\s+\d+\s+sources/i,
  /across\s+all\s+sources/i,
  /synthesize\s+(the\s+)?themes/i,
];

function isBroadComparison(question: string): boolean {
  const comparisonParts =
    /(compare\s+)|(themes\s+(?:of|across)\s+(?:all|\d+))|[\r\n\u2028\u2029]/gi;
  let hasCompare = false;
  for (const [, compare, themes] of question.matchAll(comparisonParts)) {
    if (themes === undefined) {
      hasCompare = compare !== undefined;
    } else if (hasCompare) {
      return true;
    }
  }
  return false;
}

export function classifyQuery(question: string): "detailed" | "broad" {
  const q = question.trim();
  return BROAD_PATTERNS.some((pattern) => pattern.test(q)) || isBroadComparison(q)
    ? "broad"
    : "detailed";
}

export interface PlanChatContextInput {
  requestId: string;
  scopeManifestHash: string;
  question: string;
  model: string;
  modelVersion: string;
  inputLimit: number;
  outputReserve: number;
  instructionTokens: number;
  historyTokens: number;
  guideTokens: number;
  chunkMarkerTokens: number;
  evidenceTokens: number;
  requiredGuideIds?: string[];
  detailChunkIds?: string[];
  purpose?: "inspection" | "generation";
}

export function planChatContext(input: PlanChatContextInput): ContextPlan {
  const queryClass = classifyQuery(input.question);
  const requiredGuideIds = input.requiredGuideIds ?? [];
  const detailChunkIds = input.detailChunkIds ?? [];

  return ContextPlanSchema.parse({
    request_id: input.requestId,
    scope_manifest_hash: input.scopeManifestHash,
    purpose: input.purpose ?? "generation",
    query_class: queryClass,
    mode: "retrieval",
    model: input.model,
    model_version: input.modelVersion,
    input_limit: input.inputLimit,
    output_reserve: input.outputReserve,
    instruction_tokens: input.instructionTokens,
    history_tokens: input.historyTokens,
    guide_tokens: input.guideTokens,
    chunk_marker_tokens: input.chunkMarkerTokens,
    evidence_tokens: input.evidenceTokens,
    detail_chunk_ids: detailChunkIds,
    required_guide_ids: requiredGuideIds,
  });
}
