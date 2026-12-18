import {
  AppError,
  inspectMindmapTree,
  type MindmapNode,
  type SourceRevisionPair,
  type StudioEvidenceRef,
  type StudioMindmapPayload,
} from "@everlast-lm/contracts";
import { RequestValidationError } from "../common/error-envelope.ts";

/**
 * [019-multimodal-analytics] T043 — server-side guard of the mindmap node drilldown (FR-ST-09, C-02, NFR-EVAL-04).
 * Node and parent labels come only from the stored tree. Every source supporting the node and its parent must be in
 * the caller's current selection at the cited revision, checked before any prompt, model call or chat write.
 */

export interface DrilldownTarget {
  node: MindmapNode;
  parent: MindmapNode | null;
}

export function drilldownTarget(payload: StudioMindmapPayload, nodeId: string): DrilldownTarget {
  const metrics = inspectMindmapTree(payload.root_node);
  const node = metrics.nodesById.get(nodeId);
  if (!node) {
    throw new RequestValidationError([
      { path: ["node_id"], message: "This mindmap has no such node." },
    ]);
  }
  const parentId = metrics.parentById.get(nodeId) ?? null;
  return { node, parent: parentId ? (metrics.nodesById.get(parentId) ?? null) : null };
}

export function supportingCitations({ node, parent }: DrilldownTarget): StudioEvidenceRef[] {
  return [node, parent].flatMap((n) => (n ? [...n.label_citations, ...n.summary_citations] : []));
}

export function assertSupportingSourcesSelected(
  target: DrilldownTarget,
  selected: readonly SourceRevisionPair[],
): void {
  const revisions = new Map(selected.map((p) => [p.source_id, p.revision]));
  if (supportingCitations(target).some((c) => revisions.get(c.source_id) !== c.revision)) {
    throw new AppError(
      "StudioDrilldownUnsupported",
      409,
      "Select all supporting sources for this mindmap node and its parent branch before asking in chat.",
    );
  }
}

export function drilldownPrompt({ node, parent }: DrilldownTarget): string {
  return parent
    ? `Explain the subtopic "${node.label}" in the context of "${parent.label}" using only the selected sources, and cite supporting passages.`
    : `Explain the central topic "${node.label}" using only the selected sources, and cite supporting passages.`;
}
