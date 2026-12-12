import { Inject, Injectable } from "@nestjs/common";
import {
  CurationError,
  PatchNotebookPreferencesBodySchema,
  PatchUserPreferencesBodySchema,
  SUPPORTED_OUTPUT_LANGUAGES,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import {
  getNotebookPreferences,
  getUserPreferences,
  patchNotebookPreferences,
  patchUserPreferences,
  type Database,
  type StoredNotebookPreferences,
  type StoredUserPreferences,
} from "@everlast-lm/db";
import { DATABASE } from "../database/database.module.ts";
import { EffectiveLanguageService } from "./effective-language.service.ts";

/**
 * User and notebook preferences (FR-UI-02, FR-WM-03; [018-curation-text-studio] T080).
 *
 * Simple-CRUD rationale (CC-09): each route is one validated single-row read or upsert in the preference
 * repositories behind the auth (and, per notebook, ownership) guard; the only derived value is the effective output
 * language from `EffectiveLanguageService`. Invalid bodies answer `422 InvalidPreference` and change nothing.
 */

function parsed<T>(result: { success: true; data: T } | { success: false }): T {
  if (!result.success) {
    throw new CurationError("InvalidPreference", "Unsupported preference value");
  }
  return result.data;
}

@Injectable()
export class PreferencesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly languages: EffectiveLanguageService,
  ) {}

  private userDto(stored: StoredUserPreferences): EndpointResponse<"getUserPreferences"> {
    return {
      preferences: {
        ...stored,
        supported_output_languages: SUPPORTED_OUTPUT_LANGUAGES.map((l) => ({ ...l })),
      },
    };
  }

  private async notebookDto(
    userId: string,
    notebookId: string,
    stored: StoredNotebookPreferences,
    acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getNotebookPreferences">> {
    return {
      preferences: {
        is_pinned: stored.is_pinned,
        input_language: stored.input_language,
        output_language: stored.output_language,
        effective_output_language: await this.languages.resolve({
          userId,
          notebookId,
          jobLanguage: undefined,
          acceptLanguage,
        }),
      },
    };
  }

  async getUser(userId: string): Promise<EndpointResponse<"getUserPreferences">> {
    return this.userDto(await getUserPreferences(this.database, userId));
  }

  async patchUser(userId: string, raw: unknown): Promise<EndpointResponse<"patchUserPreferences">> {
    const patch = parsed(PatchUserPreferencesBodySchema.safeParse(raw));
    return this.userDto(await patchUserPreferences(this.database, userId, patch));
  }

  async getNotebook(
    userId: string,
    notebookId: string,
    acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getNotebookPreferences">> {
    const stored = await getNotebookPreferences(this.database, userId, notebookId);
    return this.notebookDto(userId, notebookId, stored, acceptLanguage);
  }

  async patchNotebook(
    userId: string,
    notebookId: string,
    raw: unknown,
    acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"patchNotebookPreferences">> {
    const patch = parsed(PatchNotebookPreferencesBodySchema.safeParse(raw));
    const stored = await patchNotebookPreferences(this.database, userId, notebookId, patch);
    return this.notebookDto(userId, notebookId, stored, acceptLanguage);
  }
}
