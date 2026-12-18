import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SavedResponseNote } from "../src/features/notes/saved-response-note.tsx";
import { ConvertToSource } from "../src/features/notes/convert-to-source.tsx";
import { savedNote } from "./notes-fake-api.ts";
/** Ported v4.0-legacy saved-response-note/notes-saved-response tests; T031 FR-NM-02/03, SC-002. */
afterEach(cleanup);
describe("FR-NM-02 saved response", () => {
  it("renders read-only within 300 ms, keeps unmatched brackets, opens citation and copies to editable", () => {
    const onCitation = vi.fn();
    const onEditable = vi.fn();
    const started = performance.now();
    const view = render(
      <SavedResponseNote note={savedNote} onSelectCitation={onCitation} onEditable={onEditable} />,
    );
    expect(performance.now() - started).toBeLessThan(300);
    expect(screen.getByTestId("saved-response-note").textContent).toContain("Policy answer");
    expect(screen.getByTestId("saved-response-note").textContent).toContain("see [7]");
    expect(view.container.querySelector("textarea")).toBeNull();
    fireEvent.click(screen.getByTestId("citation-badge"));
    expect(onCitation).toHaveBeenCalledWith(savedNote.citations[0]);
    fireEvent.click(screen.getByTestId("convert-to-editable"));
    expect(onEditable).toHaveBeenCalledOnce();
    view.rerender(
      <SavedResponseNote
        note={{ ...savedNote, content_md: "No citations", citations: [] }}
        onSelectCitation={onCitation}
        onEditable={onEditable}
      />,
    );
    expect(screen.queryByTestId("citation-badge")).toBeNull();
  });
  it("disables conversion at the quota or with empty content", () => {
    const props = {
      testId: "convert-to-source",
      onConvert: vi.fn(),
      label: "Convert to source",
      busy: false,
    };
    const view = render(<ConvertToSource {...props} hasContent slots={{ used: 50, limit: 50 }} />);
    expect(screen.getByTestId("convert-to-source").getAttribute("title")).toBe(
      "Source limit reached",
    );
    expect(screen.getByTestId("convert-to-source")).toHaveProperty("disabled", true);
    view.rerender(<ConvertToSource {...props} hasContent={false} slots={{ used: 0, limit: 50 }} />);
    expect(screen.getByTestId("convert-to-source")).toHaveProperty("disabled", true);
    view.rerender(<ConvertToSource {...props} hasContent slots={{ used: 0, limit: 50 }} />);
    fireEvent.click(screen.getByTestId("convert-to-source"));
    expect(props.onConvert).toHaveBeenCalledOnce();
  });
});
