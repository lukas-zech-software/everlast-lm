import {
  DATA_TABLE_MISSING_MARKER,
  type MindmapNode,
  type StudioDataTablePayload,
  type StudioMindmapPayload,
} from "@everlast-lm/contracts";
import { SRC_A, SRC_B } from "./studio-fixtures.ts";

/** TEST-ONLY mindmap and data table payloads ported from the v4.0-legacy Studio web tests. */

const ref = (badge: 1 | 2, snippet: string) => ({
  badge_number: badge,
  chunk_id: `01965b10-0000-7000-8000-00000000130${badge}`,
  source_id: badge === 1 ? SRC_A : SRC_B,
  revision: 1,
  snippet,
});

const cite = ref(1, "Grounded architecture fact.");

function node(id: string, label: string, children: MindmapNode[] = []): MindmapNode {
  return {
    id,
    label,
    summary: `${label} summary.`,
    label_citations: [cite],
    summary_citations: [cite],
    children,
  };
}

/** root + 7 branches + 28 subtopics + 84 leaves = 120 nodes. */
export function tree120(): StudioMindmapPayload {
  const branches = Array.from({ length: 7 }, (_, b) =>
    node(
      `branch_${b + 1}`,
      `Primary Branch ${b + 1}`,
      Array.from({ length: 4 }, (__, c) =>
        node(
          `sub_${b + 1}_${c + 1}`,
          `Subtopic ${b + 1}.${c + 1}`,
          Array.from({ length: 3 }, (___, l) =>
            node(`leaf_${b + 1}_${c + 1}_${l + 1}`, `Leaf Topic ${b + 1}.${c + 1}.${l + 1}`),
          ),
        ),
      ),
    ),
  );
  return {
    root_node: node("root", "Enterprise System Map", branches),
    node_count: 120,
    max_depth: 4,
    initial_expanded_depth: 2,
    insufficient_evidence_note: null,
    citations: [cite],
  };
}

export function tableData(): StudioDataTablePayload {
  const ref1 = ref(1, "Vendor Alpha costs $10/month and $12/month in addendum.");
  const ref2 = ref(2, "Vendor Beta costs $15/month with 99.95% SLA.");
  const supported = (value: string) => ({
    state: "supported" as const,
    display_text: value,
    disagreement: false as const,
    values: [{ value, citations: [ref2] }],
  });
  return {
    schema_id: "vendor_comparison",
    focus_prompt: "Compare pricing and SLA",
    columns: [
      { id: "pricing", label: "Pricing", citations: [ref1, ref2] },
      { id: "sla", label: "SLA", citations: [ref2] },
    ],
    rows: [
      {
        item_id: "row_1",
        item_label: "Vendor Beta",
        item_citations: [ref2],
        cells: { pricing: supported("$15/month"), sla: supported("99.95% SLA") },
      },
      {
        item_id: "row_2",
        item_label: "Vendor Alpha",
        item_citations: [ref1],
        cells: {
          pricing: {
            state: "conflict",
            display_text: "$10/month vs. $12/month",
            disagreement: true,
            values: [
              { value: "$10/month", citations: [ref1] },
              { value: "$12/month", citations: [ref2] },
            ],
          },
          sla: {
            state: "missing",
            display_text: DATA_TABLE_MISSING_MARKER,
            disagreement: false,
            values: [],
          },
        },
      },
    ],
    citations: [ref1, ref2],
  };
}
