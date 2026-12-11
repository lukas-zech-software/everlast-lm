import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InspectorContentDto, SourceDto, SourceGuideResponse } from "@everlast-lm/contracts";
import { SourceGuideCard } from "../src/features/sources/source-guide-card.tsx";
import { WorkspacePage } from "../src/features/workspace/workspace-page.tsx";
import { ApiError } from "../src/lib/api/errors.ts";
import { QUOTA, fakeApi, notebook, renderSignedIn, router } from "./support.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => router }));

/**
 * [018-curation-text-studio] T040 — Source Guide card (FR-SI-02, FR-PL-02), ported from v4.0-legacy
 * `apps/web/test/source-guide.test.ts`: collapsible card above the inspector text, pending/failed states, topic chips
 * that send a grounded turn or ask to select the source first, and the on-demand admission limit.
 */

const NB = "0b1c7a2e-8d5f-4c3a-9b2e-1f2a3b4c5d6e";
const SRC = "11111111-1111-4111-8111-111111111111";
const CHUNK = "22222222-2222-4222-8222-222222222222";

const READY: SourceGuideResponse = {
  guide: {
    status: "GuideReady",
    language: "en-US",
    revision: 1,
    summary_md: "Port 8080 requires **mTLS** for every service.",
    key_topics: ["Zero Trust Architecture", "mTLS"],
    supporting_chunk_ids: [CHUNK],
    source_word_count: 120,
  },
};
const PENDING: SourceGuideResponse = {
  guide: { status: "GuidePending", language: "en-US", revision: 1 },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: 1440 });
});
afterEach(cleanup);

function card(
  getSourceGuide: () => unknown,
  props: Partial<Parameters<typeof SourceGuideCard>[0]> = {},
) {
  const fake = fakeApi({ getSourceGuide });
  const onTopic = vi.fn();
  renderSignedIn(
    <SourceGuideCard
      notebookId={NB}
      sourceId={SRC}
      revision={1}
      selected
      onTopic={onTopic}
      pollMs={5}
      {...props}
    />,
    fake.api,
  );
  return { ...fake, onTopic };
}

