"use client";

import { useState, type ReactElement } from "react";
import type {
  GradeQuizQuestionResponse,
  StudioLearningOverviewPayload,
  StudioEvidenceRef,
} from "@everlast-lm/contracts";
import { CitationBadges } from "../chat/citation-badges.tsx";
import { hydrateEvidence } from "./evidence.tsx";
import {
  Flashcard,
  ProgressToolbar,
  QuizQuestionCard,
  type LearningActions,
} from "./learning-items.tsx";
import { Markdown } from "./markdown.tsx";
import { SafeSvg } from "./safe-svg.tsx";
import { ViewerFrame, type ViewerChrome } from "./viewer-frame.tsx";
import styles from "./learning.module.css";

/** Modules with narrative, diagram, flashcards and checkpoint questions (FR-ST-12, FR-ST-15). */

type OverviewModule = StudioLearningOverviewPayload["modules"][number];

function ModuleSection({
  module,
  citations,
  sourceTitles,
  actions,
  only,
}: {
  module: OverviewModule;
  citations: readonly StudioEvidenceRef[];
  sourceTitles: Readonly<Record<string, string>>;
  actions: LearningActions;
  only: readonly string[] | null;
}): ReactElement | null {
  const [grades, setGrades] = useState<Record<string, GradeQuizQuestionResponse>>({});
  const shown = <T extends { id: string }>(items: readonly T[]) =>
    only ? items.filter((item) => only.includes(item.id)) : items;
  const cards = shown(module.flashcards);
  const questions = shown(module.checkpoint_quiz);
  if (only && cards.length === 0 && questions.length === 0) return null;
  const inline = (text: string) => (
    <CitationBadges
      content={text.replaceAll(/\[(\d+)\]/g, "[[$1]]")}
      citations={citations.map((c) => hydrateEvidence(c, sourceTitles))}
      onSelectCitation={(selected) => {
        const found = citations.find((c) => c.badge_number === selected.badge_number);
        if (found) actions.cite(found);
      }}
    />
  );
  return (
    <section className={styles.module} data-testid="overview-module">
      <h4>{module.title}</h4>
      <Markdown content={module.summary_md} inline={inline} />
      <div className={styles.diagram} data-testid="overview-diagram">
        <SafeSvg svg={module.diagram_svg} />
      </div>
      {cards.map((card) => (
        <Flashcard key={card.id} card={card} testId="overview-flashcard" actions={actions} />
      ))}
      {questions.length > 0 ? (
        <div data-testid="overview-checkpoint-quiz">
          {questions.map((question) => (
            <QuizQuestionCard
              key={question.id}
              question={question}
              actions={actions}
              graded={grades[question.id]}
              onGraded={(result) => setGrades((all) => ({ ...all, [question.id]: result }))}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function LearningOverviewViewer({
  payload,
  sourceTitles,
  actions,
  ...chrome
}: ViewerChrome & {
  payload: StudioLearningOverviewPayload;
  sourceTitles: Readonly<Record<string, string>>;
  actions: LearningActions;
}): ReactElement {
  const [review, setReview] = useState<{ ids: string[] | null; number: number }>({
    ids: null,
    number: 0,
  });
  const itemIds = payload.modules.flatMap((m) => [
    ...m.flashcards.map((c) => c.id),
    ...m.checkpoint_quiz.map((q) => q.id),
  ]);
  const restart = (ids: string[] | null) => setReview({ ids, number: review.number + 1 });
  return (
    <ViewerFrame {...chrome} testId="studio-learning-overview-viewer">
      <ProgressToolbar
        prefix="overview"
        itemIds={itemIds}
        states={actions.states}
        reviewing={review.ids !== null}
        onReviewMissed={() =>
          restart(itemIds.filter((id) => actions.states[id]?.status === "needs_review"))
        }
        onPracticeAll={() => restart(null)}
        onReset={async () => {
          await actions.reset();
          restart(null);
        }}
      />
      {payload.insufficient_evidence_note ? <p>{payload.insufficient_evidence_note}</p> : null}
      {payload.modules.map((module) => (
        <ModuleSection
          key={`${review.number}-${module.id}`}
          module={module}
          citations={payload.citations}
          sourceTitles={sourceTitles}
          actions={actions}
          only={review.ids}
        />
      ))}
    </ViewerFrame>
  );
}
