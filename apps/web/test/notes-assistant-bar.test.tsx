import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { HydratedCitationDto, NoteAssistantFinalEvent } from "@everlast-lm/contracts";
import { CitationBadges } from "../src/features/chat/citation-badges.tsx";
import { NoteAssistantBar } from "../src/features/notes/note-assistant-bar.tsx";
import type { ApiClient } from "../src/lib/api/client.ts";
import { ApiError } from "../src/lib/api/errors.ts";
import { renderSignedIn } from "./support.tsx";

/**
 * [018-curation-text-studio] T059 — ported from v4.0-legacy apps/web/test/notes-assistant-bar.test.ts (FR-NM-04,
 * FR-017): four actions labelled as creating a source snapshot, Related ideas/Critique prompt for a comparison
 * source and send nothing without one, conversion and synthesis shown as separate phases, the validated chat turn
 * handed to the chat, the Left Panel selection sent as comparison sources, errors shown, and note-source citations
 * labelled `Note`. Ported changes (DEV-08): SSE client `streamNoteAssistant`, React components.
 */

const NB = "11111111-1111-4111-8111-111111111111";
const N1 = "33333333-3333-4333-8333-333333333331";
const N2 = "33333333-3333-4333-8333-333333333332";
const EXT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE_SOURCE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const FINAL: NoteAssistantFinalEvent = { messages: [], note_source_id: NOTE_SOURCE };

function renderBar(
  stream: ApiClient["streamNoteAssistant"],
  activeSourceIds: string[] = [],
  noteIds = [N1, N2],
) {
  const api = { call: vi.fn(), streamNoteAssistant: vi.fn(stream) } as unknown as ApiClient;
  const onResult = vi.fn();
  renderSignedIn(
    <NoteAssistantBar
      notebookId={NB}
      noteIds={noteIds}
      activeSourceIds={activeSourceIds}
      onResult={onResult}
    />,
    api,
  );
  return { stream: api.streamNoteAssistant as ReturnType<typeof vi.fn>, onResult };
}

describe("FR-NM-04: Note Assistant bar", () => {
  it("offers four actions and discloses the source snapshot", () => {
    renderBar(() => Promise.resolve(FINAL));
    for (const id of ["summarize", "outline", "related", "critique"]) {
      expect(screen.getByTestId(`assistant-${id}`)).toBeTruthy();
    }
    expect(screen.getByTestId("note-assistant-bar").textContent).toMatch(
      /source snapshot of 2 notes/i,
    );
  });

  it("Related ideas and Critique without a selected source prompt and send nothing", () => {
    const { stream } = renderBar(() => Promise.resolve(FINAL));
    fireEvent.click(screen.getByTestId("assistant-related"));
    expect(screen.getByTestId("select-sources-prompt").textContent).toBe(
      "Select a comparison source first",
    );
    fireEvent.click(screen.getByTestId("assistant-critique"));
    expect(stream).not.toHaveBeenCalled();
  });

  it("shows conversion and synthesis as phases and hands the final turn to the chat", async () => {
    let release!: () => void;
    const { onResult } = renderBar((_nb, _body, callbacks) => {
      callbacks?.onStatus?.({ phase: "converting" });
      return new Promise((resolve) => {
        release = () => {
          callbacks?.onStatus?.({ phase: "synthesizing" });
          resolve(FINAL);
        };
      });
    });
    fireEvent.click(screen.getByTestId("assistant-summarize"));
    expect(screen.getByTestId("assistant-phase").textContent).toMatch(/converting/i);
    expect(screen.getByTestId("assistant-summarize")).toHaveProperty("disabled", true);
    await act(async () => {
      release();
      await Promise.resolve();
    });
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(FINAL));
    expect(screen.queryByTestId("assistant-phase")).toBeNull();
  });

  it("sends the Left Panel selection as comparison sources for Critique", async () => {
    const { stream } = renderBar(() => Promise.resolve(FINAL), [EXT]);
    fireEvent.click(screen.getByTestId("assistant-critique"));
    await waitFor(() => expect(stream).toHaveBeenCalledTimes(1));
    const body = stream.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body).toMatchObject({
      action: "critique",
      note_ids: [N1, N2],
      active_source_ids: [EXT],
    });
    expect(typeof body.request_id).toBe("string");
  });

  it("shows an error when the action fails", async () => {
    renderBar(() =>
      Promise.reject(new ApiError(409, "SourceQuotaExceeded", "Source limit reached", "req-1")),
    );
    fireEvent.click(screen.getByTestId("assistant-summarize"));
    expect((await screen.findByRole("alert")).textContent).toContain("Source limit reached");
  });
});

describe("FR-NM-04 FR-017: Note label on note-source citations", () => {
  it("labels citations to note-sources with Note and leaves other sources unlabelled", () => {
    const citation = (n: number, mediaType: string, title: string): HydratedCitationDto => ({
      badge_number: n,
      source_id: n === 1 ? NOTE_SOURCE : EXT,
      chunk_id: `0189000${n}-0000-7000-8000-000000000001`,
      status: "available",
      source_title: title,
      source_media_type: mediaType,
      snippet: "s",
      locator: null,
    });
    render(
      <CitationBadges
        content="Claim.[[1]] Fact.[[2]]"
        citations={[
          citation(1, "note_markdown", "Combined notes"),
          citation(2, "application/pdf", "Spec.pdf"),
        ]}
        onSelectCitation={vi.fn()}
      />,
    );
    const badges = screen.getAllByTestId("citation-badge");
    expect(badges[0]?.querySelector("[data-testid=citation-note-label]")?.textContent).toBe("Note");
    expect(badges[0]?.getAttribute("aria-label")).toBe("Citation 1: Note · Combined notes");
    expect(badges[1]?.querySelector("[data-testid=citation-note-label]")).toBeNull();
  });
});
