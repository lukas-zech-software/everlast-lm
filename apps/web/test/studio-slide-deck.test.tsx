import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { artifactApi, slideDeck } from "./studio-learning-fixtures.ts";
import { click, openArtifact, renderStudio, text } from "./studio-learning-support.tsx";
import { NB, SRC_A, summary } from "./studio-fixtures.ts";
import { fakeApi } from "./support.tsx";

/** [020-active-learning-cutover] T018 — ported from v4.0-legacy studio-slide-deck.test.ts (FR-ST-16). */

afterEach(cleanup);

describe("T018 Studio slide deck", () => {
  it("navigates slides, toggles notes, cites and downloads PPTX and PDF only", async () => {
    URL.createObjectURL = vi.fn(() => "blob:deck");
    URL.revokeObjectURL = vi.fn();
    const { api, fetchBlob } = artifactApi("slide_deck", slideDeck);
    const { onSelectCitation } = renderStudio(api);
    await openArtifact();

    expect(text("slide-deck-counter")).toBe("Slide 1 of 5");
    expect(text("slide-stage-title")).toBe("Slide 1 title");
    expect(screen.getByTestId("slide-speaker-notes").hidden).toBe(true);
    click("slide-notes-toggle");
    expect(screen.getByTestId("slide-speaker-notes").hidden).toBe(false);
    expect(text("slide-speaker-notes")).toContain("Notes of slide 1");
    click("slide-next");
    expect(text("slide-deck-counter")).toBe("Slide 2 of 5");
    click("slide-thumb-3");
    expect(text("slide-deck-counter")).toBe("Slide 3 of 5");
    expect(text("slide-stage")).toContain("99.95%");
    click("slide-citation");
    expect(onSelectCitation).toHaveBeenCalled();

    click("slide-export-pptx");
    click("slide-export-pdf");
    await waitFor(() => expect(fetchBlob).toHaveBeenCalledTimes(2));
    const route = `^/api/notebooks/${NB}/studio/artifacts/.+/export-slides$`;
    for (const [i, format] of ["pptx", "pdf"].entries()) {
      const [path, body] = fetchBlob.mock.calls[i] ?? [];
      expect(path).toMatch(new RegExp(route));
      expect(body).toEqual({ format });
    }
    expect(screen.queryByTestId("slide-export-google-slides")).toBeNull();
  });

  it("validates 5..20 slides and 2,000 code points, and offers Retry without export", async () => {
    const failed = summary("Failed", { plugin_type: "slide_deck", subtype: "default" });
    const { api, call } = fakeApi({
      listStudioArtifacts: () => ({ artifacts: [failed] }),
      createStudioArtifact: () => new Promise(() => undefined),
    });
    renderStudio(api);
    expect(await screen.findByRole("button", { name: /retry/i })).toBeDefined();
    expect(screen.queryByTestId("slide-export-pptx")).toBeNull();

    click("studio-tile-slide_deck");
    const count = screen.getByTestId<HTMLInputElement>("slide-deck-count-input");
    const generate = screen.getByTestId<HTMLButtonElement>("slide-deck-generate");
    expect(count.value).toBe("10");
    fireEvent.change(count, { target: { value: "21" } });
    expect(generate.disabled).toBe(true);
    fireEvent.change(count, { target: { value: "8" } });
    fireEvent.change(screen.getByTestId("slide-deck-focus-prompt"), {
      target: { value: "x".repeat(2001) },
    });
    expect(generate.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("slide-deck-focus-prompt"), {
      target: { value: "Reliability" },
    });
    expect(generate.disabled).toBe(false);
    fireEvent.click(generate);
    await waitFor(() =>
      expect(call.mock.calls.find(([n]) => n === "createStudioArtifact")?.[1]).toMatchObject({
        body: {
          plugin_type: "slide_deck",
          slide_count: 8,
          focus_prompt: "Reliability",
          active_source_ids: [SRC_A],
        },
      }),
    );
  });
});
