import type {
  FlashcardItem,
  QuizQuestion,
  StudioEvidenceRef,
  StudioExplainRequest,
  StudioFlashcardsPayload,
  StudioLearningOverviewPayload,
  StudioQuizPayload,
} from "@everlast-lm/contracts";

/**
 * [020-active-learning-cutover] T007 — resolves the learning item of an Explain request from the stored artifact
 * only and words its chat prompt (FR-ST-13, FR-ST-14, NFR-EVAL-04; ported from v4.0-legacy). Client-supplied card
 * or question text is never used.
 */

export type LearningItem =
  { kind: "flashcard"; item: FlashcardItem } | { kind: "quiz_question"; item: QuizQuestion };

type LearningPayload = StudioFlashcardsPayload | StudioQuizPayload | StudioLearningOverviewPayload;

const flashcards = (items: FlashcardItem[]): LearningItem[] =>
  items.map((item) => ({ kind: "flashcard", item }));
const questions = (items: QuizQuestion[]): LearningItem[] =>
  items.map((item) => ({ kind: "quiz_question", item }));

/** Flashcard and quiz payloads hold one kind; learning overview modules hold both. */
function learningItems(payload: LearningPayload): LearningItem[] {
  if ("cards" in payload) return flashcards(payload.cards);
  if ("questions" in payload) return questions(payload.questions);
  return payload.modules.flatMap((module) => [
    ...flashcards(module.flashcards),
    ...questions(module.checkpoint_quiz),
  ]);
}

export function findLearningItem(
  payload: unknown,
  itemId: string,
  kind?: StudioExplainRequest["item_kind"],
): LearningItem | undefined {
  return learningItems(payload as LearningPayload).find(
    (entry) => entry.item.id === itemId && (!kind || entry.kind === kind),
  );
}

export const itemCitations = (target: LearningItem): StudioEvidenceRef[] => target.item.citations;

export function explainPrompt(target: LearningItem): string {
  return target.kind === "flashcard"
    ? `Explain the flashcard concept "${target.item.front_text}" and its answer ("${target.item.back_text}") in detail using only the selected sources, with inline citations.`
    : `Explain the quiz question "${target.item.prompt}" and the grounded reasoning behind "${target.item.explanation}" using only the selected sources, with inline citations.`;
}
