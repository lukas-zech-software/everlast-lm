"use client";

import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import {
  StudioReportPayloadSchema,
  type HydratedCitationDto,
  type StudioArtifactDto,
  type StudioReportPayload,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { CitationBadges } from "../chat/citation-badges.tsx";
import { Markdown } from "./markdown.tsx";
import styles from "./studio.module.css";

/**
 * Completed report viewer (FR-ST-10, D13; [018-curation-text-studio] T055). The validated Markdown subset
 * (headings, bullet/numbered lists, quotes, paragraphs) renders as React text nodes — model output never
 * reaches the DOM as HTML — and `[n]` markers become citation badges that open the Source Inspector.
 */

/** Converts report `[n]` markers to the chat renderer's `[[n]]` badge syntax. */
const toBadgeSyntax = (text: string) => text.replaceAll(/\[(\d+)\]/g, "[[$1]]");

export function hydrateReportCitations(
  payload: StudioReportPayload,
  sourceTitles: Readonly<Record<string, string>>,
): HydratedCitationDto[] {
  return payload.citations.map((c) => ({
    badge_number: c.badge_number,
    source_id: c.source_id,
    chunk_id: c.chunk_id,
    status: c.source_id in sourceTitles ? "available" : "deleted",
    source_title: sourceTitles[c.source_id] ?? null,
    source_media_type: null,
    snippet: c.snippet,
    locator: null,
  }));
}

export function ReportViewer({
  artifact,
  sourceTitles,
  busy,
  onSelectCitation,
  onCopy,
  onDelete,
  onConvert,
  onClose,
}: {
  artifact: StudioArtifactDto;
  sourceTitles: Readonly<Record<string, string>>;
  busy: boolean;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onCopy: (markdown: string) => void;
  onDelete: () => void;
  onConvert: () => void;
  onClose: () => void;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const payload = useMemo(() => {
    const parsed = StudioReportPayloadSchema.safeParse(artifact.payload_json);
    return parsed.success ? parsed.data : null;
  }, [artifact]);
  const citations = useMemo(
    () => (payload ? hydrateReportCitations(payload, sourceTitles) : []),
    [payload, sourceTitles],
  );
  const inline = (text: string): ReactNode => (
    <CitationBadges
      content={toBadgeSyntax(text)}
      citations={citations}
      onSelectCitation={onSelectCitation}
    />
  );
  return (
    <article className={styles.viewer} data-testid="report-viewer" aria-label={artifact.title}>
      <header className={styles.viewerActions}>
        <button type="button" onClick={onClose} data-testid="report-close">
          Back
        </button>
        <button
          type="button"
          data-testid="report-copy"
          disabled={!payload}
          onClick={() => payload && onCopy(payload.content_md)}
        >
          Copy
        </button>
        <button
          type="button"
          data-testid="report-convert-to-source"
          disabled={!payload || busy}
          onClick={onConvert}
        >
          Convert to source
        </button>
        <button type="button" data-testid="report-delete" onClick={() => setConfirming(true)}>
          Delete
        </button>
      </header>
      {payload ? (
        <div className={styles.markdown}>
          <Markdown content={payload.content_md} inline={inline} />
        </div>
      ) : (
        <p>This report is not available.</p>
      )}
      {confirming ? (
        <ConfirmDialog
          title="Delete report"
          message={`Delete “${artifact.title}”? This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onDelete();
          }}
        />
      ) : null}
    </article>
  );
}
