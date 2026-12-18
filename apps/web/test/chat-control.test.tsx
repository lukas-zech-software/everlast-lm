import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HydratedCitationDto } from "@everlast-lm/contracts";
import { NotebookOverview } from "../src/features/chat/notebook-overview.tsx";
import { FollowUpChips } from "../src/features/chat/follow-up-chips.tsx";
import { ChatConfigControl } from "../src/features/chat/chat-config-dialog.tsx";
import { ResponseToolbar } from "../src/features/chat/response-toolbar.tsx";
import { notifyOutputLanguageChanged } from "../src/features/preferences/language-events.ts";
import { fakeApi, renderSignedIn } from "./support.tsx";

/**
 * [018-curation-text-studio] T065 — ported from `v4.0-legacy` `apps/web/test/chat-control.test.ts` (FR-GC-04,
 * FR-GC-05, FR-GC-07, FR-GC-09, SC-005, SC-006): overview hero for the current selection only, follow-up chips
 * hidden while streaming and on scope change, configure dialog with counter and indicator, copy modes and the
 * feedback popover with active-thumb clearing.
 */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NB = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222222";
const S2 = "33333333-3333-4333-8333-333333333333";
const MSG = "44444444-4444-4444-8444-444444444444";
const CHUNK = "55555555-5555-4555-8555-555555555555";

