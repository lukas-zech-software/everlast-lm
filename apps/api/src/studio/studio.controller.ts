import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import type { z } from "zod";
import {
  ActiveSourceScopeBodySchema,
  ConvertArtifactToSourceBodySchema,
  CreateStudioArtifactBodySchema,
  MindmapDrilldownRequestSchema,
  MindmapExportRequestSchema,
  RetryStudioArtifactBodySchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { parseScopedBody } from "../common/scoped-body.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { MindmapService } from "./mindmap.service.ts";
import { ReportSuggestionsService } from "./report-suggestions.service.ts";
import { StudioService, type StudioCaller } from "./studio.service.ts";

/**
 * Studio transport (FR-ST-10, FR-ST-11, FR-PL-01, C-02; [018-curation-text-studio] T054). `NotebookOwnershipGuard`
 * answers `403` for foreign notebooks before any body is validated; an omitted or empty `active_source_ids` is
 * `400 EmptyScope` (no server fallback), every other schema failure `422 ValidationFailed`. Cancel applies to
 * mindmaps and data tables only (v2 reports have no cancel action).
 */

@Controller("api/notebooks/:notebookId/studio")
@UseGuards(NotebookOwnershipGuard)
export class StudioController {
  constructor(
    private readonly studio: StudioService,
    private readonly suggestions: ReportSuggestionsService,
    private readonly mindmaps: MindmapService,
  ) {}

  @Post("report-suggestions")
  @HttpCode(200)
  suggest(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() raw: unknown,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getReportSuggestions">> {
    const body = parseScopedBody(raw, ActiveSourceScopeBodySchema);
    return this.suggestions.get(
      this.caller(user, notebookId, acceptLanguage),
      body.active_source_ids,
    );
  }

  private caller(
    user: AuthenticatedUser,
    notebookId: string,
    acceptLanguage?: string,
  ): StudioCaller {
    return { userId: user.userId, notebookId, acceptLanguage };
  }

  @Get("artifacts")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"listStudioArtifacts">> {
    return this.studio.list(this.caller(user, notebookId));
  }

  @Post("artifacts")
  @HttpCode(202)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() raw: unknown,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"createStudioArtifact">> {
    const body = parseScopedBody(raw, CreateStudioArtifactBodySchema);
    return this.studio.create(this.caller(user, notebookId, acceptLanguage), body);
  }

  @Get("artifacts/:artifactId")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
  ): Promise<EndpointResponse<"getStudioArtifact">> {
    return this.studio.get(this.caller(user, notebookId), artifactId);
  }

  @Delete("artifacts/:artifactId")
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
  ): Promise<EndpointResponse<"deleteStudioArtifact">> {
    await this.studio.remove(this.caller(user, notebookId), artifactId);
  }

  @Post("artifacts/:artifactId/retry")
  @HttpCode(202)
  retry(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body() raw: unknown,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"retryStudioArtifact">> {
    const body = parseScopedBody(raw, RetryStudioArtifactBodySchema);
    return this.studio.retry(this.caller(user, notebookId, acceptLanguage), artifactId, body);
  }

  @Post("artifacts/:artifactId/cancel")
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
  ): Promise<EndpointResponse<"cancelStudioArtifact">> {
    return this.studio.cancel(this.caller(user, notebookId), artifactId);
  }

  @Post("artifacts/:artifactId/drilldown")
  @HttpCode(200)
  drilldown(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body() raw: unknown,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"mindmapDrilldown">> {
    const body = parseScopedBody(raw, MindmapDrilldownRequestSchema);
    return this.mindmaps.drilldown(this.caller(user, notebookId, acceptLanguage), artifactId, body);
  }

  @Post("artifacts/:artifactId/export-mindmap")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  exportMindmap(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body({ schema: MindmapExportRequestSchema })
    body: z.output<typeof MindmapExportRequestSchema>,
  ): Promise<EndpointResponse<"exportMindmap">> {
    return this.mindmaps.exportScene(this.caller(user, notebookId), artifactId, body);
  }

  @Post("artifacts/:artifactId/convert-to-source")
  convertToSource(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("artifactId") artifactId: string,
    @Body({ schema: ConvertArtifactToSourceBodySchema })
    body: z.output<typeof ConvertArtifactToSourceBodySchema>,
  ): Promise<EndpointResponse<"convertArtifactToSource">> {
    return this.studio.convertToSource(this.caller(user, notebookId), artifactId, body.request_id);
  }
}
