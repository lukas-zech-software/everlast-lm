"use client";

import { useState, type ReactElement } from "react";
import type { GradeQuizQuestionResponse, StudioQuizPayload } from "@everlast-lm/contracts";
import {
  countStates,
  ProgressToolbar,
  QuizQuestionCard,
  type LearningActions,
} from "./learning-items.tsx";
import { ViewerFrame, type ViewerChrome } from "./viewer-frame.tsx";
import styles from "./learning.module.css";

/** Question by question, then a score; missed questions can be practised again (FR-ST-14, FR-ST-15). */
export function QuizViewer({
  payload,
  actions,
  ...chrome
}: ViewerChrome & {
  payload: StudioQuizPayload;
  actions: LearningActions;
}): ReactElement {
  const [round, setRound] = useState<{ ids: string[] | null; number: number }>({
    ids: null,
    number: 0,
  });
  const [index, setIndex] = useState(0);
  const [summary, setSummary] = useState(false);
  const [grades, setGrades] = useState<Record<string, GradeQuizQuestionResponse>>({});
  const questions = round.ids
    ? payload.questions.filter((q) => round.ids?.includes(q.id))
    : payload.questions;
  const question = questions[Math.min(index, questions.length - 1)];
  const itemIds = payload.questions.map((q) => q.id);
  const missed = countStates(itemIds, actions.states, "needs_review");
  const correct = questions.filter((q) => grades[q.id]?.correct).length;

  const restart = (ids: string[] | null) => {
    setRound({ ids, number: round.number + 1 });
    setIndex(0);
    setSummary(false);
    setGrades({});
  };
  const reviewMissed = () =>
    restart(itemIds.filter((id) => actions.states[id]?.status === "needs_review"));

  return (
    <ViewerFrame {...chrome} testId="studio-quiz-viewer">
      <ProgressToolbar
        prefix="quiz"
        itemIds={itemIds}
        states={actions.states}
        counter={
          summary
            ? `Summary (${questions.length} questions)`
            : `Question ${index + 1} of ${questions.length}`
        }
        reviewing={round.ids !== null}
        onReviewMissed={reviewMissed}
        onPracticeAll={() => restart(null)}
        onReset={async () => {
          await actions.reset();
          restart(null);
        }}
      />
      {payload.insufficient_evidence_note ? <p>{payload.insufficient_evidence_note}</p> : null}
      {summary ? (
        <div data-testid="quiz-summary">
          <h4 data-testid="quiz-summary-score">
            Score: {correct} / {questions.length} ({Math.round((correct / questions.length) * 100)}
            %)
          </h4>
          <div className={styles.toolbar}>
            <button
              type="button"
              data-testid="quiz-summary-review-missed"
              disabled={missed === 0}
              onClick={reviewMissed}
            >
              Review {missed} missed questions
            </button>
            <button type="button" data-testid="quiz-retake" onClick={() => restart(null)}>
              Retake quiz
            </button>
          </div>
        </div>
      ) : null}
      {!summary && question ? (
        <>
          <QuizQuestionCard
            key={`${round.number}-${question.id}`}
            question={question}
            actions={actions}
            graded={grades[question.id]}
            onGraded={(result) => setGrades((all) => ({ ...all, [question.id]: result }))}
          />
          {grades[question.id] && index < questions.length - 1 ? (
            <button type="button" data-testid="quiz-next-btn" onClick={() => setIndex(index + 1)}>
              Next question →
            </button>
          ) : null}
          {grades[question.id] && index >= questions.length - 1 ? (
            <button type="button" data-testid="quiz-finish-btn" onClick={() => setSummary(true)}>
              View score
            </button>
          ) : null}
        </>
      ) : null}
    </ViewerFrame>
  );
}
