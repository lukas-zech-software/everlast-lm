import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InspectorContentDto, SourceDto, VisibleChatMessageDto } from "@everlast-lm/contracts";
import { ChatSearch } from "../src/features/chat/chat-search.tsx";
import { ClearChatDialog } from "../src/features/chat/clear-chat-dialog.tsx";
import { WorkspacePage } from "../src/features/workspace/workspace-page.tsx";
import { ApiError } from "../src/lib/api/errors.ts";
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

describe("PR #230 review: workspace robustness (FR-GC-06, FR-UI-01, FR-SI-04)", () => {
  interface StreamOptions {
    signal: AbortSignal;
  }

  function workspaceApi(
    overrides: Parameters<typeof fakeApi>[0] = {},
    stream?: (
      body: unknown,
      options: StreamOptions,
    ) => Promise<{ messages: VisibleChatMessageDto[] }>,
  ) {
    const fake = fakeApi({
      getNotebook: () => ({ notebook: notebook(NB_ID, "Workspace"), quota: QUOTA }),
      listSources: () => ({ sources: [READY_SOURCE] }),
      getNotebookQuota: () => ({ ...QUOTA, sources_used: 1 }),
      getChatHistory: () => ({ messages: [ASSISTANT_MESSAGE] }),
      getSourceContent: () => INSPECTOR_CONTENT,
      clearChatHistory: () => ({ cleared: true, generation_epoch: 1 }),
      ...overrides,
    });
    const streamChatTurn = vi.fn(
      (_nb: string, body: unknown, options: StreamOptions) =>
        stream?.(body, options) ?? new Promise<never>(() => undefined),
    );
    Object.assign(fake.api, { streamChatTurn });
    return { ...fake, streamChatTurn };
  }

  async function sendMessage(text: string): Promise<void> {
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: text } });
    await waitFor(() => {
      expect(screen.getByTestId<HTMLButtonElement>("send").disabled).toBe(false);
    });
    fireEvent.click(screen.getByTestId("send"));
  }

  it("Clear chat stays available while a turn streams and confirming aborts the stream (spec US scenario 2)", async () => {
    const { api, call, streamChatTurn } = workspaceApi({
      getChatHistory: () => ({ messages: [] }),
    });
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);
    await screen.findByTestId("source-row");
    await sendMessage("Summarize");
    await waitFor(() => {
      expect(streamChatTurn).toHaveBeenCalledTimes(1);
    });
    const signal = streamChatTurn.mock.calls[0]![2].signal;
    const clear = screen.getByTestId<HTMLButtonElement>("clear-chat");
    expect(clear.disabled).toBe(false);
    fireEvent.click(clear);
    fireEvent.click(
      within(screen.getByTestId("confirm-dialog")).getByRole("button", { name: "Clear chat" }),
    );
    await waitFor(() => {
      expect(call).toHaveBeenCalledWith("clearChatHistory", expect.anything());
    });
    expect(signal.aborted).toBe(true);
  });

  it("keeps the chat panel mounted in tabs mode so search query and scroll survive a citation jump", async () => {
    window.innerWidth = 800;
    const { api } = workspaceApi();
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);
    await waitFor(() => expect(screen.getByTestId("citation-badge")).toBeTruthy());
    const scroller = screen.getByTestId("chat-messages");
    scroller.scrollTop = 120;
    fireEvent.change(screen.getByTestId("chat-search"), { target: { value: "mTLS" } });
    fireEvent.click(screen.getByTestId("citation-badge"));
    await waitFor(() => expect(screen.getByTestId("source-inspector")).toBeTruthy());
    fireEvent.click(screen.getByTestId("tab-chat"));
    expect(screen.getByTestId("chat-messages")).toBe(scroller);
    expect(scroller.scrollTop).toBe(120);
    expect(screen.getByTestId<HTMLInputElement>("chat-search").value).toBe("mTLS");
  });

  it("loads further inspector pages through next_cursor", async () => {
    const more: InspectorContentDto = {
      ...INSPECTOR_CONTENT,
      pages: [{ page_number: 2, text: "Second page text." }],
      chunks: [],
      highlight: null,
      next_cursor: null,
    };
    const { api, call } = workspaceApi({
      getSourceContent: (options: { query?: { cursor?: string } }) =>
        options.query?.cursor === "r1p2" ? more : { ...INSPECTOR_CONTENT, next_cursor: "r1p2" },
    });
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);
    await waitFor(() => expect(screen.getByTestId("citation-badge")).toBeTruthy());
    fireEvent.click(screen.getByTestId("citation-badge"));
    fireEvent.click(await screen.findByText("Load more pages"));
    await screen.findByText("Second page text.");
    expect(call).toHaveBeenCalledWith(
      "getSourceContent",
      expect.objectContaining({ query: { cursor: "r1p2" } }),
    );
    // The first batch stays rendered: the new pages are appended, not swapped in.
    expect(document.querySelector('[data-page="1"]')).not.toBeNull();
    expect(document.querySelector('[data-page="2"]')).not.toBeNull();
  });

  it("shows a retry when the first sources load fails instead of leaving Send disabled", async () => {
    let fail = true;
    const { api } = workspaceApi({
      listSources: () => {
        if (fail) throw new ApiError(503, "RetryableFailure", "Service unavailable", "req-1");
        return { sources: [READY_SOURCE] };
      },
    });
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);
    const retry = await screen.findByTestId("error-retry");
    fail = false;
    fireEvent.click(retry);
    await screen.findByTestId("source-row");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "Now?" } });
    expect(screen.getByTestId<HTMLButtonElement>("send").disabled).toBe(false);
  });

  it("restores the chat draft when a turn fails and survives a failing refresh after SourceSnapshotInvalid", async () => {
    let listCalls = 0;
    const { api } = workspaceApi(
      {
        listSources: () => {
          listCalls += 1;
          if (listCalls > 1) throw new ApiError(503, "RetryableFailure", "down", "req-2");
          return { sources: [READY_SOURCE] };
        },
      },
      () => Promise.reject(new ApiError(409, "SourceSnapshotInvalid", "Sources changed", "req-3")),
    );
    renderSignedIn(<WorkspacePage notebookId={NB_ID} />, api);
    await screen.findByTestId("source-row");
    await sendMessage("Keep my question");
    await waitFor(() => {
      expect(screen.getByTestId<HTMLTextAreaElement>("chat-input").value).toBe("Keep my question");
    });
    await waitFor(() => {
      expect(listCalls).toBeGreaterThan(1);
    });
  });
});
