import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteDto, NoteSummaryDto } from "@everlast-lm/contracts";
import { NotesPanel } from "../src/features/notes/notes-panel.tsx";
import { fakeApi, renderSignedIn } from "./support.tsx";

/**
 * [018-curation-text-studio] T059 — ported from v4.0-legacy apps/web/test/notes-pinboard.test.ts (FR-NM-01,
 * FR-NM-04): `+ Add note` opens the editor titled `New note` with the content focused, the list follows
 * `display_order`, Delete asks for confirmation, the selection is capped at 50 notes and selecting notes shows the
 * Note Assistant bar. Ported changes (DEV-08): React components over the typed client.
 */

const NB = "11111111-1111-4111-8111-111111111111";
let counter = 0;

function note(title: string, order: number, fields: Partial<NoteDto> = {}): NoteDto {
  counter += 1;
  return {
    id: `${String(counter).padStart(8, "0")}-3333-4333-8333-333333333333`,
    notebook_id: NB,
    source_message_id: null,
    title,
    content_md: `${title} body`,
    citations: [],
    origin_type: "manual",
    read_only: false,
    display_order: order,
    revision: 1,
    created_at: "2026-12-11T10:00:00.000Z",
    updated_at: "2026-12-11T10:00:00.000Z",
    ...fields,
  };
}

const summary = (n: NoteDto): NoteSummaryDto => ({
  id: n.id,
  notebook_id: n.notebook_id,
  title: n.title,
  origin_type: n.origin_type,
  read_only: n.read_only,
  source_message_id: n.source_message_id,
  display_order: n.display_order,
  revision: n.revision,
  created_at: n.created_at,
  updated_at: n.updated_at,
});

function renderPanel(
  store: NoteDto[],
  extra: Record<string, (o: Record<string, unknown>) => unknown> = {},
) {
  const { api, call } = fakeApi({
    listNotes: () => ({
      notes: [...store].sort((a, b) => a.display_order - b.display_order).map(summary),
      source_slots: { used: 0, limit: 50 },
    }),
    getNote: (o) => ({
      note: store.find((n) => n.id === (o.params as { noteId: string }).noteId),
    }),
    ...extra,
  });
  renderSignedIn(
    <NotesPanel
      notebookId={NB}
      openedNote={null}
      slots={{ used: 0, limit: 50 }}
      activeSourceIds={[]}
      onSelectCitation={vi.fn()}
      onConverted={vi.fn()}
      onAssistantResult={vi.fn()}
    />,
    api,
  );
  return { call };
}

beforeEach(() => {
  localStorage.clear();
});

describe("FR-NM-01: pinboard", () => {
  it("+ Add note opens the editor titled New note with the content focused", async () => {
    const store: NoteDto[] = [];
    renderPanel(store, {
      createNote: () => {
        const created = note("New note", 1, { content_md: "" });
        store.push(created);
        return { note: created };
      },
    });
    fireEvent.click(await screen.findByTestId("add-note"));
    const editor = await screen.findByTestId("note-editor");
    expect(within(editor).getByTestId("note-title")).toHaveProperty("value", "New note");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("note-content")));
  });

  it("lists notes in display order", async () => {
    renderPanel([note("Second", 2), note("First", 1), note("Third", 3)]);
    await waitFor(() => expect(screen.getAllByTestId("note-item")).toHaveLength(3));
    expect(screen.getAllByTestId("note-item").map((li) => li.textContent)).toEqual([
      expect.stringContaining("First"),
      expect.stringContaining("Second"),
      expect.stringContaining("Third"),
    ]);
  });

  it("Delete asks for confirmation: cancel keeps the note, confirm deletes it", async () => {
    const store = [note("Doomed", 1)];
    const { call } = renderPanel(store, {
      deleteNote: () => {
        store.pop();
        return undefined;
      },
    });
    fireEvent.click(await screen.findByTestId("note-delete"));
    fireEvent.click(within(screen.getByTestId("confirm-dialog")).getByText("Cancel"));
    expect(call.mock.calls.filter(([name]) => name === "deleteNote")).toEqual([]);
    fireEvent.click(screen.getByTestId("note-delete"));
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("confirm-dialog")).getByText("Delete"));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryAllByTestId("note-item")).toHaveLength(0));
  });

  it("caps the selection at 50 notes and shows the assistant bar for a selection", async () => {
    renderPanel(Array.from({ length: 51 }, (_, i) => note(`N${i}`, i + 1)));
    await waitFor(() => expect(screen.getAllByTestId("note-select")).toHaveLength(51));
    expect(screen.queryByTestId("note-assistant-bar")).toBeNull();
    const boxes = screen.getAllByTestId<HTMLInputElement>("note-select");
    for (const box of boxes.slice(0, 50)) fireEvent.click(box);
    expect(boxes.filter((b) => b.checked)).toHaveLength(50);
    expect(boxes[50]).toHaveProperty("disabled", true);
    expect(screen.getByTestId("note-assistant-bar").textContent).toContain("50 notes");
  });
});