describe("[018] T040 SourceGuideCard (FR-SI-02)", () => {
  it("polls a pending guide, then shows the collapsible summary and topic chips", async () => {
    let calls = 0;
    const { call } = card(() => (++calls < 3 ? PENDING : READY));
    expect(await screen.findByTestId("source-guide-pending")).toBeTruthy();
    const summary = await screen.findByTestId("source-guide-summary");
    expect(summary.textContent).toContain("Port 8080 requires mTLS for every service.");
    expect(summary.querySelector("strong")?.textContent).toBe("mTLS");
    expect(screen.getAllByTestId("topic-chip").map((c) => c.textContent)).toEqual([
      "Zero Trust Architecture",
      "mTLS",
    ]);
    expect(call).toHaveBeenCalledWith("getSourceGuide", {
      params: { notebookId: NB, sourceId: SRC },
    });
    expect(screen.queryByTestId("source-guide-pending")).toBeNull();

    const toggle = screen.getByTestId("source-guide-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("source-guide-summary")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId("source-guide-summary")).toBeTruthy();
  });

  it("sends a topic only while the inspected source is selected; otherwise asks to select it", async () => {
    const onSelect = vi.fn();
    const { onTopic } = card(() => READY, { selected: false, onSelectSource: onSelect });
    fireEvent.click((await screen.findAllByTestId("topic-chip"))[0]!);
    expect(onTopic).not.toHaveBeenCalled();
    expect(screen.getByTestId("select-sources-prompt").textContent).toMatch(/select this source/i);
    fireEvent.click(screen.getByTestId("select-inspected-source"));
    expect(onSelect).toHaveBeenCalledOnce();
    cleanup();

    const selected = card(() => READY, { selected: true });
    fireEvent.click((await screen.findAllByTestId("topic-chip"))[0]!);
    expect(selected.onTopic).toHaveBeenCalledWith("Zero Trust Architecture");
    expect(screen.queryByTestId("select-sources-prompt")).toBeNull();
  });

  it("shows GuideFailed without blocking and the admission limit as try-again-later", async () => {
    card(() => ({ guide: { status: "GuideFailed", language: "en-US", revision: 1 } }));
    expect((await screen.findByTestId("source-guide-failed")).textContent).toMatch(
      /full text.*readable/i,
    );
    cleanup();

    card(() => {
      throw new ApiError(429, "GuideAdmissionLimited", "limit", "r1");
    });
    expect((await screen.findByTestId("source-guide-limited")).textContent).toMatch(/try again/i);
  });
});

const READY_SOURCE: SourceDto = {
  id: SRC,
  notebook_id: NB,
  title: "Cloud_Strategy.pdf",
  media_type: "application/pdf",
  status: "Ready",
  byte_size: 2048,
  word_count: 120,
  revision: 1,
  error: null,
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
};

const CONTENT: InspectorContentDto = {
  source: {
    id: SRC,
    title: "Cloud_Strategy.pdf",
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
  chunks: [],
  highlight: null,
  next_cursor: null,
  player: null,
};

describe("[018] T045 guide card in the workspace inspector (FR-SI-02, FR-009)", () => {
  it("shows the card above the text and a topic chip sends a grounded turn about the topic", async () => {
    const fake = fakeApi({
      getNotebook: () => ({ notebook: notebook(NB, "Workspace"), quota: QUOTA }),
      listSources: () => ({ sources: [READY_SOURCE] }),
      getNotebookQuota: () => ({ ...QUOTA, sources_used: 1 }),
      getSourceContent: () => CONTENT,
      getSourceGuide: () => READY,
    });
    const streamChatTurn = vi.fn(() => new Promise<never>(() => undefined));
    Object.assign(fake.api, { streamChatTurn });
    renderSignedIn(<WorkspacePage notebookId={NB} />, fake.api);

    await screen.findByTestId("source-row");
    fireEvent.change(screen.getByTestId("chat-input"), { target: { value: "my draft" } });
    // Ready sources start selected; deselect it to exercise the select-sources prompt.
    fireEvent.click(screen.getByTestId("source-checkbox"));
    fireEvent.click(screen.getByTestId("source-title"));
    const inspector = await screen.findByTestId("source-inspector");
    const guide = await within(inspector).findByTestId("source-guide");
    const text = within(inspector).getByTestId("inspector-scroll");
    // Above the full text (DOCUMENT_POSITION_FOLLOWING = 4).
    expect(guide.compareDocumentPosition(text) & 4).toBe(4);

    // Not selected yet: the chip asks to select the source instead of sending.
    fireEvent.click((await within(inspector).findAllByTestId("topic-chip"))[0]!);
    expect(within(inspector).getByTestId("select-sources-prompt")).toBeTruthy();
    expect(streamChatTurn).not.toHaveBeenCalled();

    // The prompt offers to select the inspected source (the source list is hidden behind the inspector).
    fireEvent.click(within(inspector).getByTestId("select-inspected-source"));
    expect(within(inspector).queryByTestId("select-sources-prompt")).toBeNull();
    fireEvent.click(within(inspector).getAllByTestId("topic-chip")[0]!);
    await waitFor(() => {
      expect(streamChatTurn).toHaveBeenCalledTimes(1);
    });
    const [nb, body] = streamChatTurn.mock.calls[0] as unknown as [
      string,
      { message: string; active_source_ids: string[] },
    ];
    expect(nb).toBe(NB);
    expect(body.message).toContain("Zero Trust Architecture");
    expect(body.active_source_ids).toEqual([SRC]);
    // The user's own draft is kept.
    expect(screen.getByTestId<HTMLTextAreaElement>("chat-input").value).toBe("my draft");
  });
});
