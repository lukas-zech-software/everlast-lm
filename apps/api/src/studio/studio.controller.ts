import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import type { z } from "zod";
import {
  ConvertArtifactToSourceBodySchema,
  CreateReportArtifactBodySchema,
  EmptyScopeError,
  RetryStudioArtifactBodySchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError, toValidationIssues } from "../common/error-envelope.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { StudioService, type StudioCaller } from "./studio.service.ts";

/**
 * Studio transport (FR-ST-10, FR-ST-11, FR-PL-01, C-02; [018-curation-text-studio] T054). `NotebookOwnershipGuard`
 * answers `403` for foreign notebooks before any body is validated; an omitted or empty `active_source_ids` is
 * `400 EmptyScope` (no server fallback), every other schema failure `422 ValidationFailed`. No cancel route: v2
 * reports have no cancel action (`Cancelled` stays a `C-03` state).
 */

/** `C-02`: an omitted or empty scope is rejected before schema validation (as in the chat transport). */
function parseScoped<S extends z.ZodType>(raw: unknown, schema: S): z.output<S> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new RequestValidationError([{ path: [], message: "Request body must be an object" }]);
  }
  const active = (raw as { active_source_ids?: unknown }).active_source_ids;
  if (active === undefined || (Array.isArray(active) && active.length === 0)) {
    throw new EmptyScopeError();
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new RequestValidationError(toValidationIssues(parsed.error.issues));
  return parsed.data;
}

@Controller("api/notebooks/:notebookId/studio")
@UseGuards(NotebookOwnershipGuard)
export class StudioController {
  constructor(private readonly studio: StudioService) {}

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
    const body = parseScoped(raw, CreateReportArtifactBodySchema);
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
    const body = parseScoped(raw, RetryStudioArtifactBodySchema);
    return this.studio.retry(this.caller(user, notebookId, acceptLanguage), artifactId, body);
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
