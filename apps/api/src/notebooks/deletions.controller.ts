import { Controller, Get, Param } from "@nestjs/common";
import type { EndpointResponse } from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { NotebooksService } from "./notebooks.service.ts";

/** Deletion status, owner-only (FR-WM-01): `403` for another owner's deletion, `404` when unknown. */
@Controller("api/notebook-deletions")
export class DeletionsController {
  constructor(private readonly notebooks: NotebooksService) {}

  @Get(":deletionId")
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param("deletionId") deletionId: string,
  ): Promise<EndpointResponse<"getNotebookDeletion">> {
    return this.notebooks.deletion(user, deletionId);
  }
}
