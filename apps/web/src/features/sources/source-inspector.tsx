"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  InspectorContentDto,
  InspectorPageDto,
  PageSpanLocator,
  TranscriptSegmentView,
  UnifiedDocumentChunk,
} from "@everlast-lm/contracts";
import { isSyncEligible } from "./source-helpers.ts";
import styles from "./source-inspector.module.css";

/**
 * Virtualized & Multimodal Source Inspector (FR-SI-04, FR-SI-05, FR-GC-03, Gate v1.0 #3 / v3.0 #1):
 * renders a sliding window of text pages OR an authorized `<audio>`/`<video>` player with interactive
 * transcript timestamps and live re-sync status.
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

function resolveMediaSrc(rawUrl: unknown, mediaBaseUrl: string | undefined): string | null {
  if (typeof rawUrl !== "string" || rawUrl.length === 0) return null;
  if (rawUrl.startsWith("/") && mediaBaseUrl) {
    return `${mediaBaseUrl.replace(/\/+$/, "")}${rawUrl}`;
  }
  return rawUrl;
}

function chunkForTranscriptSegment(
  seg: TranscriptSegmentView,
  chunks: readonly UnifiedDocumentChunk[],
): UnifiedDocumentChunk | undefined {
  return chunks.find((c) => "start_ms" in c.locator && c.locator.start_ms === seg.start_ms);
}

function seekElement(element: HTMLMediaElement | null, ms: number): void {
  if (!element) return;
  try {
    element.currentTime = ms / 1000;
  } catch {
    // Ignore unready media elements in non-browser test environments.
  }
}

function MediaPlayer({
  mediaRef,
  type,
  src,
  seekMs,
  externalHref,
}: {
  mediaRef: RefObject<HTMLMediaElement | null>;
  type: "audio" | "video";
  src: string | null;
  seekMs: number;
  externalHref: string | null;
}): ReactNode {
  const attach = (element: HTMLMediaElement | null) => {
    mediaRef.current = element;
  };
  const restorePosition = () => {
    if (seekMs > 0) seekElement(mediaRef.current, seekMs);
  };
  const shared = {
    ref: attach,
    className: styles.mediaElement,
    controls: true,
    crossOrigin: "anonymous" as const,
    onLoadedMetadata: restorePosition,
  };
  return (
    <div className={styles.mediaBox} data-testid="media-player" data-seek-ms={String(seekMs)}>
      {src &&
        (type === "video" ? <video {...shared} src={src} /> : <audio {...shared} src={src} />)}
      {externalHref && (
        <a
          href={externalHref}
          target="_blank"
          rel="noreferrer"
          className={styles.originalLink}
          data-testid="original-video-link"
        >
          Open original video
        </a>
      )}
    </div>
  );
}

function TranscriptList({
  content,
  highlightId,
  onSeek,
}: {
  content: InspectorContentDto;
  highlightId: string | null;
  onSeek: (ms: number) => void;
}): ReactNode {
  return (
    <div className={styles.transcriptList}>
      {(content.transcript ?? []).map((seg) => {
        const chunk = chunkForTranscriptSegment(seg, content.chunks);
        const highlighted =
          highlightId !== null &&
          (chunk?.chunk_id === highlightId || content.highlight?.start_ms === seg.start_ms);
        return (
          <div
            key={`${seg.page_number}:${seg.start_ms}`}
            data-start-ms={seg.start_ms}
            data-chunk-id={chunk?.chunk_id ?? ""}
            className={
              highlighted ? `${styles.transcriptSegment} chunk-highlight` : styles.transcriptSegment
            }
          >
            <button
              type="button"
              className={styles.timestampBtn}
              data-testid="transcript-time"
              onClick={() => {
                onSeek(seg.start_ms);
              }}
            >
              {seg.display_time}
            </button>
            <span className={styles.pageText}>{seg.text}</span>
          </div>
        );
      })}
    </div>
  );
}

function PageList({
  content,
  highlightId,
  visiblePages,
  chunksByPage,
  hasEarlier,
  hasLater,
  loadingMore,
  onLoadMore,
  onCenterPage,
}: {
  content: InspectorContentDto;
  highlightId: string | null;
  visiblePages: readonly InspectorPageDto[];
  chunksByPage: ReadonlyMap<number, UnifiedDocumentChunk[]>;
  hasEarlier: boolean;
  hasLater: boolean;
  loadingMore: boolean;
  onLoadMore: ((cursor: string) => void) | undefined;
  onCenterPage: (page: number) => void;
}): ReactNode {
  return (
    <>
      {hasEarlier && (
        <button
          type="button"
          className={styles.windowBtn}
          onClick={() => {
            const firstVisible = visiblePages[0]?.page_number ?? 1;
            onCenterPage(Math.max(1, firstVisible - WINDOW_RADIUS));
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
            onCenterPage(lastVisible + WINDOW_RADIUS);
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
    </>
  );
}

/** The sliding window of rendered pages around the cited one (FR-SI-04). */
function pageWindow(pages: readonly InspectorPageDto[], centerPage: number) {
  if (pages.length <= WINDOW_RADIUS * 2 + 1) {
    return { visiblePages: pages, hasEarlier: false, hasLater: false };
  }
  let centerIdx = pages.findIndex((p) => p.page_number >= centerPage);
  if (centerIdx < 0) centerIdx = pages.length - 1;
  const start = Math.max(0, centerIdx - WINDOW_RADIUS);
  const end = Math.min(pages.length, centerIdx + WINDOW_RADIUS + 1);
  return {
    visiblePages: pages.slice(start, end),
    hasEarlier: start > 0,
    hasLater: end < pages.length,
  };
}

