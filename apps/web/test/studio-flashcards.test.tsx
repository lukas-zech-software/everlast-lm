import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api/errors.ts";
import {
  artifactApi,
  CARD_1,
  CARD_2,
  flashcards,
  itemState,
  progress,
} from "./studio-learning-fixtures.ts";
import { click, openArtifact, renderStudio, text } from "./studio-learning-support.tsx";
import { fakeApi } from "./support.tsx";
import { SRC_A } from "./studio-fixtures.ts";

/** [020-active-learning-cutover] T007 — ported from v4.0-legacy studio-flashcards.test.ts (FR-ST-13, FR-ST-15). */

afterEach(cleanup);

interface Call {
  body: Record<string, unknown>;
}

describe("T007 Studio flashcards", () => {
  it("flips, records progress, filters missed cards and resets", async () => {
    const stored = { [CARD_1]: itemState("mastered"), [CARD_2]: itemState("needs_review") };
    const { api, call } = artifactApi("flashcards", flashcards, {
      getLearningProgress: () => progress(stored),
      recordLearningProgress: () => progress({ ...stored, [CARD_2]: itemState("mastered") }),
      resetLearningProgress: () => progress(),
    });
    renderStudio(api);
    await openArtifact();

    await waitFor(() => expect(text("flashcards-mastery")).toBe("1/2 mastered"));
    const stage = screen.getByTestId("flashcard-stage");
    expect(stage.getAttribute("data-side")).toBe("front");
    fireEvent.click(stage);
    expect(stage.getAttribute("data-side")).toBe("back");
    fireEvent.keyDown(stage, { key: " " });
    expect(stage.getAttribute("data-side")).toBe("front");

    click("flashcards-review-missed");
    expect(text("flashcards-counter")).toBe("Card 1 of 1");
    expect(text("flashcard-front-text")).toBe("Card 2 front");
    click("flashcard-stage");
    click("flashcard-got-it");
    await waitFor(() => expect(text("flashcards-mastery")).toBe("2/2 mastered"));
    expect(call.mock.calls.find(([n]) => n === "recordLearningProgress")?.[1]).toMatchObject({
      body: { item_id: CARD_2, outcome: "mastered" },
    });
    expect(screen.getByTestId<HTMLButtonElement>("flashcards-review-missed").disabled).toBe(true);
    expect(screen.getByTestId("flashcards-practice-all")).toBeDefined();

    click("flashcards-reset-progress");
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(text("flashcards-mastery")).toBe("0/2 mastered"));
  });

  it("explains a card in chat and names missing supporting sources", async () => {
    let refuse = false;
    const messages = [{ id: "m" }];
    const { api, call } = artifactApi("flashcards", flashcards, {
      explainLearningItem: () => {
        if (refuse) {
          throw new ApiError(
            409,
            "SupportingSourcesRequired",
            "Select all supporting sources.",
            "r1",
          );
        }
        return { messages };
      },
    });
    const { onChatMessages, onSelectCitation } = renderStudio(api);
    await openArtifact();
    click("flashcard-stage");
    click("flashcard-citation-badge");
    expect(onSelectCitation).toHaveBeenCalledWith(expect.objectContaining({ source_id: SRC_A }));
    click("flashcard-explain");
    await waitFor(() => expect(onChatMessages).toHaveBeenCalledWith(messages));
    expect(call.mock.calls.find(([n]) => n === "explainLearningItem")?.[1]).toMatchObject({
      body: { item_id: CARD_1, item_kind: "flashcard", active_source_ids: [SRC_A] },
    });

    refuse = true;
    click("flashcard-explain");
    await waitFor(() =>
      expect(text("select-sources-prompt")).toBe("Select all supporting sources."),
    );
    expect(onChatMessages).toHaveBeenCalledTimes(1);
  });

  it("disables the tile on an empty scope and submits difficulty, count and focus", async () => {
    const { api, call } = fakeApi({ createStudioArtifact: () => new Promise(() => undefined) });
    renderStudio(api, []);
    expect(screen.getByTestId<HTMLButtonElement>("studio-tile-flashcards").disabled).toBe(true);
    cleanup();

    renderStudio(api);
    click("studio-tile-flashcards");
    fireEvent.change(screen.getByTestId("flashcards-difficulty-select"), {
      target: { value: "hard" },
    });
    fireEvent.change(screen.getByTestId("flashcards-count-select"), {
      target: { value: "fewer" },
    });
    fireEvent.change(screen.getByTestId("flashcards-focus-prompt"), {
      target: { value: "x".repeat(1001) },
    });
    expect(screen.getByTestId<HTMLButtonElement>("flashcards-generate").disabled).toBe(true);
    fireEvent.change(screen.getByTestId("flashcards-focus-prompt"), {
      target: { value: "Quotas" },
    });
    click("flashcards-generate");
    await waitFor(() => {
      const create = call.mock.calls.find(([n]) => n === "createStudioArtifact")?.[1] as
        Call | undefined;
      expect(create?.body).toMatchObject({
        plugin_type: "flashcards",
        subtype: "default",
        difficulty: "hard",
        card_count: "fewer",
        focus_prompt: "Quotas",
        active_source_ids: [SRC_A],
      });
    });
  });
});
