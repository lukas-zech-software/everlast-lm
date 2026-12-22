import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { randomUUID } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  AppError,
  CurationError,
  StudioParamsError,
  verifyExplainSupportingSources,
  type EndpointResponse,
  type GradeQuizQuestionRequest,
  type GuestQuotaGate,
  type LearningProgressDto,
  type QuizQuestion,
  type RecordLearningProgressRequest,
  type StudioExplainRequest,
  type StudioLearningOverviewPayload,
  type StudioPluginType,
  type StudioQuizPayload,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  extractArtifactLearningItemIds,
  isUuid,
  PostgresLearningProgressRepository,
  touchNotebookContentModified,
  type Database,
  type Pool,
  type StudioArtifactRecord,
} from "@everlast-lm/db";
import { runWithGuestAiContext, type StructuredGenerator } from "@everlast-lm/cloud";
import { QUIZ_GRADER } from "../cloud/tokens.ts";
import { RequestValidationError } from "../common/error-envelope.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { explainPrompt, findLearningItem, itemCitations } from "./explain.ts";
import { GroundedTurnService } from "./grounded-turn.service.ts";
import { gradeQuizQuestion } from "./quiz-grader.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";
import { STUDIO_RUNTIME, type StudioCaller } from "./studio.service.ts";

/**
 * Quiz grading, per-user learning progress and item Explain (FR-ST-13, FR-ST-14, FR-ST-15;
 * [020-active-learning-cutover] T007, T011, T014).
 */

const LEARNING_KINDS: ReadonlySet<StudioPluginType> = new Set([
  "flashcards",
  "quiz",
  "learning_overview",
]);

const invalid = (field: string, message: string) =>
  new RequestValidationError([{ path: [field], message }]);

function quizQuestion(row: StudioArtifactRecord, id: string): QuizQuestion | undefined {
  const questions =
    row.plugin_type === "quiz"
      ? (row.payload_json as StudioQuizPayload).questions
      : (row.payload_json as StudioLearningOverviewPayload).modules.flatMap(
          (module) => module.checkpoint_quiz,
        );
  return questions.find((question) => question.id === id);
}

@Injectable()
export class LearningService {
  private readonly database: Database;
  private readonly pool: Pool;
  private readonly progress: PostgresLearningProgressRepository;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime,
    @Inject(QUIZ_GRADER) private readonly grader: StructuredGenerator | null,
    private readonly turns: GroundedTurnService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {
    this.database = connection.database;
    this.pool = connection.pool;
    this.progress = new PostgresLearningProgressRepository(connection.pool);
  }

  /** An owned artifact of a kind that carries learning items. */
  private async owned(caller: StudioCaller, artifactId: string) {
    const row = isUuid(artifactId)
      ? await this.runtime.repo.get(caller.notebookId, caller.userId, artifactId)
      : null;
    if (!row) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    if (!LEARNING_KINDS.has(row.plugin_type)) {
      throw new CurationError("ArtifactNotCompleted", "This artifact has no learning items");
    }
    return row;
  }

  /** Additionally `Completed` with all captured sources still current. */
  private async completed(caller: StudioCaller, artifactId: string) {
    const row = await this.owned(caller, artifactId);
    if (row.status !== "Completed" || row.payload_json === null) {
      throw new CurationError("ArtifactNotCompleted", "Only a Completed artifact supports this");
    }
    await this.runtime.access.verifySnapshot(
      caller.userId,
      caller.notebookId,
      row.source_revisions_snapshot,
    );
    return row;
  }

  private async record(
    caller: StudioCaller,
    artifactId: string,
    itemId: string,
    outcome: RecordLearningProgressRequest["outcome"],
  ): Promise<LearningProgressDto> {
    const progress = await this.progress.recordAttempt({
      userId: caller.userId,
      artifactId,
      notebookId: caller.notebookId,
      itemId,
      outcome,
    });
    await touchNotebookContentModified(this.database, caller.notebookId);
    return progress;
  }

  async getProgress(
    caller: StudioCaller,
    artifactId: string,
  ): Promise<EndpointResponse<"getLearningProgress">> {
    const row = await this.owned(caller, artifactId);
    const progress = (await this.progress.get(caller.userId, row.id)) ?? {
      user_id: caller.userId,
      artifact_id: row.id,
      notebook_id: caller.notebookId,
      item_states_json: {},
      updated_at: row.updated_at,
    };
    return { progress };
  }

