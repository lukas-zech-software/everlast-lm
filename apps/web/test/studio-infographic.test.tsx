import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { artifactApi, diagram, infographic } from "./studio-learning-fixtures.ts";
import { click, openArtifact, renderStudio, text } from "./studio-learning-support.tsx";
import { fakeApi } from "./support.tsx";

/** [020-active-learning-cutover] T022 — ported from v4.0-legacy studio-infographic.test.ts (FR-ST-17, D9). */

afterEach(cleanup);

describe("T022 Studio infographic", () => {
  it("renders safe SVG, zooms, cites and requests both export scenes", async () => {
    URL.createObjectURL = vi.fn(() => "blob:info");
    URL.revokeObjectURL = vi.fn();
    const { api, call } = artifactApi("infographic", infographic, {
      exportInfographic: () => ({
        format: "svg",
        svg: diagram,
        width: 200,
        height: 100,
        scale: 1,
        filename: "incident.svg",
      }),
    });
    const { onSelectCitation } = renderStudio(api);
    await openArtifact();

    const canvas = screen.getByTestId("infographic-canvas");
    expect(canvas.querySelector("svg text")?.textContent).toBe("Detection");
    expect(canvas.querySelector("script")).toBeNull();
    expect(text("infographic-ai-label")).toContain("AI-generated");
    expect(text("infographic-zoom-value")).toBe("100%");
    click("infographic-zoom-in");
    expect(text("infographic-zoom-value")).toBe("120%");
    click("infographic-zoom-out");
    click("infographic-zoom-in");
    click("infographic-zoom-reset");
    expect(text("infographic-zoom-value")).toBe("100%");
    click("infographic-citation");
    expect(onSelectCitation).toHaveBeenCalled();

    click("infographic-export-svg");
    click("infographic-export-png");
    await waitFor(() =>
      expect(
        call.mock.calls
          .filter(([n]) => n === "exportInfographic")
          .map(([, options]) => (options.body as { format: string }).format),
      ).toEqual(["svg", "png"]),
    );
  });

  it("offers the five styles and rejects a focus over 1,000 code points without truncating", () => {
    const { api } = fakeApi({});
    renderStudio(api);
    click("studio-tile-infographic");
    const style = screen.getByTestId<HTMLSelectElement>("infographic-style-select");
    expect(style.value).toBe("auto");
    expect(style.options).toHaveLength(5);
    const focus = screen.getByTestId<HTMLTextAreaElement>("infographic-focus-prompt");
    fireEvent.change(focus, { target: { value: "x".repeat(1001) } });
    expect(focus.value).toHaveLength(1001);
    expect(screen.getByTestId<HTMLButtonElement>("infographic-generate").disabled).toBe(true);
  });
});
