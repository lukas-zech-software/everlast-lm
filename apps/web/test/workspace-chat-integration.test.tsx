import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InspectorContentDto, SourceDto, VisibleChatMessageDto } from "@everlast-lm/contracts";
import { ChatSearch } from "../src/features/chat/chat-search.tsx";
import { ClearChatDialog } from "../src/features/chat/clear-chat-dialog.tsx";
import { WorkspacePage } from "../src/features/workspace/workspace-page.tsx";
import { QUOTA, fakeApi, notebook, renderSignedIn } from "./support.tsx";

/**
 * specs/017 T036 — integration tests for ChatSearch, ClearChatDialog, and full 3-pane WorkspacePage wiring
 * including desktop/mobile citation reveal without losing chat draft or scroll (FR-GC-06, FR-UI-01).
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1440 });
});

afterEach(() => {
  cleanup();
});

const NB_ID = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const SRC_ID = "11111111-1111-4111-8111-111111111111";
const CHUNK_ID = "22222222-2222-4222-8222-222222222222";

const READY_SOURCE: SourceDto = {
  id: SRC_ID,
  notebook_id: NB_ID,
  title: "Security_Policy.pdf",
  media_type: "application/pdf",
  status: "Ready",
  byte_size: 2048,
  word_count: 100,
  revision: 1,
  error: null,
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
};

const ASSISTANT_MESSAGE: VisibleChatMessageDto = {
  id: "33333333-3333-4333-8333-333333333333",
  turn_id: "44444444-4444-4444-8444-444444444444",
  role: "assistant",
  kind: "answer",
  content: "Port 8080 requires mTLS.[[1]]",
  unavailable_reason: null,
  citations: [
    {
      badge_number: 1,
      source_id: SRC_ID,
      chunk_id: CHUNK_ID,
      status: "available",
      source_title: "Security_Policy.pdf",
      source_media_type: "application/pdf",
      snippet: "Port 8080 requires mTLS.",
      locator: { page_number: 1, start_offset: 0, end_offset: 24 },
    },
  ],
  code_execution_trace: null,
  created_at: "2026-12-10T10:01:00.000Z",
};

const INSPECTOR_CONTENT: InspectorContentDto = {
  source: {
    id: SRC_ID,
    title: "Security_Policy.pdf",
    media_type: "application/pdf",
    revision: 1,
    page_count: 1,
    viewer_kind: "pages",
    link_kind: null,
    external_url: null,
    canonical_url: null,
    last_synced_at: null,
    media_duration_ms: null,
  },
  pages: [{ page_number: 1, text: "Port 8080 requires mTLS." }],
  chunks: [
    {
      chunk_id: CHUNK_ID,
      source_id: SRC_ID,
      revision: 1,
      locator: { page_number: 1, start_offset: 0, end_offset: 24 },
      token_count: 5,
      text: "Port 8080 requires mTLS.",
    },
  ],
  highlight: { chunk_id: CHUNK_ID, page_number: 1 },
  next_cursor: null,
  player: null,
};

describe("FR-GC-06: ChatSearch & ClearChatDialog", () => {
  it("lists matching hits, triggers jump on click, and displays 'No messages found' on empty result", async () => {
    const onSearch = vi.fn((q: string) =>
      Promise.resolve(
        q === "mtls"
          ? [
              {
                message_id: ASSISTANT_MESSAGE.id,
                role: "assistant",
                excerpt: "...requires mTLS...",
              },
            ]
          : [],
      ),
    );
    const onJump = vi.fn();
    render(<ChatSearch onSearch={onSearch} onJumpToMessage={onJump} />);

    const input = screen.getByTestId("chat-search");
    fireEvent.change(input, { target: { value: "mtls" } });
    const hit = await screen.findByTestId("search-hit");
    fireEvent.click(hit);
    expect(onJump).toHaveBeenCalledWith(ASSISTANT_MESSAGE.id);

    fireEvent.change(input, { target: { value: "kubernetes" } });
    expect((await screen.findByTestId("no-search-results")).textContent).toBe("No messages found");
  });

  it("opens ClearChatDialog confirmation and triggers callback only on confirmation", () => {
    const onClear = vi.fn(() => Promise.resolve());
    render(<ClearChatDialog hasMessages busy={false} onConfirmClear={onClear} />);

    fireEvent.click(screen.getByTestId("clear-chat"));
    const dialog = screen.getByTestId("confirm-dialog");
    fireEvent.click(dialog.querySelectorAll("button")[0]!);
    expect(onClear).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("clear-chat"));
    const confirmBtn = screen.getByTestId("confirm-dialog").querySelectorAll("button")[1]!;
    expect(confirmBtn.textContent).toBe("Clear chat");
    fireEvent.click(confirmBtn);
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("FR-UI-01 / FR-GC-03: WorkspacePage full three-pane integration", () => {
  it("keeps Studio empty placeholder, un-collapses Left Panel on citation click without losing chat draft", async () => {
    const { api } = fakeApi({
      getNotebook: () => ({ notebook: notebook(NB_ID, "Workspace"), quota: QUOTA }),
      listSources: () => ({ sources: [READY_SOURCE] }),
      getNotebookQuota: () => ({ ...QUOTA, sources_used: 1 }),
      getChatHistory: () => ({ messages: [ASSISTANT_MESSAGE] }),
      getSourceContent: () => INSPECTOR_CONTENT,
    });
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);

    await screen.findByTestId("source-row");
    expect(screen.getByTestId("studio-placeholder")).toBeTruthy();

    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "follow-up draft" } });
    fireEvent.click(screen.getByTestId("collapse-left"));
    expect(screen.queryByTestId("source-list")).toBeNull();

    fireEvent.click(screen.getByTestId("citation-badge"));
    await waitFor(() => expect(screen.getByTestId("source-inspector")).toBeTruthy());
    expect(screen.getByTestId<HTMLTextAreaElement>("chat-input").value).toBe("follow-up draft");
    expect(document.querySelector(".chunk-highlight")).toBeTruthy();
  });

  it("switches to Sources tab on citation click when viewport < 1024px and keeps chat draft", async () => {
    window.innerWidth = 800;
    const { api } = fakeApi({
      getNotebook: () => ({ notebook: notebook(NB_ID, "Mobile"), quota: QUOTA }),
      listSources: () => ({ sources: [READY_SOURCE] }),
      getNotebookQuota: () => ({ ...QUOTA, sources_used: 1 }),
      getChatHistory: () => ({ messages: [ASSISTANT_MESSAGE] }),
      getSourceContent: () => INSPECTOR_CONTENT,
    });
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);

    await waitFor(() => expect(screen.getByTestId("citation-badge")).toBeTruthy());
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "mobile draft" } });
    fireEvent.click(screen.getByTestId("citation-badge"));

    await waitFor(() => expect(screen.getByTestId("source-inspector")).toBeTruthy());
    fireEvent.click(screen.getByTestId("tab-chat"));
    expect(screen.getByTestId<HTMLTextAreaElement>("chat-input").value).toBe("mobile draft");
  });
});
