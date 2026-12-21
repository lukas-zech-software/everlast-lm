import { runWithGuestAiContext } from "@everlast-lm/cloud";
import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { createHash } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  AppError,
  countCodePoints,
  type EndpointResponse,
  type GuestQuotaGate,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  getNotebookOverviewRecord,
  listScopeMaterial,
  saveNotebookOverviewRecord,
  verifyScopeSnapshot,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import { STRUCTURED_MODEL, type StructuredModel } from "../cloud/tokens.ts";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";

/**
 * Notebook overview + starter prompts (FR-GC-04, C-02, D13; [018-curation-text-studio] T067). Generated on request
 * from the selected Ready sources only (bounded original chunks per source), validated before storage (supporting
 * chunk IDs inside the scope, `3–5` unique prompts `≤ 120` characters; never padded) and cached per scope key
 * `(notebook, sorted source revisions, authorization, output language, pipeline parameters)`.
 */

const PARAMETERS = { pipeline: "overview-v1", chunks_per_source: 8 } as const;
const UNAVAILABLE = "The notebook overview is temporarily unavailable. Please try again.";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

@Injectable()
export class OverviewService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STRUCTURED_MODEL) private readonly model: StructuredModel,
    private readonly languages: EffectiveLanguageService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {}

  async get(
    ownerId: string,
    notebookId: string,
    activeSourceIds: string[],
    acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getNotebookOverview">> {
    const snapshot = await captureScopeSnapshot(this.pool, ownerId, notebookId, activeSourceIds);
    const language = await this.languages.resolve({
      userId: ownerId,
      notebookId,
      jobLanguage: undefined,
      acceptLanguage,
    });
    const revisions = [...snapshot.sources].sort((a, b) => a.source_id.localeCompare(b.source_id));
    const authorizationKey = sha256(`owner:${ownerId}`);
    const cacheKey = sha256(
      JSON.stringify([notebookId, revisions, authorizationKey, language, PARAMETERS]),
    );
    const cached = await getNotebookOverviewRecord(this.database, cacheKey, authorizationKey);
    if (cached) return { overview: cached };

    const material = await listScopeMaterial(this.pool, snapshot, PARAMETERS.chunks_per_source);
    const inScope = new Set(material.flatMap((m) => m.chunks.map((c) => c.chunk_id)));
    const reserved = this.guestQuota
      ? await this.guestQuota.reserveAiCall({
          userId: ownerId,
          feature: "overview",
          mode: "background",
        })
      : null;
    if (reserved === "exhausted") {
      throw new AppError("RetryableFailure", 503, UNAVAILABLE);
    }
    let generated: Awaited<ReturnType<StructuredModel["generateOverview"]>>;
    try {
      const ran = await runWithGuestAiContext({ maxOutputTokens: reserved?.maxOutputTokens }, () =>
        runWithTelemetryContext({ feature: "overview", notebookId, userId: ownerId }, () =>
          this.model.generateOverview({
            sources: material,
            output_language: language,
          }),
        ),
      );
      generated = ran.result;
      if (reserved && this.guestQuota) {
        await this.guestQuota.settleAiCall({
          reservationId: reserved.reservationId,
          inputTokens: ran.usage.inputTokens,
          outputTokens: ran.usage.outputTokens,
        });
      }
    } catch (err) {
      if (reserved && this.guestQuota) {
        await this.guestQuota.releaseAiCall(reserved.reservationId).catch(() => undefined);
      }
      throw new AppError("RetryableFailure", 503, UNAVAILABLE, { cause: err });
    }
    const prompts = [...new Set(generated.starter_prompts.map((p) => p.trim()))].filter(
      (p) => p.length > 0 && countCodePoints(p) <= 120,
    );
    const supported =
      generated.supporting_chunk_ids.length > 0 &&
      generated.supporting_chunk_ids.every((id) => inScope.has(id));
    if (!supported || prompts.length < 3 || generated.overview_md.trim() === "") {
      throw new AppError("RetryableFailure", 503, UNAVAILABLE);
    }
    await verifyScopeSnapshot(this.pool, snapshot);
    const overview = await saveNotebookOverviewRecord(this.database, {
      cacheKey,
      notebookId,
      authorizationKey,
      generationParameters: { ...PARAMETERS },
      overview: {
        overview_md: generated.overview_md.trim(),
        starter_prompts: prompts.slice(0, 5),
        supporting_chunk_ids: [...new Set(generated.supporting_chunk_ids)],
        source_revisions: revisions,
        output_language: language,
      },
    });
    return { overview };
  }
}
