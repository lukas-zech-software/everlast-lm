import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  CreateNotebookBodySchema,
  RenameNotebookBodySchema,
  type EndpointResponse,
  type ParsedCreateNotebookBody,
  type ParsedRenameNotebookBody,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { NotebookOwnershipGuard } from "./notebook-ownership.guard.ts";
import { NotebooksService } from "./notebooks.service.ts";

/**
 * Notebook HTTP transport (FR-WM-01, FR-WM-04, FR-WM-07; specs/016 contracts/http-api.md). Every return type is the
 * `ENDPOINTS` manifest's response type (FR-029); routes with `:notebookId` pass the ownership guard first (FR-010).
 */
@Controller("api/notebooks")
export class NotebooksController {
  constructor(private readonly notebooks: NotebooksService) {}

  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<EndpointResponse<"listNotebooks">> {
    return this.notebooks.list(user);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: CreateNotebookBodySchema }) body: ParsedCreateNotebookBody,
    @Headers("idempotency-key") idempotencyKey?: string,
  ): Promise<EndpointResponse<"createNotebook">> {
    return this.notebooks.create(user, body, idempotencyKey);
  }

  @Get(":notebookId")
  @UseGuards(NotebookOwnershipGuard)
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"getNotebook">> {
    return this.notebooks.get(user, notebookId);
  }

  @Patch(":notebookId")
  @UseGuards(NotebookOwnershipGuard)
  rename(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body({ schema: RenameNotebookBodySchema }) body: ParsedRenameNotebookBody,
  ): Promise<EndpointResponse<"renameNotebook">> {
    return this.notebooks.rename(user, notebookId, body.title);
  }

  @Delete(":notebookId")
  @HttpCode(202)
  @UseGuards(NotebookOwnershipGuard)
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"deleteNotebook">> {
    return this.notebooks.delete(user, notebookId);
  }

  @Patch(":notebookId/icon")
  @UseGuards(NotebookOwnershipGuard)
  setIcon(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() raw: unknown,
  ): Promise<EndpointResponse<"setNotebookIcon">> {
    return this.notebooks.setIcon(user, notebookId, raw);
  }

  @Post(":notebookId/opened")
  @HttpCode(204)
  @UseGuards(NotebookOwnershipGuard)
  async recordOpened(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"recordNotebookOpened">> {
    await this.notebooks.opened(user, notebookId);
  }

  @Get(":notebookId/quota")
  @UseGuards(NotebookOwnershipGuard)
  quota(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"getNotebookQuota">> {
    return this.notebooks.quota(user, notebookId);
  }
}
