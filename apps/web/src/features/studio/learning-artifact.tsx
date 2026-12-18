"use client";

import { useState, type ReactElement } from "react";
import {
  StudioFlashcardsPayloadSchema,
  StudioLearningOverviewPayloadSchema,
  StudioQuizPayloadSchema,
  type HydratedCitationDto,
  type StudioArtifactDto,
  type VisibleChatMessageDto,
} from "@everlast-lm/contracts";
import { useToast } from "../../components/toast.tsx";
import { ApiError } from "../../lib/api/errors.ts";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import { hydrateEvidence } from "./evidence.tsx";
import { FlashcardsViewer } from "./flashcards-viewer.tsx";
import type { LearningActions } from "./learning-items.tsx";
import { LearningOverviewViewer } from "./learning-overview-viewer.tsx";
import { QuizViewer } from "./quiz-viewer.tsx";
import { Unavailable } from "./structured-artifact.tsx";
import { useLearningProgress } from "./use-learning-progress.ts";

/** A completed flashcard set, quiz or learning overview with its server actions (FR-ST-12..15). */

export type LearningKind = "flashcards" | "quiz" | "learning_overview";

const SELECT_FIRST = "Select the supporting sources of this item first.";

export function LearningArtifact({
  kind,
  notebookId,
  artifact,
  activeSourceIds,
  sourceTitles,
  onSelectCitation,
  onChatMessages,
  onDelete,
  onClose,
}: {
  kind: LearningKind;
  notebookId: string;
  artifact: StudioArtifactDto;
  activeSourceIds: readonly string[];
  sourceTitles: Readonly<Record<string, string>>;
  onSelectCitation: (citation: HydratedCitationDto) => void;
  onChatMessages: (messages: VisibleChatMessageDto[]) => void;
  onDelete: () => void;
  onClose: () => void;
}): ReactElement {
  const { api } = useSignedInSession();
  const toast = useToast();
  const progress = useLearningProgress(notebookId, artifact.id);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function explain(itemId: string, itemKind: "flashcard" | "quiz_question") {
    if (busy) return;
    if (activeSourceIds.length === 0) {
      setNotice(SELECT_FIRST);
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const result = await api.call("explainLearningItem", {
        params: { notebookId, artifactId: artifact.id },
        body: { item_id: itemId, item_kind: itemKind, active_source_ids: [...activeSourceIds] },
      });
      onChatMessages(result.messages);
    } catch (err) {
      if (err instanceof ApiError && err.code === "SupportingSourcesRequired") {
        setNotice(err.message);
      } else {
        toast(messageOf(err));
      }
    } finally {
      setBusy(false);
    }
  }

  const actions: LearningActions = {
    ...progress,
    explain: (itemId, itemKind) => void explain(itemId, itemKind),
    cite: (citation) => onSelectCitation(hydrateEvidence(citation, sourceTitles)),
  };
  const chrome = { title: artifact.title, onDelete, onClose };
  const unavailable = (
    <Unavailable
      artifact={artifact}
      message="This learning material is not available."
      onDelete={onDelete}
      onClose={onClose}
    />
  );

  const viewer = () => {
    if (kind === "flashcards") {
      const payload = StudioFlashcardsPayloadSchema.safeParse(artifact.payload_json);
      if (!payload.success) return unavailable;
      return <FlashcardsViewer {...chrome} payload={payload.data} actions={actions} />;
    }
    if (kind === "quiz") {
      const payload = StudioQuizPayloadSchema.safeParse(artifact.payload_json);
      if (!payload.success) return unavailable;
      return <QuizViewer {...chrome} payload={payload.data} actions={actions} />;
    }
    const payload = StudioLearningOverviewPayloadSchema.safeParse(artifact.payload_json);
    if (!payload.success) return unavailable;
    return (
      <LearningOverviewViewer
        {...chrome}
        payload={payload.data}
        sourceTitles={sourceTitles}
        actions={actions}
      />
    );
  };

  return (
    <>
      {busy ? <p role="status">Asking in chat…</p> : null}
      {notice ? (
        <p role="alert" data-testid="select-sources-prompt">
          {notice}
        </p>
      ) : null}
      {viewer()}
    </>
  );
}
