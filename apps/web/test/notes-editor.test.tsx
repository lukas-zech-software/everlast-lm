import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteDto } from "@everlast-lm/contracts";
import { NoteEditor } from "../src/features/notes/note-editor.tsx";
import { applyMarkdown } from "../src/features/notes/markdown-toolbar.ts";
import { ApiError, ApiUnavailableError } from "../src/lib/api/errors.ts";
import { fakeApi, renderSignedIn, type Handler } from "./support.tsx";

/**
 * [018-curation-text-studio] T059 — ported from v4.0-legacy apps/web/test/notes-editor.test.ts (FR-NM-01): a typing
 * pause saves within 1.0 s, closing flushes pending edits before reporting success, a failed or offline save keeps
 * a local draft with an `error`/`offline-draft` status (never `saved`) and the draft is recovered on reopening.
 * Ported changes (DEV-08): a React editor over the typed client; toolbar helpers as a pure function.
 */

const NB = "11111111-1111-4111-8111-111111111111";
const NOTE_ID = "33333333-3333-4333-8333-333333333333";

function manualNote(fields: Partial<NoteDto> = {}): NoteDto {
  return {
    id: NOTE_ID,
    notebook_id: NB,
    source_message_id: null,
    title: "New note",
    content_md: "",
    citations: [],
    origin_type: "manual",
    read_only: false,
    display_order: 1,
    revision: 1,
    created_at: "2026-12-11T10:00:00.000Z",
    updated_at: "2026-12-11T10:00:00.000Z",
    ...fields,
  };
}

function renderEditor(updateNote: Handler, note = manualNote()) {
  const { api, call } = fakeApi({ updateNote });
  const onClose = vi.fn();
  const onSaved = vi.fn();
  renderSignedIn(
    <NoteEditor notebookId={NB} note={note} autoFocus onClose={onClose} onSaved={onSaved} />,
    api,
  );
  return { call, onClose, onSaved };
}

/** The body of the last `updateNote` call. */
function bodyOf(call: { mock: { calls: unknown[][] } }): Record<string, unknown> | undefined {
  const calls = call.mock.calls.filter(([name]) => name === "updateNote");
  return (calls.at(-1)?.[1] as { body?: Record<string, unknown> } | undefined)?.body;
}

const status = () => screen.getByTestId("note-save-status").dataset.status;
const saved = (options: Record<string, unknown>) => {
  const body = options.body as { title?: string; content_md?: string; revision: number };
  return { note: manualNote({ ...body, revision: body.revision + 1 }) };
};

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("FR-NM-01: note editor auto-save", () => {
  it("focuses the content and saves within 1.0 s after a typing pause", async () => {
    vi.useFakeTimers();
    try {
      const { call } = renderEditor(saved);
      expect(document.activeElement).toBe(screen.getByTestId("note-content"));
      fireEvent.change(screen.getByTestId("note-content"), { target: { value: "a" } });
      fireEvent.change(screen.getByTestId("note-content"), { target: { value: "ab" } });
      expect(status()).not.toBe("saved");
      await act(() => vi.advanceTimersByTimeAsync(499));
      expect(call).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(status()).toBe("saved");
      expect(call).toHaveBeenCalledTimes(1);
      expect(call).toHaveBeenCalledWith("updateNote", {
        params: { notebookId: NB, noteId: NOTE_ID },
        body: { title: "New note", content_md: "ab", revision: 1 },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("closing flushes pending edits before reporting success", async () => {
    const { call, onClose } = renderEditor(saved);
    fireEvent.change(screen.getByTestId("note-title"), { target: { value: "Key Audit Findings" } });
    await act(async () => {
      fireEvent.click(screen.getByTestId("note-close"));
      await Promise.resolve();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(bodyOf(call)?.title).toBe("Key Audit Findings");
  });

  it("a failed save keeps a recoverable draft, shows error and close does not succeed", async () => {
    const { onClose } = renderEditor(() => {
      throw new Error("boom");
    });
    fireEvent.change(screen.getByTestId("note-content"), { target: { value: "unsaved" } });
    await waitFor(() => expect(status()).toBe("error"), { timeout: 1500 });
    await act(async () => {
      fireEvent.click(screen.getByTestId("note-close"));
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(localStorage.getItem(`everlast.note-draft.${NOTE_ID}`)).toContain("unsaved");
  });

  it("submits a recovered draft with the revision on which it was edited (FR-NM-01)", async () => {
    const key = `everlast.note-draft.${NOTE_ID}`;
    localStorage.setItem(
      key,
      JSON.stringify({ title: "Draft", content_md: "Old local edit", revision: 1 }),
    );
    const { call, onClose } = renderEditor(
      () => {
        throw new ApiError(409, "RevisionConflict", "The note changed", "r");
      },
      manualNote({ revision: 2, content_md: "New server edit" }),
    );
    fireEvent.click(screen.getByTestId("note-close"));
    await waitFor(() => expect(status()).toBe("error"));
    expect(bodyOf(call)?.revision).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toContain("Old local edit");
  });

  it("offline saves show offline-draft and the draft is recovered and saved on reopening", async () => {
    const first = renderEditor(() => {
      throw new ApiUnavailableError();
    });
    fireEvent.change(screen.getByTestId("note-content"), { target: { value: "offline text" } });
    await waitFor(() => expect(status()).toBe("offline-draft"), { timeout: 1500 });
    expect(first.onSaved).not.toHaveBeenCalled();
    document.body.innerHTML = "";

    const second = renderEditor(saved);
    expect(screen.getByTestId("note-content")).toHaveProperty("value", "offline text");
    await waitFor(() => expect(status()).toBe("saved"), { timeout: 1500 });
    expect(bodyOf(second.call)?.content_md).toBe("offline text");
    expect(localStorage.getItem(`everlast.note-draft.${NOTE_ID}`)).toBeNull();
  });
});

describe("FR-NM-01: Markdown toolbar", () => {
  it("inserts headings, emphasis, lists and links around the selection", () => {
    expect(applyMarkdown("title", 0, 5, "h1").text).toBe("# title");
    expect(applyMarkdown("title", 0, 5, "h2").text).toBe("## title");
    expect(applyMarkdown("a word", 2, 6, "bold").text).toBe("a **word**");
    expect(applyMarkdown("a word", 2, 6, "italic").text).toBe("a *word*");
    expect(applyMarkdown("one\ntwo", 0, 7, "bullets").text).toBe("- one\n- two");
    expect(applyMarkdown("one\ntwo", 0, 7, "numbers").text).toBe("1. one\n2. two");
    expect(applyMarkdown("site", 0, 4, "link").text).toBe("[site](https://)");
  });

  it("toolbar clicks change the content and schedule a save", async () => {
    const { call } = renderEditor(saved, manualNote({ content_md: "word" }));
    const content = screen.getByTestId<HTMLTextAreaElement>("note-content");
    content.setSelectionRange(0, 4);
    fireEvent.click(screen.getByTestId("toolbar-bold"));
    expect(content.value).toBe("**word**");
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1), { timeout: 1500 });
  });
});
