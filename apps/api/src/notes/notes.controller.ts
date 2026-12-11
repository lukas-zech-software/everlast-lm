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
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import type { z } from "zod";
import {
  ConvertNotesToSourceBodySchema,
  CreateNoteBodySchema,
  UpdateNoteBodySchema,
  type ConvertNotesToSourceBody,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError, toValidationIssues } from "../common/error-envelope.ts";
import { readJsonBodyBounded } from "../common/json-body.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { NotesService } from "./notes.service.ts";

/**
 * Notes HTTP transport (FR-NM-01..03, FR-PL-01; [018-curation-text-studio] T034). `NotebookOwnershipGuard` runs
 * before any body is read: note bodies (`0–100,000` words) are parsed here with a bounded reader instead of the
 * global 100 KB JSON parser, so a foreign notebook answers `403` before payload bytes are consumed.
 */

/** 100,000 words of Markdown stay far below 4 MiB; larger bodies answer `413`. */
const NOTE_BODY_LIMIT = 4 * 1024 * 1024;

async function parseNoteBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  const parsed = schema.safeParse(await readJsonBodyBounded(req, NOTE_BODY_LIMIT));
  if (!parsed.success) throw new RequestValidationError(toValidationIssues(parsed.error.issues));
  return parsed.data;
}

@Controller("api/notebooks/:notebookId/notes")
@UseGuards(NotebookOwnershipGuard)
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"listNotes">> {
    return this.notes.list(user.userId, notebookId);
  }

  @Post()
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Req() req: Request,
  ): Promise<EndpointResponse<"createNote">> {
    return this.notes.create(
      user.userId,
      notebookId,
      await parseNoteBody(req, CreateNoteBodySchema),
    );
  }

  @Post("convert-to-source")
  convertToSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body({ schema: ConvertNotesToSourceBodySchema }) body: ConvertNotesToSourceBody,
  ): Promise<EndpointResponse<"convertNotesToSource">> {
    return this.notes.convertToSource(user.userId, notebookId, body);
  }

  @Get(":noteId")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("noteId") noteId: string,
  ): Promise<EndpointResponse<"getNote">> {
    return this.notes.get(user.userId, notebookId, noteId);
  }

  @Patch(":noteId")
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("noteId") noteId: string,
    @Req() req: Request,
  ): Promise<EndpointResponse<"updateNote">> {
    const body = await parseNoteBody(req, UpdateNoteBodySchema);
    return this.notes.update(user.userId, notebookId, noteId, body);
  }

  @Delete(":noteId")
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("noteId") noteId: string,
  ): Promise<EndpointResponse<"deleteNote">> {
    await this.notes.remove(user.userId, notebookId, noteId);
  }

  @Post(":noteId/convert-to-editable")
  convertToEditable(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("noteId") noteId: string,
  ): Promise<EndpointResponse<"convertNoteToEditable">> {
    return this.notes.convertToEditable(user.userId, notebookId, noteId);
  }
}
