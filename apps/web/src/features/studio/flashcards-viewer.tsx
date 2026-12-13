"use client";

import { useState, type ReactElement } from "react";
import type { StudioFlashcardsPayload } from "@everlast-lm/contracts";
import {
  countStates,
  Flashcard,
  ProgressToolbar,
  type LearningActions,
} from "./learning-items.tsx";
import { ViewerFrame, type ViewerChrome } from "./viewer-frame.tsx";
import styles from "./learning.module.css";

/** One card at a time with flip, self-assessment and a "Review missed" round (FR-ST-13, FR-ST-15). */
export function FlashcardsViewer({
  payload,
  actions,
  ...chrome
}: ViewerChrome & {
  payload: StudioFlashcardsPayload;
  actions: LearningActions;
}): ReactElement {
  const [deck, setDeck] = useState<string[] | null>(null);
  const [index, setIndex] = useState(0);
  // The review round keeps the cards missed when it started; rated cards stay in it.
  const cards = deck ? payload.cards.filter((card) => deck.includes(card.id)) : payload.cards;
  const card = cards[Math.min(index, cards.length - 1)];
  const itemIds = payload.cards.map((c) => c.id);

  const restart = (next: string[] | null) => {
    setDeck(next);
    setIndex(0);
  };
  const reviewMissed = () =>
    restart(itemIds.filter((id) => actions.states[id]?.status === "needs_review"));

  return (
    <ViewerFrame {...chrome} testId="studio-flashcards-viewer">
      <ProgressToolbar
        prefix="flashcards"
        itemIds={itemIds}
        states={actions.states}
        counter={`Card ${card ? cards.indexOf(card) + 1 : 0} of ${cards.length}`}
        reviewing={deck !== null}
        onReviewMissed={reviewMissed}
        onPracticeAll={() => restart(null)}
        onReset={async () => {
          await actions.reset();
          restart(null);
        }}
      />
      {payload.insufficient_evidence_note ? <p>{payload.insufficient_evidence_note}</p> : null}
      {deck && countStates(deck, actions.states, "needs_review") === 0 ? (
        <p role="status">All missed cards are mastered.</p>
      ) : null}
      {card ? (
        <Flashcard
          key={card.id}
          card={card}
          testId="flashcard-stage"
          actions={actions}
          onRated={() => setIndex((i) => Math.min(i + 1, cards.length - 1))}
        />
      ) : null}
      <div className={styles.toolbar}>
        <button
          type="button"
          data-testid="flashcard-prev"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
        >
          ← Prev
        </button>
        <button
          type="button"
          data-testid="flashcard-next"
          disabled={index >= cards.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          Next →
        </button>
      </div>
    </ViewerFrame>
  );
}
