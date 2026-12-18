import type { ReactElement } from "react";
import type { HydratedCitationDto, StudioEvidenceRef } from "@everlast-lm/contracts";

/** Citation buttons of a Studio item that open the Source Inspector (FR-SI-04, D13). */

export function hydrateEvidence(
  citation: StudioEvidenceRef,
  sourceTitles: Readonly<Record<string, string>>,
): HydratedCitationDto {
  return {
    badge_number: citation.badge_number,
    source_id: citation.source_id,
    chunk_id: citation.chunk_id,
    status: citation.source_id in sourceTitles ? "available" : "deleted",
    source_title: sourceTitles[citation.source_id] ?? null,
    source_media_type: null,
    snippet: citation.snippet,
    locator: null,
  };
}

export function EvidenceBadges({
  citations,
  testId,
  onSelect,
}: {
  citations: readonly StudioEvidenceRef[];
  testId: string;
  onSelect: (citation: StudioEvidenceRef) => void;
}): ReactElement {
  return (
    <span>
      {citations.map((citation) => (
        <button
          key={`${citation.badge_number}-${citation.chunk_id}`}
          type="button"
          data-testid={testId}
          aria-label={`Citation ${citation.badge_number}`}
          title={citation.snippet}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(citation);
          }}
        >
          [{citation.badge_number}]
        </button>
      ))}
    </span>
  );
}
