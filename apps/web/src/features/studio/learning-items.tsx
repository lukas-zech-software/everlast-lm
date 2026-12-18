"use client";

import { useState, type ReactElement } from "react";
import {
  countCodePoints,
  QUIZ_SHORT_ANSWER_MAX,
  type FlashcardItem,
  type GradeQuizQuestionResponse,
  type LearningItemOutcome,
  type LearningProgressDto,
  type QuizQuestion,
  type StudioEvidenceRef,
} from "@everlast-lm/contracts";
import { ConfirmDialog } from "../../components/confirm-dialog.tsx";
import { messageOf } from "../../lib/errors/messages.ts";
import { EvidenceBadges } from "./evidence.tsx";
import styles from "./learning.module.css";

/** Flashcard, quiz question and progress toolbar shared by the three learning viewers (FR-ST-12..15). */

export type ItemStates = LearningProgressDto["item_states_json"];

export interface LearningActions {
  states: ItemStates;
  record: (itemId: string, outcome: LearningItemOutcome) => Promise<void>;
  grade: (questionId: string, answer: string | string[]) => Promise<GradeQuizQuestionResponse>;
  reset: () => Promise<void>;
  explain: (itemId: string, kind: "flashcard" | "quiz_question") => void;
  cite: (citation: StudioEvidenceRef) => void;
}

export const countStates = (ids: readonly string[], states: ItemStates, status: string): number =>
  ids.filter((id) => states[id]?.status === status).length;

export function ProgressToolbar({
  prefix,
  itemIds,
  states,
  counter,
  reviewing,
  onReviewMissed,
  onPracticeAll,
  onReset,
}: {
  prefix: "flashcards" | "quiz" | "overview";
  itemIds: readonly string[];
  states: ItemStates;
  counter?: string;
  reviewing: boolean;
  onReviewMissed: () => void;
  onPracticeAll: () => void;
  onReset: () => Promise<void>;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const mastered = countStates(itemIds, states, "mastered");
  const missed = countStates(itemIds, states, "needs_review");
  return (
    <div className={styles.toolbar}>
      <span data-testid={`${prefix}-mastery`}>
        {mastered}/{itemIds.length} mastered
      </span>
      {counter === undefined ? null : <span data-testid={`${prefix}-counter`}>{counter}</span>}
      <button
        type="button"
        data-testid={`${prefix}-review-missed`}
        disabled={missed === 0}
        onClick={onReviewMissed}
      >
        Review missed ({missed})
      </button>
      {reviewing || missed === 0 ? (
        <button type="button" data-testid={`${prefix}-practice-all`} onClick={onPracticeAll}>
          Practice all again
        </button>
      ) : null}
      <button
        type="button"
        data-testid={`${prefix}-reset-progress`}
        onClick={() => setConfirming(true)}
      >
        Reset progress
      </button>
      {confirming ? (
        <ConfirmDialog
          title="Reset progress"
          message="Forget which items you have mastered? This cannot be undone."
          confirmLabel="Reset"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void onReset();
          }}
        />
      ) : null}
    </div>
  );
}

