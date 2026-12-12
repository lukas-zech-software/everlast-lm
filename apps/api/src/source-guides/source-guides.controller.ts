import { Controller, Get, Headers, Param, Query, UseGuards } from "@nestjs/common";
import {
  SourceGuideQuerySchema,
  type EndpointResponse,
  type ParsedSourceGuideQuery,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { SourceGuidesService } from "./source-guides.service.ts";

/**
 * Source Guide transport (FR-SI-02, FR-UI-02, FR-PL-01; [018-curation-text-studio] T044). `NotebookOwnershipGuard`
 * answers `403` for foreign notebooks before the query is validated. The guide is read through a C-02 singleton
 * scope and never changes the chat selection.
 */
@Controller("api/notebooks/:notebookId/sources/:sourceId/guide")
@UseGuards(NotebookOwnershipGuard)
export class SourceGuidesController {
  constructor(private readonly guides: SourceGuidesService) {}

  @Get()
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Param("sourceId") sourceId: string,
    @Query({ schema: SourceGuideQuerySchema }) query: ParsedSourceGuideQuery,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getSourceGuide">> {
    return this.guides.get(user.userId, notebookId, sourceId, {
      language: query.language,
      acceptLanguage,
    });
  }
}
