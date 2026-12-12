import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as contracts from "@everlast-lm/contracts";
import * as webSources from "../src/features/sources/source-helpers.ts";
import { AddSourcesDialog } from "../src/features/sources/add-sources-dialog.tsx";
import { SourceInspector } from "../src/features/sources/source-inspector.tsx";
import { SourcesPanel } from "../src/features/sources/sources-panel.tsx";

/**
 * [019-multimodal-analytics] T011 / T021 — Ported from v4.0-legacy `apps/web/test/v3-sources.test.ts` plus
 * component tests for Subset B uploads, Website/Video/Drive import tabs, source menu (rename/remove/resync),
 * and transcript/audio/video Source Inspector (FR-SI-01/04/05, FR-WM-07, DEV-08).
 */

afterEach(() => {
  cleanup();
});

const NOTEBOOK_ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const QUOTA_OPEN: contracts.NotebookQuota = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 1,
  source_limit: 50,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};

function makeSource(overrides: Partial<contracts.SourceDto> = {}): contracts.SourceDto {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    notebook_id: NOTEBOOK_ID,
    title: "Roadmap",
    media_type: "text/html",
    link_kind: "web",
    external_url: "https://intranet.example.test/roadmap",
    canonical_url: "https://intranet.example.test/roadmap",
    status: "Ready",
    byte_size: 200,
    word_count: 35,
    revision: 1,
    error: null,
    created_at: "2026-12-10T10:00:00.000Z",
    updated_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("v3 source helpers mirror contracts", () => {
  it("V3-WEB-01: display time, link parsing, sync eligibility and rename limits match contracts", () => {
    for (const ms of [0, 999, 59_999, 255_000, 600_000, 7_265_000]) {
      expect(webSources.formatDisplayTime(ms)).toBe(contracts.formatDisplayTime(ms));
    }
    for (const link of [
      "https://docs.google.com/document/d/1Ab_c-9/edit",
      "https://docs.google.com/presentation/d/x/",
      "https://docs.google.com.evil/document/d/x",
      "nope",
    ]) {
      expect(webSources.parseGoogleDocumentLink(link)).toEqual(
        contracts.parseGoogleDocumentLink(link),
      );
    }
    for (const k of ["web", "drive", "video", null]) {
      expect(webSources.isSyncEligible(k)).toBe(contracts.isSyncEligible(k));
    }
    for (const t of ["", " ", "a", "x".repeat(200), "x".repeat(201), "😀".repeat(200)]) {
      expect(webSources.validRenameTitle(t)).toBe(
        contracts.SourceRenameInputSchema.safeParse({ title: t }).success,
      );
    }
  });

  it("V3-WEB-02: every uploadable media type and v3 link kind maps to a distinct format icon", () => {
    expect(webSources.sourceKind({ media_type: contracts.DOCX_MEDIA_TYPE })).toBe("docx");
    expect(webSources.sourceKind({ media_type: contracts.PPTX_MEDIA_TYPE })).toBe("pptx");
    for (const t of contracts.AUDIO_MEDIA_TYPES) {
      expect(webSources.sourceKind({ media_type: t })).toBe("audio");
    }
    expect(webSources.sourceKind({ media_type: "text/html", link_kind: "web" })).toBe("web");
    expect(webSources.sourceKind({ media_type: "application/pdf", link_kind: "web" })).toBe("web");
    expect(webSources.sourceKind({ media_type: "video_url", link_kind: "video" })).toBe("video");
    for (const type of contracts.UPLOADABLE_MEDIA_TYPES) {
      expect(webSources.UPLOAD_ACCEPT).toContain(type);
    }
  });
});

describe("AddSourcesDialog multimodal tabs", () => {
  it("supports Website URL import, Video URL import, and Google Drive connect", async () => {
    const onImportSource = vi.fn(() => Promise.resolve(true));
    const onAuthorizeDrive = vi.fn(() => Promise.resolve());
    render(
      <AddSourcesDialog
        open
        quota={QUOTA_OPEN}
        busy={false}
        onClose={vi.fn()}
        onUploadFiles={vi.fn(() => Promise.resolve())}
        onSubmitCopiedText={vi.fn(() => Promise.resolve(true))}
        onImportSource={onImportSource}
        driveConnections={[]}
        onAuthorizeDrive={onAuthorizeDrive}
      />,
    );

    expect(screen.getByTestId("upload-dropzone").textContent).toContain("Word");
    fireEvent.click(screen.getByTestId("add-website"));
    expect((screen.getByTestId("url-import") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("url-input"), {
      target: { value: "https://news.example.test/post" },
    });
    fireEvent.click(screen.getByTestId("url-import"));
    await waitFor(() => {
      expect(onImportSource).toHaveBeenCalledWith({
        kind: "web",
        url: "https://news.example.test/post",
      });
    });

    fireEvent.click(screen.getByTestId("add-video"));
    fireEvent.change(screen.getByTestId("url-input"), {
      target: { value: "https://media.example.test/v/1" },
    });
    fireEvent.click(screen.getByTestId("url-import"));
    await waitFor(() => {
      expect(onImportSource).toHaveBeenCalledWith({
        kind: "video",
        url: "https://media.example.test/v/1",
      });
    });

    fireEvent.click(screen.getByTestId("add-drive"));
    fireEvent.click(screen.getByTestId("drive-connect"));
    expect(onAuthorizeDrive).toHaveBeenCalledTimes(1);
  });
});

describe("SourcesPanel icons & management menu", () => {
  it("renders source-icon data-kind and supports rename validation and remove confirmation", async () => {
    const onRename = vi.fn(() => Promise.resolve());
    const onRemove = vi.fn(() => Promise.resolve());
    const onResync = vi.fn(() => Promise.resolve());
    const source = makeSource({
      id: "22222222-2222-4222-8222-222222222222",
      title: "Depot plan",
      link_kind: "web",
    });

    render(
      <SourcesPanel
        sources={[source]}
        quota={QUOTA_OPEN}
        activeSourceIds={[source.id]}
        onToggleSource={vi.fn()}
        onToggleAll={vi.fn()}
        onOpenAddSources={vi.fn()}
        onInspectSource={vi.fn()}
        onDismissError={vi.fn(() => Promise.resolve())}
        onRenameSource={onRename}
        onRemoveSource={onRemove}
        onResyncSource={onResync}
      />,
    );

    const icon = screen.getByTestId("source-icon");
    expect(icon.getAttribute("data-kind")).toBe("web");

    fireEvent.click(screen.getByTestId("source-menu"));
    fireEvent.click(screen.getByTestId("source-resync"));
    expect(onResync).toHaveBeenCalledWith(source.id);

    fireEvent.click(screen.getByTestId("source-menu"));
    fireEvent.click(screen.getByTestId("source-rename"));
    const input = screen.getByTestId("rename-input");
    fireEvent.change(input, { target: { value: "   " } });
    expect((screen.getByTestId("rename-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "x".repeat(201) } });
    expect(screen.getByTestId("rename-error")).toBeTruthy();
    fireEvent.change(input, { target: { value: "  Updated depot plan  " } });
    fireEvent.click(screen.getByTestId("rename-save"));
    await waitFor(() => {
      expect(onRename).toHaveBeenCalledWith(source.id, "  Updated depot plan  ");
    });

    fireEvent.click(screen.getByTestId("source-menu"));
    fireEvent.click(screen.getByTestId("source-remove"));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => {
      expect(onRemove).toHaveBeenCalledWith(source.id);
    });
  });
});

describe("SourceInspector transcript & media player", () => {
  it("renders transcript segments, highlights cited timestamp, and seeks audio player on click", () => {
    const chunkId = "01940000-0000-7000-8000-000000000001";
    const content: contracts.InspectorContentDto = {
      source: {
        id: "33333333-3333-4333-8333-333333333333",
        title: "Interview.mp3",
        media_type: "audio/mpeg",
        revision: 1,
        page_count: 1,
        viewer_kind: "transcript",
        link_kind: null,
        external_url: null,
        canonical_url: null,
        last_synced_at: null,
        media_duration_ms: 300_000,
      },
      pages: [],
      chunks: [
        {
          chunk_id: chunkId,
          source_id: "33333333-3333-4333-8333-333333333333",
          revision: 1,
          locator: { start_ms: 255_000, end_ms: 264_000 },
          token_count: 8,
          text: "Budget review moves to Thursday.",
        },
      ],
      transcript: [
        {
          page_number: 1,
          start_ms: 0,
          end_ms: 3000,
          display_time: "00:00",
          text: "Welcome to the meeting.",
        },
        {
          page_number: 2,
          start_ms: 255_000,
          end_ms: 264_000,
          display_time: "04:15",
          text: "Budget review moves to Thursday.",
        },
      ],
      player: { type: "audio", url: "/media/cap-123", duration_ms: 300_000 },
      highlight: {
        chunk_id: chunkId,
        page_number: 2,
        start_ms: 255_000,
        end_ms: 264_000,
        display_time: "04:15",
      },
      next_cursor: null,
    };

    render(
      <SourceInspector
        content={content}
        mediaBaseUrl="http://127.0.0.1:8080"
        onClose={vi.fn()}
      />,
    );

    const playerWrap = screen.getByTestId("media-player");
    expect(playerWrap.getAttribute("data-seek-ms")).toBe("255000");
    const audio = playerWrap.querySelector("audio")!;
    expect(audio.getAttribute("src")).toBe("http://127.0.0.1:8080/media/cap-123");
    const highlighted = document.querySelector(".chunk-highlight")!;
    expect(highlighted.getAttribute("data-start-ms")).toBe("255000");
    expect(highlighted.textContent).toContain("04:15");

    const firstTime = screen.getAllByTestId("transcript-time")[0]!;
    fireEvent.click(firstTime);
    expect(playerWrap.getAttribute("data-seek-ms")).toBe("0");
    expect(audio.currentTime).toBe(0);
  });
});
