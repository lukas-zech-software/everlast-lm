"use client";

import { useCallback, useEffect, useState } from "react";
import type { GradeQuizQuestionResponse, LearningItemOutcome } from "@everlast-lm/contracts";
import { useToast } from "../../components/toast.tsx";
import { useSignedInSession } from "../../lib/auth/use-signed-in.ts";
import { messageOf } from "../../lib/errors/messages.ts";
import type { ItemStates, LearningActions } from "./learning-items.tsx";

/** The signed-in user's stored progress on one artifact; the server is the only store (FR-ST-15). */
export function useLearningProgress(
  notebookId: string,
  artifactId: string,
): Pick<LearningActions, "states" | "record" | "grade" | "reset"> {
  const { api } = useSignedInSession();
  const toast = useToast();
  const [states, setStates] = useState<ItemStates>({});

  useEffect(() => {
    let active = true;
    api
      .call("getLearningProgress", { params: { notebookId, artifactId } })
      .then(({ progress }) => active && setStates(progress.item_states_json))
      .catch((err: unknown) => toast(messageOf(err)));
    return () => {
      active = false;
    };
  }, [api, toast, notebookId, artifactId]);

  const record = useCallback(
    async (itemId: string, outcome: LearningItemOutcome) => {
      try {
        const { progress } = await api.call("recordLearningProgress", {
          params: { notebookId, artifactId },
          body: { item_id: itemId, outcome },
        });
        setStates(progress.item_states_json);
      } catch (err) {
        toast(messageOf(err));
        throw err;
      }
    },
    [api, toast, notebookId, artifactId],
  );

  /** Grading records the outcome itself; failures are shown next to the question. */
  const grade = useCallback(
    async (questionId: string, answer: string | string[]): Promise<GradeQuizQuestionResponse> => {
      const result = await api.call("gradeQuizAnswer", {
        params: { notebookId, artifactId },
        body: { question_id: questionId, answer },
      });
      setStates(result.progress.item_states_json);
      return result;
    },
    [api, notebookId, artifactId],
  );

  const reset = useCallback(async () => {
    try {
      const { progress } = await api.call("resetLearningProgress", {
        params: { notebookId, artifactId },
        body: { confirm: true },
      });
      setStates(progress.item_states_json);
    } catch (err) {
      toast(messageOf(err));
    }
  }, [api, toast, notebookId, artifactId]);

  return { states, record, grade, reset };
}
