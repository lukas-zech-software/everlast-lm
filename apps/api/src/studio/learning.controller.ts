import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import type { z } from "zod";
import {
  GradeQuizQuestionRequestSchema,
  RecordLearningProgressRequestSchema,
  ResetLearningProgressRequestSchema,
  StudioExplainRequestSchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { parseScopedBody } from "../common/scoped-body.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { LearningService } from "./learning.service.ts";
import type { StudioCaller } from "./studio.service.ts";

/** Learning transport (FR-ST-13/14/15, FR-PL-01, C-02; [020-active-learning-cutover] T007). */
@Controller("api/notebooks/:notebookId/studio/artifacts/:artifactId")
@UseGuards(NotebookOwnershipGuard)
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  private caller(user: AuthenticatedUser, notebookId: string): StudioCaller {
    return { userId: user.userId, notebookId };
  }

  @Get("progress")
  getProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
  ): Promise<EndpointResponse<"getLearningProgress">> {
    return this.learning.getProgress(this.caller(user, notebookId), artifactId);
  }

  @Post("progress")
  @HttpCode(200)
  recordProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body({ schema: RecordLearningProgressRequestSchema })
    body: z.output<typeof RecordLearningProgressRequestSchema>,
  ): Promise<EndpointResponse<"recordLearningProgress">> {
    return this.learning.recordProgress(this.caller(user, notebookId), artifactId, body);
  }

  @Post("progress/reset")
  @HttpCode(200)
  resetProgress(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body({ schema: ResetLearningProgressRequestSchema })
    _confirmation: z.output<typeof ResetLearningProgressRequestSchema>,
  ): Promise<EndpointResponse<"resetLearningProgress">> {
    return this.learning.resetProgress(this.caller(user, notebookId), artifactId);
  }

  @Post("grade")
  @HttpCode(200)
  grade(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body({ schema: GradeQuizQuestionRequestSchema })
    body: z.output<typeof GradeQuizQuestionRequestSchema>,
  ): Promise<EndpointResponse<"gradeQuizAnswer">> {
    return this.learning.grade(this.caller(user, notebookId), artifactId, body);
  }

  @Post("explain")
  @HttpCode(200)
  explain(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body() raw: unknown,
  ): Promise<EndpointResponse<"explainLearningItem">> {
    const body = parseScopedBody(raw, StudioExplainRequestSchema);
    return this.learning.explain(this.caller(user, notebookId), artifactId, body);
  }
}
