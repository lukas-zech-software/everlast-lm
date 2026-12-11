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
import styles from "./studio.module.css";

/**
 * Completed report viewer (FR-ST-10, D13; [018-curation-text-studio] T055). The validated Markdown subset
 * (headings, bullet/numbered lists, quotes, paragraphs) renders as React text nodes — model output never
 * reaches the DOM as HTML — and `[n]` markers become citation badges that open the Source Inspector.
 */

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "paragraph"; text: string };

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const BULLET_RE = /^\s*[-*]\s+(.*)$/;
const NUMBERED_RE = /^\s*\d+[.)]\s+(.*)$/;
const HEADING_TAGS = { 1: "h3", 2: "h4", 3: "h5" } as const;

function listItem(line: string): { ordered: boolean; text: string } | null {
  const bullet = BULLET_RE.exec(line);
  if (bullet) return { ordered: false, text: bullet[1] ?? "" };
  const numbered = NUMBERED_RE.exec(line);
  return numbered ? { ordered: true, text: numbered[1] ?? "" } : null;
}

/** Appends one non-empty line to the block list, merging list items, quotes and paragraphs. */
function addLine(blocks: Block[], line: string): void {
  const last = blocks.at(-1);
  const heading = HEADING_RE.exec(line);
  if (heading) {
    const level = (heading[1] ?? "#").length as 1 | 2 | 3;
    blocks.push({ kind: "heading", level, text: heading[2] ?? "" });
    return;
  }
  const item = listItem(line);
  if (item) {
    if (last?.kind === "list" && last.ordered === item.ordered) last.items.push(item.text);
    else blocks.push({ kind: "list", ordered: item.ordered, items: [item.text] });
    return;
  }
  if (line.startsWith(">")) {
    const text = line.replace(/^>\s?/, "");
    if (last?.kind === "quote") last.text += `\n${text}`;
    else blocks.push({ kind: "quote", text });
    return;
  }
  if (last?.kind === "paragraph") last.text += `\n${line}`;
  else blocks.push({ kind: "paragraph", text: line });
}

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (line.trim() !== "") addLine(blocks, line);
  }
  return blocks;
}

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
          {parseBlocks(payload.content_md).map((block, i) => {
            switch (block.kind) {
              case "heading": {
                const H = HEADING_TAGS[block.level];
                return <H key={i}>{block.text}</H>;
              }
              case "list": {
                const L = block.ordered ? "ol" : "ul";
                return (
                  <L key={i}>
                    {block.items.map((item, j) => (
                      <li key={j}>{inline(item)}</li>
                    ))}
                  </L>
                );
              }
              case "quote":
                return <blockquote key={i}>{inline(block.text)}</blockquote>;
              case "paragraph":
                return <p key={i}>{inline(block.text)}</p>;
            }
          })}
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