function overviewFor(ids: readonly string[]) {
  return {
    overview: {
      overview_md: `Overview of ${ids.length} sources`,
      starter_prompts: ids.length === 1 ? ["One?", "Two?", "Three?"] : ["A?", "B?", "C?", "D?"],
      supporting_chunk_ids: [CHUNK],
      source_revisions: ids.map((source_id) => ({ source_id, revision: 1 })),
      output_language: "en-US",
      generated_at: "2026-12-12T10:00:00.000Z",
    },
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("FR-GC-04: notebook overview", () => {
  it("shows 3–5 starter prompts for the selection within 6.0 s and sends a clicked prompt", async () => {
    const { api, call } = fakeApi({
      getNotebookOverview: (o) =>
        overviewFor((o.body as { active_source_ids: string[] }).active_source_ids),
    });
    const onPrompt = vi.fn();
    const started = performance.now();
    renderSignedIn(
      <NotebookOverview notebookId={NB} activeSourceIds={[S1]} onPrompt={onPrompt} />,
      api,
    );
    const prompts = await screen.findAllByTestId("starter-prompt", {}, { timeout: 6000 });
    expect(performance.now() - started).toBeLessThan(6000);
    expect(prompts.map((p) => p.textContent)).toEqual(["One?", "Two?", "Three?"]);
    expect(screen.getByTestId("notebook-overview").textContent).toContain("Overview of 1 sources");
    expect(call).toHaveBeenCalledWith("getNotebookOverview", {
      params: { notebookId: NB },
      body: { active_source_ids: [S1] },
    });
    fireEvent.click(prompts[1]!);
    expect(onPrompt).toHaveBeenCalledWith("Two?");
  });

  it("hides the previous prompts immediately on a scope change", async () => {
    const second = deferred<ReturnType<typeof overviewFor>>();
    let calls = 0;
    const { api } = fakeApi({
      getNotebookOverview: () => {
        calls += 1;
        return calls === 1 ? overviewFor([S1]) : second.promise;
      },
    });
    const view = renderSignedIn(
      <NotebookOverview notebookId={NB} activeSourceIds={[S1]} onPrompt={vi.fn()} />,
      api,
    );
    await screen.findAllByTestId("starter-prompt");
    view.rerenderSignedIn(
      <NotebookOverview notebookId={NB} activeSourceIds={[S1, S2]} onPrompt={vi.fn()} />,
    );
    expect(screen.queryAllByTestId("starter-prompt")).toHaveLength(0);
    await act(async () => {
      second.resolve(overviewFor([S1, S2]));
      await second.promise;
    });
    expect(screen.getAllByTestId("starter-prompt")).toHaveLength(4);
  });

  it("re-requests the overview in the new language after an output-language change (T092)", async () => {
    const second = deferred<ReturnType<typeof overviewFor>>();
    let calls = 0;
    const { api } = fakeApi({
      getNotebookOverview: () => {
        calls += 1;
        return calls === 1 ? overviewFor([S1]) : second.promise;
      },
    });
    renderSignedIn(
      <NotebookOverview notebookId={NB} activeSourceIds={[S1]} onPrompt={vi.fn()} />,
      api,
    );
    await screen.findAllByTestId("starter-prompt");
    act(() => {
      notifyOutputLanguageChanged();
    });
    expect(screen.queryAllByTestId("starter-prompt")).toHaveLength(0);
    expect(calls).toBe(2);
    await act(async () => {
      second.resolve(overviewFor([S1]));
      await second.promise;
    });
    expect(screen.getAllByTestId("starter-prompt").length).toBeGreaterThan(0);
  });

  it('shows "Add a source to get started" for an empty selection without a request', () => {
    const { api, call } = fakeApi({});
    renderSignedIn(
      <NotebookOverview notebookId={NB} activeSourceIds={[]} onPrompt={vi.fn()} />,
      api,
    );
    expect(screen.getByTestId("overview-empty").textContent).toBe("Add a source to get started");
    expect(call).not.toHaveBeenCalled();
  });
});

describe("FR-GC-05: follow-up chips", () => {
  const chips = {
    follow_ups: [
      { text: "What about ice?", supporting_chunk_ids: [CHUNK] },
      { text: "And steam?", supporting_chunk_ids: [CHUNK] },
    ],
  };

  it("shows chips within 1.0 s after the response and sends a clicked chip", async () => {
    const { api, call } = fakeApi({ getMessageFollowUps: () => chips });
    const onPick = vi.fn();
    const started = performance.now();
    renderSignedIn(
      <FollowUpChips
        notebookId={NB}
        messageId={MSG}
        activeSourceIds={[S1]}
        streaming={false}
        onPick={onPick}
      />,
      api,
    );
    const shown = await screen.findAllByTestId("follow-up-chip", {}, { timeout: 1000 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(shown.map((c) => c.textContent)).toEqual(["What about ice?", "And steam?"]);
    expect(call).toHaveBeenCalledWith("getMessageFollowUps", {
      params: { notebookId: NB, messageId: MSG },
      body: { active_source_ids: [S1] },
    });
    fireEvent.click(shown[0]!);
    expect(onPick).toHaveBeenCalledWith("What about ice?");
  });

  it("re-requests the chips after an output-language change (T092)", async () => {
    const { api, call } = fakeApi({ getMessageFollowUps: () => chips });
    renderSignedIn(
      <FollowUpChips
        notebookId={NB}
        messageId={MSG}
        activeSourceIds={[S1]}
        streaming={false}
        onPick={vi.fn()}
      />,
      api,
    );
    await screen.findAllByTestId("follow-up-chip");
    act(() => {
      notifyOutputLanguageChanged();
    });
    expect(screen.queryAllByTestId("follow-up-chip")).toHaveLength(0);
    await screen.findAllByTestId("follow-up-chip");
    expect(call.mock.calls.filter(([name]) => name === "getMessageFollowUps")).toHaveLength(2);
  });

  it("is hidden while streaming and immediately after a scope change", async () => {
    const later = deferred<typeof chips>();
    let calls = 0;
    const { api } = fakeApi({
      getMessageFollowUps: () => {
        calls += 1;
        return calls === 1 ? chips : later.promise;
      },
    });
    const props = { notebookId: NB, messageId: MSG, onPick: vi.fn() };
    const view = renderSignedIn(
      <FollowUpChips {...props} activeSourceIds={[S1]} streaming={false} />,
      api,
    );
    await screen.findAllByTestId("follow-up-chip");
    view.rerenderSignedIn(<FollowUpChips {...props} activeSourceIds={[S1]} streaming />);
    expect(screen.queryAllByTestId("follow-up-chip")).toHaveLength(0);
    view.rerenderSignedIn(<FollowUpChips {...props} activeSourceIds={[S2]} streaming={false} />);
    expect(screen.queryAllByTestId("follow-up-chip")).toHaveLength(0);
  });
});

describe("FR-GC-07: configure chat", () => {
  const stored = { style: "default", custom_instructions: null, response_length: "default" };

  it("saves Custom with 5,000 characters, shows the counter and the indicator", async () => {
    const { api, call } = fakeApi({
      getChatConfiguration: () => ({ configuration: stored }),
      patchChatConfiguration: (o) => ({
        configuration: {
          custom_instructions: null,
          ...(o.body as Record<string, unknown>),
        },
      }),
    });
    renderSignedIn(<ChatConfigControl notebookId={NB} />, api);
    await waitFor(() => {
      expect(call).toHaveBeenCalledWith("getChatConfiguration", { params: { notebookId: NB } });
    });
    expect(screen.queryByTestId("chat-config-indicator")).toBeNull();
    fireEvent.click(screen.getByTestId("configure-chat"));
    const dialog = screen.getByTestId("chat-config-dialog");
    fireEvent.click(within(dialog).getByTestId("style-custom"));
    fireEvent.click(within(dialog).getByTestId("length-longer"));
    const save = within(dialog).getByTestId("chat-config-save");
    expect(save).toHaveProperty("disabled", true);
    fireEvent.change(within(dialog).getByTestId("custom-instructions"), {
      target: { value: "x".repeat(5001) },
    });
    expect(within(dialog).getByTestId("custom-instructions-counter").textContent).toBe(
      "5001 / 5000",
    );
    expect(save).toHaveProperty("disabled", true);
    fireEvent.change(within(dialog).getByTestId("custom-instructions"), {
      target: { value: "x".repeat(5000) },
    });
    expect(save).toHaveProperty("disabled", false);
    fireEvent.click(save);
    await waitFor(() => {
      expect(screen.queryByTestId("chat-config-dialog")).toBeNull();
    });
    expect(call).toHaveBeenCalledWith("patchChatConfiguration", {
      params: { notebookId: NB },
      body: { style: "custom", custom_instructions: "x".repeat(5000), response_length: "longer" },
    });
    expect(screen.getByTestId("chat-config-indicator").textContent).toBe("Custom · Longer");
  });

  it("rejects an empty Custom style and keeps the stored configuration on cancel", async () => {
    const { api, call } = fakeApi({ getChatConfiguration: () => ({ configuration: stored }) });
    renderSignedIn(<ChatConfigControl notebookId={NB} />, api);
    fireEvent.click(await screen.findByTestId("configure-chat"));
    fireEvent.click(screen.getByTestId("style-custom"));
    fireEvent.change(screen.getByTestId("custom-instructions"), { target: { value: "   " } });
    expect(screen.getByTestId("chat-config-save")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByTestId("chat-config-cancel"));
    expect(call).not.toHaveBeenCalledWith("patchChatConfiguration", expect.anything());
    expect(screen.queryByTestId("chat-config-indicator")).toBeNull();
  });
});

describe("FR-GC-09: response toolbar", () => {
  const citation: HydratedCitationDto = {
    badge_number: 1,
    source_id: S1,
    chunk_id: CHUNK,
    status: "available",
    source_title: "Water.pdf",
    source_media_type: "application/pdf",
    snippet: "Water freezes at zero.",
    locator: { page_number: 2, start_offset: 0, end_offset: 22 },
  };

  function renderToolbar(handlers: Parameters<typeof fakeApi>[0] = {}, feedback = null) {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { api, call } = fakeApi({
      rateMessage: (o) => ({
        feedback: {
          message_id: MSG,
          comment: null,
          category: null,
          updated_at: "2026-12-12T10:00:00.000Z",
          ...(o.body as Record<string, unknown>),
        },
      }),
      clearMessageRating: () => undefined,
      ...handlers,
    });
    renderSignedIn(
      <ResponseToolbar
        notebookId={NB}
        messageId={MSG}
        content="Water freezes at zero [[1]]."
        citations={[citation]}
        feedback={feedback}
        onSaved={vi.fn()}
      />,
      api,
    );
    return { call, writeText };
  }

  it("copies with citations by default and without on request, toasting within 200 ms", async () => {
    const { writeText } = renderToolbar();
    let started = performance.now();
    fireEvent.click(screen.getByTestId("copy-with-citations"));
    expect((await screen.findByTestId("toast")).textContent).toBe("Copied to clipboard");
    expect(performance.now() - started).toBeLessThan(200);
    expect(writeText).toHaveBeenLastCalledWith(
      "Water freezes at zero [1].\n\nSources:\n[1] Water.pdf · p. 2",
    );
    started = performance.now();
    fireEvent.click(screen.getByTestId("copy-without-citations"));
    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith("Water freezes at zero.");
    });
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('thumbs-down opens the category popover; "Incorrect citation" is sent with the comment', async () => {
    const { call } = renderToolbar();
    fireEvent.click(screen.getByTestId("rate-down"));
    const popover = screen.getByTestId("feedback-popover");
    expect(
      within(popover)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("data-testid")),
    ).toEqual([
      "feedback-category-hallucination",
      "feedback-category-wrong_citation",
      "feedback-category-incomplete",
      "feedback-category-other",
    ]);
    fireEvent.click(within(popover).getByLabelText("Incorrect citation"));
    fireEvent.change(within(popover).getByTestId("feedback-comment"), {
      target: { value: "Badge 1 points elsewhere" },
    });
    const started = performance.now();
    fireEvent.click(within(popover).getByTestId("feedback-submit"));
    await waitFor(() => {
      expect(screen.getByTestId("rate-down").getAttribute("aria-pressed")).toBe("true");
    });
    expect(performance.now() - started).toBeLessThan(200);
    expect(call).toHaveBeenCalledWith("rateMessage", {
      params: { notebookId: NB, messageId: MSG },
      body: { rating: "down", category: "wrong_citation", comment: "Badge 1 points elsewhere" },
    });
    expect(screen.queryByTestId("feedback-popover")).toBeNull();
  });

  it("keeps the active thumb highlighted and clears it when clicked again", async () => {
    const { call } = renderToolbar({}, { rating: "up", category: null } as never);
    const up = screen.getByTestId("rate-up");
    expect(up.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(up);
    await waitFor(() => {
      expect(up.getAttribute("aria-pressed")).toBe("false");
    });
    expect(call).toHaveBeenCalledWith("clearMessageRating", {
      params: { notebookId: NB, messageId: MSG },
    });
    fireEvent.click(up);
    await waitFor(() => {
      expect(up.getAttribute("aria-pressed")).toBe("true");
    });
    expect(call).toHaveBeenLastCalledWith("rateMessage", {
      params: { notebookId: NB, messageId: MSG },
      body: { rating: "up" },
    });
    expect(screen.getByTestId("rate-down").getAttribute("aria-pressed")).toBe("false");
  });
});
