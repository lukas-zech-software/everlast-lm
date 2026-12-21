import { runWithGuestAiContext } from "@everlast-lm/cloud";
import { getTelemetryContext, runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type {
  EndpointResponse,
  GuestQuotaGate,
  SourceGuideState,
  SourceRevisionPair,
} from "@everlast-lm/contracts";
import { captureScopeSnapshot, getSourceGuide, type Database, type Pool } from "@everlast-lm/db";
import {
  ReportSuggestionService,
  structuredSuggestionModel,
  type SourceGuideProvider,
} from "@everlast-lm/studio";
import { STRUCTURED_MODEL, type StructuredModel } from "../cloud/tokens.ts";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import type { StudioCaller } from "./studio.service.ts";

/**
 * Dynamic report suggestions (FR-ST-11, FR-SI-02, C-02, D16; [018-curation-text-studio] T073). Wraps
 * `ReportSuggestionService` from `@everlast-lm/studio` (in-process scope-key cache, single API instance) over the
 * `STRUCTURED_MODEL` port. Guides are read for the captured `(source_id, revision)` pairs in any language (Ready
 * preferred); suggestions never start an on-demand guide, so a missing guide counts as pending.
 */
@Injectable()
export class ReportSuggestionsService {
  private readonly suggestions: ReportSuggestionService;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DATABASE) database: Database,
    @Inject(STRUCTURED_MODEL) structured: StructuredModel,
    private readonly languages: EffectiveLanguageService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {
    const guides: SourceGuideProvider = {
      getGuides: (notebookId, snapshot) =>
        Promise.all(snapshot.map((pair) => guideState(database, notebookId, pair))),
    };
    const baseModel = structuredSuggestionModel(structured);
    this.suggestions = new ReportSuggestionService({
      guides,
      model: baseModel
        ? {
            suggest: async (input) => {
              const userId = getTelemetryContext()?.userId;
              const reserved =
                userId && this.guestQuota
                  ? await this.guestQuota.reserveAiCall({
                      userId,
                      feature: "report_suggestions",
                      mode: "interactive",
                    })
                  : null;
              const reservation = reserved && reserved !== "exhausted" ? reserved : null;
              try {
                const ran = await runWithGuestAiContext(
                  { maxOutputTokens: reservation?.maxOutputTokens },
                  () => baseModel.suggest(input),
                );
                if (reservation && this.guestQuota) {
                  await this.guestQuota.settleAiCall({
                    reservationId: reservation.reservationId,
                    inputTokens: ran.usage.inputTokens,
                    outputTokens: ran.usage.outputTokens,
                  });
                }
                return ran.result;
              } catch (err) {
                if (reservation && this.guestQuota) {
                  await this.guestQuota
                    .releaseAiCall(reservation.reservationId)
                    .catch(() => undefined);
                }
                throw err;
              }
            },
          }
        : undefined,
    });
  }

  async get(
    caller: StudioCaller,
    activeSourceIds: string[],
  ): Promise<EndpointResponse<"getReportSuggestions">> {
    const snapshot = await captureScopeSnapshot(
      this.pool,
      caller.userId,
      caller.notebookId,
      activeSourceIds,
    );
    const language = await this.languages.resolve({
      userId: caller.userId,
      notebookId: caller.notebookId,
      jobLanguage: undefined,
      acceptLanguage: caller.acceptLanguage,
    });
    return runWithTelemetryContext(
      { feature: "report_suggestions", notebookId: caller.notebookId, userId: caller.userId },
      () =>
        this.suggestions.getSuggestions({
          notebook_id: caller.notebookId,
          owner_id: caller.userId,
          snapshot: snapshot.sources,
          output_language: language,
        }),
    );
  }
}

async function guideState(
  database: Database,
  notebookId: string,
  pair: SourceRevisionPair,
): Promise<SourceGuideState> {
  const guide = await getSourceGuide(database, notebookId, pair.source_id, pair.revision);
  const base = { source_id: pair.source_id, revision: pair.revision };
  if (guide?.status === "GuideReady") {
    return {
      ...base,
      status: "Ready",
      ...(guide.summary_md === null ? {} : { summary: guide.summary_md }),
      key_topics: guide.key_topics,
    };
  }
  return { ...base, status: guide?.status === "GuideFailed" ? "Failed" : "Pending" };
}
