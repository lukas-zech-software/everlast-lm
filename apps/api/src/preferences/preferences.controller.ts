import { Body, Controller, Get, Headers, Param, Patch, UseGuards } from "@nestjs/common";
import type { EndpointResponse } from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { OwnerOnly } from "../common/guest-decorators.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { PreferencesService } from "./preferences.service.ts";

/**
 * Preference transport (FR-UI-02, FR-WM-03; [018-curation-text-studio] T080): `GET/PATCH /api/preferences` for the
 * signed-in user and `GET/PATCH /api/notebooks/:notebookId/preferences` behind the ownership guard (403 before the
 * body is validated).
 */
@Controller("api")
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get("preferences")
  @OwnerOnly()
  getUser(@CurrentUser() user: AuthenticatedUser): Promise<EndpointResponse<"getUserPreferences">> {
    return this.preferences.getUser(user.userId);
  }

  @Patch("preferences")
  @OwnerOnly()
  patchUser(
    @CurrentUser() user: AuthenticatedUser,
    @Body() raw: unknown,
  ): Promise<EndpointResponse<"patchUserPreferences">> {
    return this.preferences.patchUser(user.userId, raw);
  }

  @Get("notebooks/:notebookId/preferences")
  @UseGuards(NotebookOwnershipGuard)
  getNotebook(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getNotebookPreferences">> {
    return this.preferences.getNotebook(user.userId, notebookId, acceptLanguage);
  }

  @Patch("notebooks/:notebookId/preferences")
  @UseGuards(NotebookOwnershipGuard)
  patchNotebook(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() raw: unknown,
    @Headers("accept-language") acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"patchNotebookPreferences">> {
    return this.preferences.patchNotebook(user.userId, notebookId, raw, acceptLanguage);
  }
}
