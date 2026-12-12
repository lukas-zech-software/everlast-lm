import { Inject, Injectable } from "@nestjs/common";
import {
  pickSupportedOutputLanguage,
  resolveOutputLanguage,
  type OutputLanguage,
} from "@everlast-lm/contracts";
import { getNotebookPreferences, getUserPreferences, type Database } from "@everlast-lm/db";
import { DATABASE } from "../database/database.module.ts";

export interface EffectiveLanguageRequest {
  userId: string;
  /** Omitted outside a notebook (e.g. the home page). Ownership is checked by the guard before any call. */
  notebookId?: string | undefined;
  /** An explicit per-job language (Studio, guide `?language=`) wins over every stored default. */
  jobLanguage?: string | undefined;
  acceptLanguage?: string | undefined;
}

/**
 * Effective output language (FR-UI-02; [018-curation-text-studio] T024): explicit job language > notebook language
 * (set by the Owner) > user default > supported `Accept-Language` > `en-US`. Reads only stored preferences.
 */
@Injectable()
export class EffectiveLanguageService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async resolve(request: EffectiveLanguageRequest): Promise<OutputLanguage> {
    const [user, notebook] = await Promise.all([
      getUserPreferences(this.db, request.userId),
      request.notebookId === undefined
        ? Promise.resolve(null)
        : getNotebookPreferences(this.db, request.userId, request.notebookId),
    ]);
    return resolveOutputLanguage({
      jobLanguage: request.jobLanguage ?? null,
      notebookDefault: notebook?.output_language ?? null,
      userDefault: user.output_language,
      browserLocale: pickSupportedOutputLanguage(request.acceptLanguage),
    });
  }
}
