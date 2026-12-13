"use client";

import { useCallback, useId, useMemo, useRef, useState, type ReactElement } from "react";
import { NOTE_SOURCE_MEDIA_TYPE, type HydratedCitationDto } from "@everlast-lm/contracts";
import { ComputedText } from "./code-execution.tsx";
import styles from "./chat-panel.module.css";

/**
 * Inline citation renderer with sequential `[n]` pills, `> 3` "+N" collapse, and viewport-aware
 * hover/focus popover <= 300ms (FR-GC-02, FR-GC-03, FR-UI-01). No inline styles (strict CSP).
 */

type Segment =
  { kind: "text"; text: string } | { kind: "badges"; numbers: number[]; runIndex: number };

const BADGE_RE = /\[\[(\d+)\]\]/g;
const MAX_COLLAPSED_BADGES = 3;

function parseSegments(content: string): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;
  let runIndex = 0;
  let pendingNumbers: number[] = [];

  const flushRun = () => {
    if (pendingNumbers.length > 0) {
      segments.push({ kind: "badges", numbers: pendingNumbers, runIndex: runIndex++ });
      pendingNumbers = [];
    }
  };

  for (const match of content.matchAll(BADGE_RE)) {
    const idx = match.index;
    const rawNum = Number(match[1]);
    if (idx > cursor) {
      const gap = content.slice(cursor, idx);
      if (gap.trim().length > 0 || pendingNumbers.length === 0) {
        flushRun();
        segments.push({ kind: "text", text: gap });
      }
    }
    pendingNumbers.push(rawNum);
    cursor = idx + match[0].length;
  }
  flushRun();

  if (cursor < content.length) {
    segments.push({ kind: "text", text: content.slice(cursor) });
  }
  return segments;
}

interface SingleBadgeProps {
  badgeNumber: number;
  citation: HydratedCitationDto | undefined;
  onSelect: (citation: HydratedCitationDto) => void;
}

/** FR-NM-04 FR-017: citations to note-sources carry a `Note` label. */
function NoteLabel({ citation }: { citation: HydratedCitationDto | undefined }) {
  if (citation?.source_media_type !== NOTE_SOURCE_MEDIA_TYPE) return null;
  return (
    <span className={styles.noteLabel} data-testid="citation-note-label">
      Note
    </span>
  );
}

function badgeLabel(badgeNumber: number, citation: HydratedCitationDto | undefined): string {
  if (!citation) return `Citation ${badgeNumber}: Source deleted`;
  const note = citation.source_media_type === NOTE_SOURCE_MEDIA_TYPE ? "Note · " : "";
  return `Citation ${badgeNumber}: ${note}${citation.source_title ?? "Source"}`;
}

function SingleBadge({ badgeNumber, citation, onSelect }: SingleBadgeProps) {
  const [open, setOpen] = useState(false);
  const [flipAbove, setFlipAbove] = useState(false);
  const [flipRight, setFlipRight] = useState(false);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const popoverId = useId();
  const isDeleted = !citation || citation.status === "deleted";

  const show = useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (rect && typeof window !== "undefined") {
      setFlipAbove(window.innerHeight - rect.bottom < 160 && rect.top > 160);
      setFlipRight(rect.left > window.innerWidth - 320);
    }
    setOpen(true);
  }, []);

  const hide = useCallback(() => {
    setOpen(false);
  }, []);

  const popoverPosClass = `${flipAbove ? styles.popoverAbove : styles.popoverBelow} ${
    flipRight ? styles.popoverRight : styles.popoverLeft
  }`;

  return (
    <span ref={anchorRef} className={styles.badgeWrap} onMouseEnter={show} onMouseLeave={hide}>
      <button
        type="button"
        className={`${styles.badge} ${isDeleted ? styles.badgeDeleted : ""}`}
        data-testid="citation-badge"
        data-badge-number={String(badgeNumber)}
        data-chunk-id={citation?.chunk_id ?? ""}
        aria-describedby={open ? popoverId : undefined}
        aria-label={badgeLabel(badgeNumber, isDeleted ? undefined : citation)}
        disabled={isDeleted}
        onFocus={show}
        onBlur={hide}
        onClick={() => {
          if (!isDeleted) {
            onSelect(citation);
          }
        }}
      >
        {badgeNumber}
        <NoteLabel citation={citation} />
      </button>
      {open ? (
        <span
          id={popoverId}
          role="tooltip"
          data-testid="citation-popover"
          className={`${styles.popover} ${popoverPosClass}`}
        >
          {isDeleted ? (
            <strong className={styles.popoverDeleted}>Source deleted</strong>
          ) : (
            <>
              <span className={styles.popoverHeader}>
                <strong>{citation.source_title ?? "Source"}</strong>
                {citation.status === "updated" ? (
                  <span className={styles.popoverTag}>Source updated</span>
                ) : null}
              </span>
              {citation.snippet ? (
                <span className={styles.popoverSnippet}>{citation.snippet}</span>
              ) : null}
            </>
          )}
        </span>
      ) : null}
    </span>
  );
}

export interface CitationBadgesProps {
  content: string;
  citations: readonly HydratedCitationDto[];
  onSelectCitation: (citation: HydratedCitationDto) => void;
  /** Only answers with a succeeded execution trace show "Computed" labels (FR-GC-08). */
  computed?: boolean | undefined;
}

export function CitationBadges({
  content,
  citations,
  onSelectCitation,
  computed,
}: CitationBadgesProps): ReactElement {
  const [expandedRuns, setExpandedRuns] = useState<ReadonlySet<number>>(() => new Set());
  const byNumber = useMemo(() => new Map(citations.map((c) => [c.badge_number, c])), [citations]);
  const segments = useMemo(() => parseSegments(content), [content]);

  const toggleExpand = (runIdx: number) => {
    setExpandedRuns((prev) => new Set([...prev, runIdx]));
  };

  if (segments.length === 0 && citations.length > 0) {
    return (
      <span>
        {citations.map((c) => (
          <SingleBadge
            key={`${c.badge_number}-${c.chunk_id}`}
            badgeNumber={c.badge_number}
            citation={c}
            onSelect={onSelectCitation}
          />
        ))}
      </span>
    );
  }

  return (
    <span>
      {segments.map((seg, idx) => {
        if (seg.kind === "text") {
          return <span key={idx}>{computed ? <ComputedText text={seg.text} /> : seg.text}</span>;
        }
        const isExpanded = expandedRuns.has(seg.runIndex);
        const visible = isExpanded ? seg.numbers : seg.numbers.slice(0, MAX_COLLAPSED_BADGES);
        const hiddenCount = seg.numbers.length - visible.length;
        return (
          <span key={idx} className={styles.badgeRun}>
            {visible.map((num, nIdx) => (
              <SingleBadge
                key={`${seg.runIndex}-${num}-${nIdx}`}
                badgeNumber={num}
                citation={byNumber.get(num)}
                onSelect={onSelectCitation}
              />
            ))}
            {hiddenCount > 0 ? (
              <button
                type="button"
                className={styles.expandBtn}
                data-testid="citation-expand"
                onClick={() => toggleExpand(seg.runIndex)}
              >
                +{hiddenCount}
              </button>
            ) : null}
          </span>
        );
      })}
    </span>
  );
}
