import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HydratedCitationDto, VisibleChatMessageDto } from "@everlast-lm/contracts";
import { ChatPanel } from "../src/features/chat/chat-panel.tsx";
import { CitationBadges } from "../src/features/chat/citation-badges.tsx";

/**
 * specs/017 T030 — component tests for CitationBadges and ChatPanel (FR-GC-01..03, FR-UI-01, GC-E01..08).
 */

afterEach(() => {
  cleanup();
});

const SOURCE_ID = "11111111-1111-4111-8111-111111111111";
const CHUNK_ID = "22222222-2222-4222-8222-222222222222";

function makeCitation(
  n: number,
  overrides: Partial<HydratedCitationDto> = {},
): HydratedCitationDto {
  return {
    badge_number: n,
    source_id: SOURCE_ID,
    chunk_id: `${CHUNK_ID.slice(0, -1)}${n}`,
    status: "available",
    source_title: `Source_${n}.pdf`,
    source_media_type: "application/pdf",
    snippet: `Verbatim passage ${n}`,
    locator: { page_number: 1, start_offset: 0, end_offset: 20 },
    ...overrides,
  };
}

function makeMessage(overrides: Partial<VisibleChatMessageDto> = {}): VisibleChatMessageDto {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    turn_id: "44444444-4444-4444-8444-444444444444",
    role: "assistant",
    kind: "answer",
    content: "First claim.[[1]]",
    unavailable_reason: null,
    citations: [makeCitation(1)],
    code_execution_trace: null,
    created_at: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

describe("FR-GC-02 / FR-GC-03: CitationBadges", () => {
  it("renders inline [n] badges and collapses > 3 citations behind an expandable +N button", () => {
    const citations = [1, 2, 3, 4, 5].map((n) => makeCitation(n));
    const onSelect = vi.fn();
    render(
      <CitationBadges
        content="Multi-source fact.[[1]][[2]][[3]][[4]][[5]]"
        citations={citations}
        onSelectCitation={onSelect}
      />,
    );

    const badges = screen.getAllByTestId("citation-badge");
    expect(badges).toHaveLength(3);
    expect(badges.map((b) => b.textContent)).toEqual(["1", "2", "3"]);

    const expand = screen.getByTestId("citation-expand");
    expect(expand.textContent).toBe("+2");
    fireEvent.click(expand);

    expect(screen.getAllByTestId("citation-badge")).toHaveLength(5);
    expect(screen.queryByTestId("citation-expand")).toBeNull();
  });

  it("shows hover and focus popover with title & snippet <= 300ms and invokes click handler", () => {
    const citation = makeCitation(1);
    const onSelect = vi.fn();
    render(
      <CitationBadges
        content="Backed fact.[[1]]"
        citations={[citation]}
        onSelectCitation={onSelect}
      />,
    );

    const badge = screen.getByTestId("citation-badge");
    fireEvent.mouseEnter(badge);
    const popover = screen.getByTestId("citation-popover");
    expect(popover.textContent).toContain("Source_1.pdf");
    expect(popover.textContent).toContain("Verbatim passage 1");

    fireEvent.mouseLeave(badge);
    expect(screen.queryByTestId("citation-popover")).toBeNull();

    fireEvent.focus(badge);
    expect(screen.getByTestId("citation-popover").textContent).toContain("Verbatim passage 1");

    fireEvent.click(badge);
    expect(onSelect).toHaveBeenCalledWith(citation);
  });

  it("renders deleted source citation with 'Source deleted' and disables click navigation", () => {
    const deleted = makeCitation(1, {
      status: "deleted",
      source_title: null,
      snippet: null,
      locator: null,
    });
    const onSelect = vi.fn();
    render(
      <CitationBadges
        content="Hidden answer[[1]]"
        citations={[deleted]}
        onSelectCitation={onSelect}
      />,
    );

    const badge = screen.getByTestId<HTMLButtonElement>("citation-badge");
    expect(badge.disabled).toBe(true);
    fireEvent.click(badge);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.mouseEnter(badge);
    const popover = screen.getByTestId("citation-popover");
    expect(popover.textContent).toContain("Source deleted");
    expect(popover.textContent).not.toContain("Verbatim");
  });
});

describe("FR-GC-01 / FR-GC-06 / FR-UI-01: ChatPanel", () => {
  it("disables Send until initial data is ready (GC-E08) and when 0 sources are active", () => {
    const onSend = vi.fn();
    const { rerender } = render(
      <ChatPanel
        fetchChart={() => Promise.reject(new Error("no charts"))}
        messages={[]}
        activeSourceCount={2}
        readyToSend={false}
        streamingPhase={null}
        draft="Question?"
        onDraftChange={vi.fn()}
        onSend={onSend}
        onSelectCitation={vi.fn()}
      />,
    );

    expect(screen.getByTestId<HTMLButtonElement>("send").disabled).toBe(true);
    expect(screen.getByTestId("sources-pill").textContent).toBe("2 sources");

    rerender(
      <ChatPanel
        fetchChart={() => Promise.reject(new Error("no charts"))}
        messages={[]}
        activeSourceCount={0}
        readyToSend={true}
        streamingPhase={null}
        draft="Question?"
        onDraftChange={vi.fn()}
        onSend={onSend}
        onSelectCitation={vi.fn()}
      />,
    );
    expect(screen.getByTestId<HTMLButtonElement>("send").disabled).toBe(true);
    expect(screen.getByTestId("select-sources-prompt").textContent).toContain(
      "Select at least one source",
    );

    rerender(
      <ChatPanel
        fetchChart={() => Promise.reject(new Error("no charts"))}
        messages={[]}
        activeSourceCount={1}
        readyToSend={true}
        streamingPhase={null}
        draft="Question?"
        onDraftChange={vi.fn()}
        onSend={onSend}
        onSelectCitation={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sources-pill").textContent).toBe("1 source");
    const sendBtn = screen.getByTestId<HTMLButtonElement>("send");
    expect(sendBtn.disabled).toBe(false);
    fireEvent.click(sendBtn);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("renders user & assistant messages, unavailable deleted-source message, and live SSE phase", () => {
    const userMsg = makeMessage({
      id: "55555555-5555-4555-8555-555555555555",
      role: "user",
      kind: "question",
      content: "What is the rule?",
      citations: [],
    });
    const deletedAssistant = makeMessage({
      id: "66666666-6666-4666-8666-666666666666",
      role: "assistant",
      kind: "answer",
      content: null,
      unavailable_reason: "source_deleted",
      citations: [
        makeCitation(1, {
          status: "deleted",
          source_title: null,
          snippet: null,
          locator: null,
        }),
      ],
    });
    render(
      <ChatPanel
        fetchChart={() => Promise.reject(new Error("no charts"))}
        messages={[userMsg, deletedAssistant]}
        activeSourceCount={1}
        readyToSend={true}
        streamingPhase="retrieving"
        streamError="Temporary upstream error"
        highlightedMessageId={userMsg.id}
        draft=""
        onDraftChange={vi.fn()}
        onSend={vi.fn()}
        onSelectCitation={vi.fn()}
      />,
    );

    const userEl = screen.getByTestId("message-user");
    expect(userEl.className).toContain("search-highlight");
    expect(userEl.getAttribute("data-message-id")).toBe(userMsg.id);
    expect(screen.getByTestId("message-assistant").textContent).toContain("Source deleted");
    expect(screen.getByTestId("chat-status").textContent).toContain("Retrieving");
    expect(screen.getByRole("alert").textContent).toContain("Temporary upstream error");
  });
});
