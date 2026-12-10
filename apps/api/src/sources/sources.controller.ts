import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import {
  AppError,
  CompleteSourceUploadBodySchema,
  CreateCopiedTextBodySchema,
  InitSourceUploadsBodySchema,
  SourceContentQuerySchema,
  type EndpointResponse,
  type ParsedCompleteSourceUploadBody,
  type ParsedInitSourceUploadsBody,
  type ParsedSourceContentQuery,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError, toValidationIssues } from "../common/error-envelope.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { SourcesService } from "./sources.service.ts";

/**
 * Source HTTP transport (FR-PL-01, FR-SI-01, FR-WM-07). Every route is protected by `NotebookOwnershipGuard`
 * before pipes or body parsing run, so foreign notebooks receive `403` before validation or upload storage.
 */

const COPIED_TEXT_BODY_LIMIT = 16 * 1024 * 1024;

async function readJsonBodyBounded(req: Request, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const raw of req as AsyncIterable<Buffer | Uint8Array | string>) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += chunk.length;
    if (total > maxBytes) {
      throw new AppError("PayloadTooLarge", 413, "Request body is too large");
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks, total).toString("utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RequestValidationError([{ path: [], message: "Request body must be valid JSON" }]);
  }
}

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
