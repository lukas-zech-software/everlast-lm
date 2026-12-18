import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  artifactApi,
  choiceQuestion,
  cite,
  itemState,
  progress,
  QUESTION_1,
  QUESTION_2,
  quiz,
} from "./studio-learning-fixtures.ts";
import { click, openArtifact, renderStudio, text } from "./studio-learning-support.tsx";

/** [020-active-learning-cutover] T011 — ported from v4.0-legacy studio-quiz.test.ts (FR-ST-14, FR-ST-15). */

afterEach(cleanup);

const verdict = (question_id: string, correct: boolean) => ({
  question_id,
  correct,
  outcome: correct ? "mastered" : "needs_review",
  grading_mode: "deterministic",
  elapsed_ms: 1,
  explanation: choiceQuestion.explanation,
  citations: [cite],
  ...progress({
    [QUESTION_1]: itemState("mastered"),
    ...(correct ? {} : { [QUESTION_2]: itemState("needs_review") }),
  }),
});

describe("T011 Studio quiz", () => {
  it("shows the hint, grades both formats, scores and reviews the missed question", async () => {
    const { api, call } = artifactApi("quiz", quiz, {
      gradeQuizAnswer: (options) => {
        const { question_id } = options.body as { question_id: string };
        return verdict(question_id, question_id === QUESTION_1);
      },
    });
    renderStudio(api);
    await openArtifact();

    click("quiz-hint-btn");
    expect(text("quiz-hint-text")).toContain("European region");
    click("quiz-submit-btn");
    expect(text("quiz-error")).toContain("Select an option");
    fireEvent.click(screen.getByRole("radio", { name: "europe-west4" }));
    click("quiz-submit-btn");
    await waitFor(() => expect(text("quiz-feedback")).toContain("Right!"));

    click("quiz-next-btn");
    fireEvent.change(screen.getByTestId("quiz-text-answer"), { target: { value: " 5 MB " } });
    click("quiz-submit-btn");
    await waitFor(() => expect(text("quiz-feedback")).toContain("Not quite"));
    expect(call.mock.calls.filter(([n]) => n === "gradeQuizAnswer").at(-1)?.[1]).toMatchObject({
      body: { question_id: QUESTION_2, answer: "5 MB" },
    });

    click("quiz-finish-btn");
    expect(text("quiz-summary-score")).toContain("1 / 2");
    click("quiz-review-missed");
    expect(text("quiz-counter")).toBe("Question 1 of 1");
    expect(text("quiz-question-prompt")).toContain("maximum payload size");
  });
});