function groupChunksByPage(
  chunks: readonly UnifiedDocumentChunk[],
  visiblePages: readonly InspectorPageDto[],
): Map<number, UnifiedDocumentChunk[]> {
  const map = new Map<number, UnifiedDocumentChunk[]>();
  const visibleSet = new Set(visiblePages.map((p) => p.page_number));
  for (const chunk of chunks) {
    if (!isPageSpan(chunk.locator)) continue;
    if (!visibleSet.has(chunk.locator.page_number)) continue;
    const list = map.get(chunk.locator.page_number);
    if (list) list.push(chunk);
    else map.set(chunk.locator.page_number, [chunk]);
  }
  return map;
}

/** Timestamped link to the original video (FR-SI-05). */
function externalVideoLink(source: InspectorContentDto["source"], seekMs: number): string | null {
  return source.link_kind === "video" && source.external_url
    ? `${source.external_url}#t=${Math.floor(seekMs / 1000)}`
    : null;
}

function InspectorHeader({
  source,
  syncing,
  onResync,
  onClose,
}: {
  source: InspectorContentDto["source"];
  syncing: boolean;
  onResync: (() => void) | undefined;
  onClose: () => void;
}): ReactNode {
  return (
    <header className={styles.header}>
      <h3 className={styles.title} data-testid="inspector-title">
        {source.title}
      </h3>
      <div className={styles.headerActions}>
        {syncing && (
          <span className={styles.syncBadge} data-testid="inspector-syncing">
            Syncing…
          </span>
        )}
        {isSyncEligible(source.link_kind) && onResync && (
          <button
            type="button"
            className={styles.resyncBtn}
            data-testid="inspector-resync"
            disabled={syncing}
            onClick={onResync}
          >
            Re-sync
          </button>
        )}
        <button
          type="button"
          className={styles.closeBtn}
          data-testid="inspector-close"
          aria-label="Close Source Inspector"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
    </header>
  );
}

export interface SourceInspectorProps {
  content: InspectorContentDto;
  /** Rendered above the full text: the Source Guide card (FR-SI-02). */
  guide?: ReactNode;
  mediaBaseUrl?: string | undefined;
  syncing?: boolean;
  onResync?: () => void;
  loadingMore?: boolean;
  onLoadMore?: (cursor: string) => void;
  onClose: () => void;
}

export function SourceInspector({
  content,
  guide,
  mediaBaseUrl,
  syncing = false,
  onResync,
  loadingMore = false,
  onLoadMore,
  onClose,
}: SourceInspectorProps): ReactNode {
  const scrollRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLMediaElement>(null);
  const highlightId = content.highlight?.chunk_id ?? null;
  const targetPage = content.highlight?.page_number ?? content.pages[0]?.page_number ?? 1;
  const initialSeekMs = content.highlight?.start_ms ?? 0;
  const playerType = content.player?.type === "video" ? "video" : "audio";

  const [windowCenterPage, setWindowCenterPage] = useState(targetPage);
  const [seekMs, setSeekMs] = useState(initialSeekMs);

  useEffect(() => {
    setWindowCenterPage(targetPage);
  }, [content.source.id, targetPage]);

  useEffect(() => {
    setSeekMs(initialSeekMs);
    seekElement(mediaRef.current, initialSeekMs);
  }, [content.source.id, content.source.revision, initialSeekMs, playerType]);

  const seekTo = (ms: number) => {
    setSeekMs(ms);
    seekElement(mediaRef.current, ms);
  };

  const { visiblePages, hasEarlier, hasLater } = useMemo(
    () => pageWindow(content.pages, windowCenterPage),
    [content.pages, windowCenterPage],
  );
  const chunksByPage = useMemo(
    () => groupChunksByPage(content.chunks, visiblePages),
    [content.chunks, visiblePages],
  );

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
  }, [content.source.id, content.source.revision, targetPage, highlightId, windowCenterPage]);

  const playerSrc = resolveMediaSrc(content.player?.url, mediaBaseUrl);
  const showTranscript =
    content.source.viewer_kind === "transcript" && (content.transcript?.length ?? 0) > 0;
  const externalVideoHref = externalVideoLink(content.source, seekMs);

  return (
    <div
      className={styles.inspector}
      data-testid="source-inspector"
      data-source-id={content.source.id}
      data-highlight={highlightId ?? ""}
    >
      <InspectorHeader
        source={content.source}
        syncing={syncing}
        onResync={onResync}
        onClose={onClose}
      />

      {guide}

      {content.source.viewer_kind === "transcript" && (
        <MediaPlayer
          mediaRef={mediaRef}
          type={playerType}
          src={playerSrc}
          seekMs={seekMs}
          externalHref={externalVideoHref}
        />
      )}

      <div ref={scrollRef} className={styles.scrollBody} data-testid="inspector-scroll">
        {showTranscript ? (
          <TranscriptList content={content} highlightId={highlightId} onSeek={seekTo} />
        ) : (
          <PageList
            content={content}
            highlightId={highlightId}
            visiblePages={visiblePages}
            chunksByPage={chunksByPage}
            hasEarlier={hasEarlier}
            hasLater={hasLater}
            loadingMore={loadingMore}
            onLoadMore={onLoadMore}
            onCenterPage={setWindowCenterPage}
          />
        )}
      </div>
    </div>
  );
}
