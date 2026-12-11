"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  InspectorContentDto,
  InspectorPageDto,
  PageSpanLocator,
  UnifiedDocumentChunk,
} from "@everlast-lm/contracts";
import styles from "./source-inspector.module.css";

/**
 * Virtualized Source Inspector (FR-SI-04, FR-GC-03, Gate v1.0 #3): renders a sliding window of pages
 * around the active/highlighted page so 400,000-word sources jump deterministically to `[data-chunk-id]`
 * in `<= 300 ms` without freezing the browser tab.
 */

const WINDOW_RADIUS = 15;

function isPageSpan(locator: UnifiedDocumentChunk["locator"]): locator is PageSpanLocator {
  return "page_number" in locator && "start_offset" in locator && "end_offset" in locator;
}

function toCodePoints(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0;
    const ch = String.fromCodePoint(cp);
    out.push(ch);
    i += ch.length;
  }
  return out;
}

function renderPageSegments(
  page: InspectorPageDto,
  pageChunks: UnifiedDocumentChunk[],
  highlightId: string | null,
): ReactNode {
  if (pageChunks.length === 0) return page.text;
  const codePoints = toCodePoints(page.text);
  const ordered = [...pageChunks]
    .filter((c) => isPageSpan(c.locator))
    .sort((a, b) => {
      const la = a.locator as PageSpanLocator;
      const lb = b.locator as PageSpanLocator;
      return la.start_offset - lb.start_offset;
    });

  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const chunk of ordered) {
    const loc = chunk.locator as PageSpanLocator;
    const start = Math.max(cursor, loc.start_offset);
    const end = Math.max(start, Math.min(codePoints.length, loc.end_offset));
    if (start > cursor) {
      nodes.push(codePoints.slice(cursor, start).join(""));
    }
    const highlighted = highlightId === chunk.chunk_id;
    nodes.push(
      <span
        key={chunk.chunk_id}
        data-chunk-id={chunk.chunk_id}
        className={highlighted ? `${styles.chunk} chunk-highlight` : styles.chunk}
      >
        {codePoints.slice(start, end).join("")}
      </span>,
    );
    cursor = end;
  }
  if (cursor < codePoints.length) {
    nodes.push(codePoints.slice(cursor).join(""));
  }
  return nodes;
}

export interface SourceInspectorProps {
  content: InspectorContentDto;
  /** Rendered above the full text: the Source Guide card (FR-SI-02). */
  guide?: ReactNode;
  loadingMore?: boolean;
  onLoadMore?: (cursor: string) => void;
  onClose: () => void;
}

export function SourceInspector({
  content,
  guide,
  loadingMore = false,
  onLoadMore,
  onClose,
}: SourceInspectorProps): ReactNode {
  const scrollRef = useRef<HTMLDivElement>(null);
  const highlightId = content.highlight?.chunk_id ?? null;
  const targetPage = content.highlight?.page_number ?? content.pages[0]?.page_number ?? 1;

  const [windowCenterPage, setWindowCenterPage] = useState(targetPage);

  useEffect(() => {
    setWindowCenterPage(targetPage);
  }, [content.source.id, targetPage]);

  const { visiblePages, hasEarlier, hasLater } = useMemo(() => {
    const pages = content.pages;
    if (pages.length <= WINDOW_RADIUS * 2 + 1) {
      return { visiblePages: pages, hasEarlier: false, hasLater: false };
    }
    let centerIdx = pages.findIndex((p) => p.page_number >= windowCenterPage);
    if (centerIdx < 0) centerIdx = pages.length - 1;
    const start = Math.max(0, centerIdx - WINDOW_RADIUS);
    const end = Math.min(pages.length, centerIdx + WINDOW_RADIUS + 1);
    return {
      visiblePages: pages.slice(start, end),
      hasEarlier: start > 0,
      hasLater: end < pages.length,
    };
  }, [content.pages, windowCenterPage]);

  const chunksByPage = useMemo(() => {
    const map = new Map<number, UnifiedDocumentChunk[]>();
    const visibleSet = new Set(visiblePages.map((p) => p.page_number));
    for (const chunk of content.chunks) {
      if (!isPageSpan(chunk.locator)) continue;
      if (!visibleSet.has(chunk.locator.page_number)) continue;
      const list = map.get(chunk.locator.page_number);
      if (list) list.push(chunk);
      else map.set(chunk.locator.page_number, [chunk]);
    }
    return map;
  }, [content.chunks, visiblePages]);

  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (highlightId) {
      const target = container.querySelector<HTMLElement>(
        `[data-chunk-id="${CSS.escape(highlightId)}"]`,
      );
      if (target && typeof Reflect.get(target, "scrollIntoView") === "function") {
        target.scrollIntoView({ block: "center", behavior: "instant" });
      }
      return;
    }
    container.scrollTop = 0;
  }, [content, highlightId, visiblePages]);

  return (
    <div
      className={styles.inspector}
      data-testid="source-inspector"
      data-source-id={content.source.id}
      data-highlight={highlightId ?? ""}
    >
      <header className={styles.header}>
        <h3 className={styles.title} data-testid="inspector-title">
          {content.source.title}
        </h3>
        <button
          type="button"
          className={styles.closeBtn}
          data-testid="inspector-close"
          aria-label="Close Source Inspector"
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      {guide}

      <div ref={scrollRef} className={styles.scrollBody} data-testid="inspector-scroll">
        {hasEarlier && (
          <button
            type="button"
            className={styles.windowBtn}
            onClick={() => {
              const firstVisible = visiblePages[0]?.page_number ?? 1;
              setWindowCenterPage(Math.max(1, firstVisible - WINDOW_RADIUS));
            }}
          >
            Load earlier pages
          </button>
        )}

        {visiblePages.map((page) => (
          <section key={page.page_number} className={styles.page} data-page={page.page_number}>
            <div className={styles.pageLabel}>Page {page.physical_page ?? page.page_number}</div>
            <div className={styles.pageText}>
              {renderPageSegments(page, chunksByPage.get(page.page_number) ?? [], highlightId)}
            </div>
          </section>
        ))}

        {hasLater && (
          <button
            type="button"
            className={styles.windowBtn}
            onClick={() => {
              const lastVisible = visiblePages.at(-1)?.page_number ?? 1;
              setWindowCenterPage(lastVisible + WINDOW_RADIUS);
            }}
          >
            Load later pages
          </button>
        )}

        {!hasLater && content.next_cursor && onLoadMore && (
          <button
            type="button"
            className={styles.windowBtn}
            disabled={loadingMore}
            onClick={() => {
              if (content.next_cursor) onLoadMore(content.next_cursor);
            }}
          >
            {loadingMore ? "Loading…" : "Load more pages"}
          </button>
        )}
      </div>
    </div>
  );
}
