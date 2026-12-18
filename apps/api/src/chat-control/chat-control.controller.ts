import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  ActiveSourceScopeBodySchema,
  ChatConfigurationBodySchema,
  MessageFeedbackBodySchema,
  SaveResponseNoteRequestSchema,
  type EndpointResponse,
  type MessageFeedbackBody,
  type ParsedChatConfigurationBody,
  type SaveResponseNoteRequest,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError } from "../common/error-envelope.ts";
import { parseScopedBody } from "../common/scoped-body.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { NotesService } from "../notes/notes.service.ts";
import { ChatConfigurationService } from "./chat-configuration.service.ts";
import { FeedbackService } from "./feedback.service.ts";
import { FollowUpsService } from "./follow-ups.service.ts";
import { OverviewService } from "./overview.service.ts";

/**
 * Chat-control transport (FR-GC-04/05/07/09, FR-NM-02, C-02; [018-curation-text-studio] T034, T067): overview,
 * chat configuration, follow-ups, feedback and save-note. Services own the workflows; `NotesService` owns save-note
 * idempotency.
 */
@Controller("api/notebooks/:notebookId")
@UseGuards(NotebookOwnershipGuard)
export class ChatControlController {
  constructor(
    private readonly notes: NotesService,
    private readonly overviews: OverviewService,
    private readonly followUps: FollowUpsService,
    private readonly configurations: ChatConfigurationService,
    private readonly feedback: FeedbackService,
  ) {}

  @Post("overview")
  @HttpCode(200)
  getOverview(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() raw: unknown,
    @Req() req: Request,
  ): Promise<EndpointResponse<"getNotebookOverview">> {
    const body = parseScopedBody(raw, ActiveSourceScopeBodySchema);
    return this.overviews.get(
      user.userId,
      notebookId,
      body.active_source_ids,
      req.header("accept-language"),
    );
  }

  @Get("chat/configuration")
  getConfiguration(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"getChatConfiguration">> {
    return this.configurations.get(user.userId, notebookId);
  }

  @Patch("chat/configuration")
  patchConfiguration(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body({ schema: ChatConfigurationBodySchema }) body: ParsedChatConfigurationBody,
  ): Promise<EndpointResponse<"patchChatConfiguration">> {
    return this.configurations.patch(user.userId, notebookId, body);
  }

  @Post("chat/messages/:messageId/follow-ups")
  @HttpCode(200)
  getFollowUps(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("messageId") messageId: string,
    @Body() raw: unknown,
    @Req() req: Request,
  ): Promise<EndpointResponse<"getMessageFollowUps">> {
    const body = parseScopedBody(raw, ActiveSourceScopeBodySchema);
    return this.followUps.get(
      user.userId,
      notebookId,
      messageId,
      body.active_source_ids,
      req.header("accept-language"),
    );
  }

  @Post("chat/messages/:messageId/feedback")
  @HttpCode(200)
  rate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("messageId") messageId: string,
    @Body({ schema: MessageFeedbackBodySchema }) body: MessageFeedbackBody,
  ): Promise<EndpointResponse<"rateMessage">> {
    return this.feedback.rate(user.userId, notebookId, messageId, body);
  }

  @Delete("chat/messages/:messageId/feedback")
  @HttpCode(204)
  async clearRating(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("messageId") messageId: string,
  ): Promise<EndpointResponse<"clearMessageRating">> {
    await this.feedback.clear(user.userId, notebookId, messageId);
  }

  @Post("chat/messages/:messageId/note")
  async saveMessageAsNote(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("messageId") messageId: string,
    @Body({ schema: SaveResponseNoteRequestSchema }) body: SaveResponseNoteRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<EndpointResponse<"saveMessageAsNote">> {
    if (body.notebook_id !== notebookId || body.message_id !== messageId) {
      throw new RequestValidationError([{ path: [], message: "Body IDs must match the path" }]);
    }
    const saved = await this.notes.saveFromMessage(user.userId, notebookId, messageId);
    response.status(saved.created ? 201 : 200);
    return { note: saved.note };
  }
}
