import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ResponseToolbar } from "../src/features/chat/response-toolbar.tsx";
import { fakeApi, renderSignedIn } from "./support.tsx";
/** Ported v4.0-legacy response actions (T031, FR-GC-09/FR-NM-02): one pending save, toast, selected note. */
describe("Save to note", () => {
  it("disables while pending and announces the saved note", async () => {
    let release!: () => void;
    const onSaved = vi.fn();
    const { api, call } = fakeApi({
      saveMessageAsNote: () =>
        new Promise((resolve) => {
          release = () => resolve({ note: { id: "note" } });
        }),
    });
    renderSignedIn(
      <ResponseToolbar
        notebookId="nb"
        messageId="message"
        content="Answer"
        citations={[]}
        feedback={null}
        onSaved={onSaved}
      />,
      api,
    );
    fireEvent.click(screen.getByTestId("save-to-note"));
    expect(screen.getByTestId("save-to-note")).toHaveProperty("disabled", true);
    expect(call).toHaveBeenCalledWith("saveMessageAsNote", {
      params: { notebookId: "nb", messageId: "message" },
      body: { notebook_id: "nb", message_id: "message" },
    });
    await act(async () => {
      release();
      await Promise.resolve();
    });
    expect(onSaved).toHaveBeenCalledWith("note");
    expect(screen.getByText("Saved to notes")).toBeTruthy();
  });
});
