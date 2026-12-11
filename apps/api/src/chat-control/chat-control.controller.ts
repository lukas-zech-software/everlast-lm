import { Body, Controller, Param, Post, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import {
  SaveResponseNoteRequestSchema,
  type SaveResponseNoteRequest,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError } from "../common/error-envelope.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { NotesService } from "../notes/notes.service.ts";

/** Chat response transport; NotesService owns save-note idempotency (FR-GC-09, FR-NM-02; T034). */
@Controller("api/notebooks/:notebookId/chat")
@UseGuards(NotebookOwnershipGuard)
export class ChatControlController {
  constructor(private readonly notes: NotesService) {}

  @Post("messages/:messageId/note")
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
