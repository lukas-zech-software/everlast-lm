import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import {
  CompleteSourceUploadBodySchema,
  CreateCopiedTextBodySchema,
  InitSourceUploadsBodySchema,
  SourceContentQuerySchema,
  SourceSyncRequestSchema,
  type EndpointBody,
  type EndpointResponse,
  type ParsedCompleteSourceUploadBody,
  type ParsedInitSourceUploadsBody,
  type ParsedSourceContentQuery,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError, toValidationIssues } from "../common/error-envelope.ts";
import { readJsonBodyBounded } from "../common/json-body.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { SourcesService } from "./sources.service.ts";

/**
 * Source HTTP transport (FR-PL-01, FR-SI-01, FR-WM-07). Every route is protected by `NotebookOwnershipGuard`
 * before pipes or body parsing run, so foreign notebooks receive `403` before validation or upload storage.
 */

const COPIED_TEXT_BODY_LIMIT = 16 * 1024 * 1024;

@Controller("api/notebooks/:notebookId/sources")
@UseGuards(NotebookOwnershipGuard)
export class SourcesController {
  constructor(private readonly sources: SourcesService) {}

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"listSources">> {
    return this.sources.list(user, notebookId);
  }

  @Get(":sourceId")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
  ): Promise<EndpointResponse<"getSource">> {
    return this.sources.get(user, notebookId, sourceId);
  }

  @Post("uploads")
  @HttpCode(200)
  initUploads(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body({ schema: InitSourceUploadsBodySchema }) body: ParsedInitSourceUploadsBody,
  ): Promise<EndpointResponse<"initSourceUploads">> {
    return this.sources.initUploads(user, notebookId, body.files);
  }

  @Post(":sourceId/complete")
  @HttpCode(200)
  completeUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Body({ schema: CompleteSourceUploadBodySchema }) body: ParsedCompleteSourceUploadBody,
  ): Promise<EndpointResponse<"completeSourceUpload">> {
    return this.sources.completeUpload(user, notebookId, sourceId, body.attempt_id);
  }

  @Post("text")
  @HttpCode(201)
  async createText(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Req() req: Request,
  ): Promise<EndpointResponse<"createCopiedTextSource">> {
    const raw = await readJsonBodyBounded(req, COPIED_TEXT_BODY_LIMIT);
    const parsed = CreateCopiedTextBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new RequestValidationError(toValidationIssues(parsed.error.issues));
    }
    return this.sources.createCopiedText(user, notebookId, parsed.data);
  }

  @Post("import")
  @HttpCode(202)
  importSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() rawBody: unknown,
  ): Promise<EndpointResponse<"importSource">> {
    return this.sources.importLinked(user, notebookId, rawBody);
  }

  @Patch(":sourceId")
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Body() rawBody: unknown,
  ): Promise<EndpointResponse<"renameSource">> {
    return this.sources.rename(user, notebookId, sourceId, rawBody);
  }

  @Delete(":sourceId")
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
  ): Promise<EndpointResponse<"deleteSource">> {
    return this.sources.remove(user, notebookId, sourceId);
  }

  @Post(":sourceId/sync")
  @HttpCode(202)
  sync(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Body({ schema: SourceSyncRequestSchema }) body: EndpointBody<"syncSource">,
  ): Promise<EndpointResponse<"syncSource">> {
    return this.sources.sync(user, notebookId, sourceId, body);
  }

  @Get(":sourceId/operations/:operationId")
  getOperation(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Param("operationId") operationId: string,
  ): Promise<EndpointResponse<"getSourceOperation">> {
    return this.sources.getOperation(user, notebookId, sourceId, operationId);
  }

  @Get(":sourceId/media")
  mediaUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
  ): Promise<EndpointResponse<"getSourceMediaUrl">> {
    return this.sources.mediaUrl(user, notebookId, sourceId);
  }

  @Delete(":sourceId/error")
  @HttpCode(204)
  dismissError(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
  ): Promise<EndpointResponse<"dismissFailedSource">> {
    return this.sources.dismissError(user, notebookId, sourceId);
  }

  @Get(":sourceId/content")
  inspectContent(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Query({ schema: SourceContentQuerySchema }) query: ParsedSourceContentQuery,
  ): Promise<EndpointResponse<"getSourceContent">> {
    return this.sources.inspectContent(user, notebookId, sourceId, query);
  }
}
