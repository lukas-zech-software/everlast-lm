import type { UnifiedDocumentChunk } from "@everlast-lm/contracts";
import type { StoredCitation } from "@everlast-lm/db";
import type { GroundedDraft } from "./draft.ts";
import { neutralizeMarkers } from "./sanitize.ts";

/**
 * Deterministic citation verifier (FR-GC-01, FR-GC-02, D13, NFR-EVAL-02).
 * Runs on every draft: the retrieved chunk set for this answer is the only valid citation universe.
 * Any invalid or missing citation on a factual claim withholds the whole draft and yields a refusal.
 */

export const REFUSAL_UNVERIFIED =
  "I can't give a verified answer to this from the selected sources.";

function sanitizeTopic(topic = ""): string {
  const clean = neutralizeMarkers(topic).replace(/\s+/g, " ").trim();
  let end = clean.length;
  while (end > 0 && ".?!".includes(clean.charAt(end - 1))) {
    end--;
  }
  return clean.slice(0, end).slice(0, 120);
}

export function notInSourcesMessage(topic?: string): string {
  const clean = sanitizeTopic(topic);
  return clean
    ? `The selected sources do not contain information about ${clean}.`
    : "The selected sources do not contain information to answer this question.";
}

export type VerificationResult =
  | { kind: "answer"; content: string; citations: StoredCitation[] }
  | {
      kind: "refusal";
      content: string;
      reason: "not_in_sources" | "invalid_citation" | "uncited_claim" | "unverifiable";
    };

export function badgeMarker(n: number): string {
  return `[[${n}]]`;
}

function getOrAssignBadge(
  chunk: UnifiedDocumentChunk,
  badgeOf: Map<string, number>,
  citations: StoredCitation[],
): number {
  const existing = badgeOf.get(chunk.chunk_id);
  if (existing !== undefined) {
    return existing;
  }
  const nextBadge = badgeOf.size + 1;
  badgeOf.set(chunk.chunk_id, nextBadge);
  citations.push({
    badge_number: nextBadge,
    source_id: chunk.source_id,
    chunk_id: chunk.chunk_id,
    revision: chunk.revision,
  });
  return nextBadge;
}

export function verifyDraft(
  draft: GroundedDraft,
  retrieved: UnifiedDocumentChunk[],
): VerificationResult {
  const universe = new Map(retrieved.map((c) => [c.chunk_id, c]));
  const claims = draft.sentences.filter((s) => s.kind === "claim");

  if (draft.status === "not_in_sources" || claims.length === 0) {
    return {
      kind: "refusal",
      content: notInSourcesMessage(draft.missing_topic),
      reason: "not_in_sources",
    };
  }

  const badgeOf = new Map<string, number>();
  const citations: StoredCitation[] = [];
  const parts: string[] = [];
  for (const sentence of draft.sentences) {
    const ids = [...new Set(sentence.citations)];
    if (sentence.kind === "claim" && ids.length === 0) {
      return { kind: "refusal", content: REFUSAL_UNVERIFIED, reason: "uncited_claim" };
    }
    const badges: string[] = [];
    for (const id of ids) {
      const chunk = universe.get(id);
      if (!chunk) {
        return { kind: "refusal", content: REFUSAL_UNVERIFIED, reason: "invalid_citation" };
      }
      badges.push(badgeMarker(getOrAssignBadge(chunk, badgeOf, citations)));
    }
    const text = neutralizeMarkers(sentence.text).trim();
    parts.push(`${text}${badges.join("")}`);
  }
  return { kind: "answer", content: parts.join(" "), citations };
}

/** Plain-text rendering of a stored answer for history context (markers removed). */
export function stripBadges(content: string): string {
  return content.replace(/\[\[\d+\]\]/g, "");
}