export function Flashcard({
  card,
  testId,
  actions,
  onRated,
}: {
  card: FlashcardItem;
  testId: "flashcard-stage" | "overview-flashcard";
  actions: LearningActions;
  onRated?: (outcome: LearningItemOutcome) => void;
}): ReactElement {
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState(false);
  const flip = () => setSide((current) => (current === "front" ? "back" : "front"));

  async function rate(outcome: LearningItemOutcome) {
    if (busy) return;
    setBusy(true);
    try {
      await actions.record(card.id, outcome);
      setSide("front");
      onRated?.(outcome);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.card}
      data-testid={testId}
      data-side={side}
      role="button"
      tabIndex={0}
      aria-label="Flip flashcard"
      onClick={flip}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        flip();
      }}
    >
      {side === "front" ? (
        <p data-testid="flashcard-front-text">{card.front_text}</p>
      ) : (
        <div onClick={(event) => event.stopPropagation()}>
          <p data-testid="flashcard-back-text" onClick={flip}>
            {card.back_text}
          </p>
          <EvidenceBadges
            citations={card.citations}
            testId="flashcard-citation-badge"
            onSelect={actions.cite}
          />
          <div className={styles.toolbar}>
            <button
              type="button"
              data-testid="flashcard-got-it"
              disabled={busy}
              onClick={() => void rate("mastered")}
            >
              Got it
            </button>
            <button
              type="button"
              data-testid="flashcard-needs-review"
              disabled={busy}
              onClick={() => void rate("needs_review")}
            >
              Needs review
            </button>
            <button
              type="button"
              data-testid="flashcard-explain"
              onClick={() => actions.explain(card.id, "flashcard")}
            >
              Explain
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ChoiceInputs({
  question,
  chosen,
  disabled,
  onChange,
}: {
  question: QuizQuestion;
  chosen: readonly string[];
  disabled: boolean;
  onChange: (chosen: string[]) => void;
}): ReactElement {
  const multiple = question.type === "multiple_select";
  const toggle = (id: string, checked: boolean) => {
    if (!multiple) {
      onChange([id]);
      return;
    }
    onChange(checked ? [...chosen, id] : chosen.filter((other) => other !== id));
  };
  return (
    <div className={styles.options}>
      {question.options?.map((option) => (
        <label key={option.id}>
          <input
            type={multiple ? "checkbox" : "radio"}
            name={`quiz-${question.id}`}
            data-option-id={option.id}
            checked={chosen.includes(option.id)}
            disabled={disabled}
            onChange={(event) => toggle(option.id, event.target.checked)}
          />{" "}
          {option.text}
        </label>
      ))}
    </div>
  );
}

/** The typed or chosen answer, or why it cannot be checked yet. */
function readAnswer(
  question: QuizQuestion,
  chosen: readonly string[],
  text: string,
): { answer: string | string[] } | { problem: string } {
  if (question.options && question.type === "multiple_choice") {
    return chosen[0] ? { answer: chosen[0] } : { problem: "Select an option before checking." };
  }
  if (question.options && question.type === "multiple_select") {
    return chosen.length > 0
      ? { answer: [...chosen] }
      : { problem: "Select at least one option before checking." };
  }
  const length = countCodePoints(text.trim());
  return length >= 1 && length <= QUIZ_SHORT_ANSWER_MAX
    ? { answer: text.trim() }
    : { problem: `Answer must be 1 to ${QUIZ_SHORT_ANSWER_MAX} characters.` };
}

export function QuizQuestionCard({
  question,
  actions,
  graded,
  onGraded,
}: {
  question: QuizQuestion;
  actions: LearningActions;
  graded: GradeQuizQuestionResponse | undefined;
  onGraded: (result: GradeQuizQuestionResponse) => void;
}): ReactElement {
  const [chosen, setChosen] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [hint, setHint] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = graded !== undefined;

  async function check() {
    if (busy || done) return;
    const read = readAnswer(question, chosen, text);
    if ("problem" in read) {
      setProblem(read.problem);
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      onGraded(await actions.grade(question.id, read.answer));
    } catch (err) {
      setProblem(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.question}
      data-testid="quiz-question-card"
      data-question-type={question.type}
    >
      <span className={styles.kind}>{question.type.replaceAll("_", " ")}</span>
      <p data-testid="quiz-question-prompt">{question.prompt}</p>
      {question.hint && !done ? (
        <>
          <button type="button" data-testid="quiz-hint-btn" onClick={() => setHint(!hint)}>
            {hint ? "Hide hint" : "Hint"}
          </button>
          {hint ? <p data-testid="quiz-hint-text">{question.hint}</p> : null}
        </>
      ) : null}
      {question.options ? (
        <ChoiceInputs question={question} chosen={chosen} disabled={done} onChange={setChosen} />
      ) : (
        <label>
          Your answer
          <textarea
            data-testid="quiz-text-answer"
            rows={3}
            value={text}
            disabled={done}
            onChange={(event) => setText(event.target.value)}
          />
          <span>
            {countCodePoints(text.trim())} / {QUIZ_SHORT_ANSWER_MAX}
          </span>
        </label>
      )}
      {problem ? (
        <p role="alert" data-testid="quiz-error">
          {problem}
        </p>
      ) : null}
      <button
        type="button"
        data-testid="quiz-submit-btn"
        disabled={done || busy}
        onClick={() => void check()}
      >
        Check
      </button>
      {graded ? (
        <div data-testid="quiz-feedback" role="status">
          <strong>{graded.correct ? "Right!" : "Not quite"}</strong>
          <p>{graded.explanation}</p>
          <EvidenceBadges
            citations={graded.citations}
            testId="quiz-citation-badge"
            onSelect={actions.cite}
          />
          <button
            type="button"
            data-testid="quiz-explain-btn"
            onClick={() => actions.explain(question.id, "quiz_question")}
          >
            Explain
          </button>
        </div>
      ) : null}
    </div>
  );
}
