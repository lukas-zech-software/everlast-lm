import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InspectorContentDto, NotebookQuota, SourceDto } from "@everlast-lm/contracts";
import { SourceInspector } from "../src/features/sources/source-inspector.tsx";
import { SourcesPanel } from "../src/features/sources/sources-panel.tsx";

/**
 * specs/017 T024 — SourcesPanel checkbox scoping & SourceInspector virtualized rendering (FR-SI-03, FR-SI-04).
 */

afterEach(() => {
  cleanup();
});

const NOTEBOOK_ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const SOURCE_ID = "11111111-1111-4111-8111-111111111111";
const QUOTA: NotebookQuota = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 3,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};

function makeSource(id: string, title: string, status: SourceDto["status"] = "Ready"): SourceDto {
  return {
    id,
    notebook_id: NOTEBOOK_ID,
    title,
    media_type: "text/plain",
    status,
    byte_size: 100,
    word_count: 20,
    revision: status === "Ready" ? 1 : null,
    error: null,
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: "2026-12-10T10:00:00.000Z",
  };
}

function makeChunkId(n: number): string {
  return `01940000-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

describe("FR-SI-03: SourcesPanel selection & master checkbox", () => {
  it("renders indeterminate state on partial selection and disables non-Ready checkboxes", () => {
    const s1 = makeSource("00000000-0000-4000-8000-000000000001", "One.txt", "Ready");
    const s2 = makeSource("00000000-0000-4000-8000-000000000002", "Two.txt", "Ready");
    const s3 = makeSource("00000000-0000-4000-8000-000000000003", "Three.txt", "Processing");
    const onToggle = vi.fn();
    const onToggleAll = vi.fn();

    render(
      <SourcesPanel
        sources={[s1, s2, s3]}
        quota={QUOTA}
        activeSourceIds={[s1.id]}
        onToggleSource={onToggle}
        onToggleAll={onToggleAll}
        onOpenAddSources={vi.fn()}
        onInspectSource={vi.fn()}
        onDismissError={vi.fn(() => Promise.resolve())}
      />,
    );

    const master = screen.getByTestId<HTMLInputElement>("select-all");
    expect(master.indeterminate).toBe(true);
    const boxes = screen.getAllByTestId<HTMLInputElement>("source-checkbox");
    expect(boxes[0]!.checked).toBe(true);
    expect(boxes[1]!.checked).toBe(false);
    expect(boxes[2]!.disabled).toBe(true);

    fireEvent.click(master);
    expect(onToggleAll).toHaveBeenCalledTimes(1);
    fireEvent.click(boxes[1]!);
    expect(onToggle).toHaveBeenCalledWith(s2.id);
  });
});

describe("FR-SI-04: SourceInspector document rendering and virtualization", () => {
  it("renders document text, applies .chunk-highlight on target chunk, and closes via inspector-close", () => {
    const c1 = makeChunkId(1);
    const c2 = makeChunkId(2);
    const content: InspectorContentDto = {
      source: {
        id: SOURCE_ID,
        title: "Architecture_Spec.md",
        media_type: "text/markdown",
        revision: 1,
        page_count: 1,
        viewer_kind: "pages",
        link_kind: null,
        external_url: null,
        canonical_url: null,
        last_synced_at: null,
        media_duration_ms: null,
      },
      pages: [{ page_number: 1, text: "First passage.\n\nSecond passage." }],
      chunks: [
        {
          chunk_id: c1,
          source_id: SOURCE_ID,
          revision: 1,
          locator: { page_number: 1, start_offset: 0, end_offset: 14 },
          token_count: 2,
          text: "First passage.",
        },
        {
          chunk_id: c2,
          source_id: SOURCE_ID,
          revision: 1,
          locator: { page_number: 1, start_offset: 16, end_offset: 31 },
          token_count: 2,
          text: "Second passage.",
        },
      ],
      highlight: { chunk_id: c2, page_number: 1, start_offset: 16, end_offset: 31 },
      next_cursor: null,
      player: null,
    };
    const onClose = vi.fn();

    render(<SourceInspector content={content} onClose={onClose} />);
    expect(screen.getByTestId("inspector-title").textContent).toBe("Architecture_Spec.md");
    const highlighted = document.querySelector(`[data-chunk-id="${c2}"]`);
    expect(highlighted?.classList.contains("chunk-highlight")).toBe(true);
    expect(highlighted?.textContent).toBe("Second passage.");

    fireEvent.click(screen.getByTestId("inspector-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("windows 1,600+ pages/chunks around a late target chunk without rendering every page in DOM", () => {
    const pages = Array.from({ length: 1600 }, (_, i) => ({
      page_number: i + 1,
      text: `Page ${i + 1} content.`,
    }));
    const chunks = pages.map((p) => ({
      chunk_id: makeChunkId(p.page_number),
      source_id: SOURCE_ID,
      revision: 1,
      locator: { page_number: p.page_number, start_offset: 0, end_offset: p.text.length },
      token_count: 3,
      text: p.text,
    }));
    const target = makeChunkId(1500);
    const content: InspectorContentDto = {
      source: {
        id: SOURCE_ID,
        title: "Massive.txt",
        media_type: "text/plain",
        revision: 1,
        page_count: 1600,
        viewer_kind: "pages",
        link_kind: null,
        external_url: null,
        canonical_url: null,
        last_synced_at: null,
        media_duration_ms: null,
      },
      pages,
      chunks,
      highlight: { chunk_id: target, page_number: 1500, start_offset: 0, end_offset: 19 },
      next_cursor: null,
      player: null,
    };

    render(<SourceInspector content={content} onClose={vi.fn()} />);
    const renderedChunks = document.querySelectorAll("[data-chunk-id]");
    expect(renderedChunks.length).toBeLessThan(80);
    const highlighted = document.querySelector(`[data-chunk-id="${target}"]`);
    expect(highlighted).not.toBeNull();
    expect(highlighted?.classList.contains("chunk-highlight")).toBe(true);
  });

  it("PR #230 review: moving the page window does not jump back to the cited chunk", () => {
    const pages = Array.from({ length: 100 }, (_, i) => ({
      page_number: i + 1,
      text: `Page ${i + 1} content.`,
    }));
    const target = makeChunkId(50);
    const content: InspectorContentDto = {
      source: {
        id: SOURCE_ID,
        title: "Long.txt",
        media_type: "text/plain",
        revision: 1,
        page_count: 100,
        viewer_kind: "pages",
        link_kind: null,
        external_url: null,
        canonical_url: null,
        last_synced_at: null,
        media_duration_ms: null,
      },
      pages,
      chunks: pages.map((p) => ({
        chunk_id: makeChunkId(p.page_number),
        source_id: SOURCE_ID,
        revision: 1,
        locator: { page_number: p.page_number, start_offset: 0, end_offset: p.text.length },
        token_count: 3,
        text: p.text,
      })),
      highlight: { chunk_id: target, page_number: 50, start_offset: 0, end_offset: 16 },
      next_cursor: null,
      player: null,
    };
    const scrolled: string[] = [];
    const original = Reflect.get(Element.prototype, "scrollIntoView") as unknown;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("data-chunk-id") ?? "");
    };
    try {
      render(<SourceInspector content={content} onClose={vi.fn()} />);
      expect(scrolled).toEqual([target]);
      fireEvent.click(screen.getByText("Load later pages"));
      expect(document.querySelector('[data-page="80"]')).not.toBeNull();
      expect(scrolled).toEqual([target]);
    } finally {
      Reflect.set(Element.prototype, "scrollIntoView", original);
    }
  });
});
