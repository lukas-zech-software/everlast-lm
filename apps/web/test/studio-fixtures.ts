import type {
  StudioArtifactDto,
  StudioArtifactSummaryDto,
  StudioJobStatus,
} from "@everlast-lm/contracts";

/** T050 fixtures ported from v4.0-legacy apps/web/test/studio-panel.test.ts (FR-ST-10). */

export const NB = "11111111-1111-4111-8111-111111111111";
export const SRC_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const SRC_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CHUNK_1 = "01890000-0000-7000-8000-000000000001";
const CHUNK_2 = "01890000-0000-7000-8000-000000000002";

export const COMPLETED_PAYLOAD = {
  content_md: [
    "# Briefing doc",
    "",
    "## Executive summary",
    "",
    "- The treaty was signed in 1648. [1]",
    "",
    "## Quotes",
    "",
    "> <script>alert(1)</script> **bold** [2]",
    "",
  ].join("\n"),
  citations: [
    {
      badge_number: 1,
      chunk_id: CHUNK_1,
      source_id: SRC_A,
      revision: 1,
      snippet: "The treaty was signed in 1648.",
    },
    { badge_number: 2, chunk_id: CHUNK_2, source_id: SRC_B, revision: 1, snippet: "quote" },
  ],
  sections: [
    { key: "executive_summary", heading: "Executive summary" },
    { key: "quotes", heading: "Quotes" },
  ],
};

let counter = 0;

export function summary(
  status: StudioJobStatus,
  fields: Partial<StudioArtifactSummaryDto> = {},
): StudioArtifactSummaryDto {
  counter += 1;
  return {
    id: `${String(counter).padStart(8, "0")}-0000-4000-8000-000000000000`,
    notebook_id: NB,
    plugin_type: "report",
    subtype: "briefing_doc",
    status,
    title: "Briefing doc",
    output_language: "en-US",
    progress: null,
    failure:
      status === "Failed"
        ? { code: "InsufficientEvidence", message: "The selected sources do not support it." }
        : null,
    attempt: 1,
    retry_of: null,
    created_at: "2026-12-11T10:00:00.000Z",
    updated_at: "2026-12-11T10:00:00.000Z",
    ...fields,
  };
}

export function detail(row: StudioArtifactSummaryDto): StudioArtifactDto {
  return {
    ...row,
    params_json: {},
    payload_json: row.status === "Completed" ? COMPLETED_PAYLOAD : null,
    source_revisions_snapshot: [{ source_id: SRC_A, revision: 1 }],
  };
}