  async recordProgress(
    caller: StudioCaller,
    artifactId: string,
    body: RecordLearningProgressRequest,
  ): Promise<EndpointResponse<"recordLearningProgress">> {
    const row = await this.completed(caller, artifactId);
    if (!extractArtifactLearningItemIds(row.plugin_type, row.payload_json).has(body.item_id)) {
      throw invalid("item_id", "This artifact has no such item.");
    }
    return { progress: await this.record(caller, row.id, body.item_id, body.outcome) };
  }

  async resetProgress(
    caller: StudioCaller,
    artifactId: string,
  ): Promise<EndpointResponse<"resetLearningProgress">> {
    const row = await this.owned(caller, artifactId);
    const progress = await this.progress.reset(caller.userId, row.id);
    await touchNotebookContentModified(this.database, caller.notebookId);
    return { progress };
  }

  async grade(
    caller: StudioCaller,
    artifactId: string,
    body: GradeQuizQuestionRequest,
  ): Promise<EndpointResponse<"gradeQuizAnswer">> {
    const row = await this.completed(caller, artifactId);
    if (row.plugin_type === "flashcards") {
      throw new CurationError("ArtifactNotCompleted", "Flashcards have no quiz questions");
    }
    const question = quizQuestion(row, body.question_id);
    if (!question) throw invalid("question_id", "This artifact has no such question.");
    const grader = this.grader;
    const guardedGrader: StructuredGenerator | undefined = grader
      ? {
          model: grader.model,
          location: grader.location,
          generateStructured: async (input) => {
            const reserved = this.guestQuota
              ? await this.guestQuota.reserveAiCall({
                  userId: caller.userId,
                  feature: "quiz_grading",
                  mode: "interactive",
                })
              : null;
            const reservation = reserved && reserved !== "exhausted" ? reserved : null;
            try {
              const ran = await runWithGuestAiContext(
                { maxOutputTokens: reservation?.maxOutputTokens },
                () => grader.generateStructured(input),
              );
              if (reservation && this.guestQuota) {
                await this.guestQuota.settleAiCall({
                  reservationId: reservation.reservationId,
                  inputTokens: ran.usage.inputTokens,
                  outputTokens: ran.usage.outputTokens,
                });
              }
              return ran.result;
            } catch (err) {
              if (reservation && this.guestQuota) {
                await this.guestQuota
                  .releaseAiCall(reservation.reservationId)
                  .catch(() => undefined);
              }
              throw err;
            }
          },
        }
      : undefined;
    let graded;
    try {
      graded = await runWithTelemetryContext(
        { feature: "quiz_grading", notebookId: caller.notebookId, userId: caller.userId },
        () =>
          gradeQuizQuestion({
            question,
            answer: body.answer,
            generator: guardedGrader,
          }),
      );
    } catch (err) {
      if (!(err instanceof StudioParamsError)) throw err;
      throw invalid("answer", err.message);
    }
    return { ...graded, progress: await this.record(caller, row.id, question.id, graded.outcome) };
  }

  /** The supporting sources are checked before any prompt, model call or chat write. */
  async explain(
    caller: StudioCaller,
    artifactId: string,
    body: StudioExplainRequest,
  ): Promise<EndpointResponse<"explainLearningItem">> {
    const row = await this.completed(caller, artifactId);
    const target = findLearningItem(row.payload_json, body.item_id, body.item_kind);
    if (!target) throw invalid("item_id", "This artifact has no such item.");
    const snapshot = await captureScopeSnapshot(
      this.pool,
      caller.userId,
      caller.notebookId,
      body.active_source_ids,
    );
    if (!verifyExplainSupportingSources(itemCitations(target), snapshot.sources).ok) {
      throw new AppError(
        "SupportingSourcesRequired",
        409,
        "Select all supporting sources for this learning item before explaining in chat.",
      );
    }
    const prompt = explainPrompt(target);
    const messages = await this.turns.publish(caller, {
      requestId: randomUUID(),
      prompt,
      snapshot,
      cited: itemCitations(target).map((c) => c.chunk_id),
      outputLanguage: body.output_language,
    });
    await touchNotebookContentModified(this.database, caller.notebookId);
    return { prompt, item_id: body.item_id, item_kind: target.kind, messages };
  }
}
