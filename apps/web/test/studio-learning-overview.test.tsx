import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { artifactApi, itemState, overview, progress } from "./studio-learning-fixtures.ts";
import { click, openArtifact, renderStudio, text } from "./studio-learning-support.tsx";

/** [020-active-learning-cutover] T024 — ported from v4.0-legacy studio-learning-overview.test.ts (FR-ST-12). */

afterEach(cleanup);

describe("T024 Studio learning overview", () => {
  it("renders modules with citations, the diagram, cards and checkpoint questions", async () => {
    const first = overview.modules[0]!;
    const cardId = first.flashcards[0]!.id;
    const { api } = artifactApi("learning_overview", overview, {
      recordLearningProgress: () => progress({ [cardId]: itemState("needs_review") }),
    });
    const { onSelectCitation } = renderStudio(api);
    await openArtifact();

    expect(screen.getAllByTestId("overview-module")).toHaveLength(3);
    const viewer = screen.getByTestId("studio-learning-overview-viewer");
    expect(viewer.querySelector("[data-testid=overview-diagram] svg rect")).not.toBeNull();
    expect(screen.getAllByTestId("overview-checkpoint-quiz")).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: /citation/i })[0]!);
    expect(onSelectCitation).toHaveBeenCalled();

    const card = screen.getAllByTestId("overview-flashcard")[0]!;
    fireEvent.click(card);
    expect(card.getAttribute("data-side")).toBe("back");
    click("flashcard-needs-review");
    await waitFor(() => expect(text("overview-mastery")).toBe("0/6 mastered"));
    await waitFor(() =>
      expect(screen.getByTestId<HTMLButtonElement>("overview-review-missed").disabled).toBe(false),
    );
    click("overview-review-missed");
    expect(screen.getAllByTestId("overview-module")).toHaveLength(1);
    click("overview-practice-all");
    expect(screen.getAllByTestId("overview-module")).toHaveLength(3);
  });
});
