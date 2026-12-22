import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  AppError,
  SourceNotReadyError,
  type EndpointResponse,
  type GuestAiReservation,
  type GuestQuotaGate,
} from "@everlast-lm/contracts";
import { runWithGuestAiContext } from "@everlast-lm/cloud";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  admitOnDemandGuide,
  claimPrimaryGuideLanguage,
  finishOnDemandGuide,
  findNotebookOwner,
  getGuideSourceMetadata,
  getSourceGuide,
  saveSourceGuide,
  toSourceGuideDto,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import {
  CURATION_LIMITS,
  STRUCTURED_MODEL,
  type CurationLimits,
  type StructuredModel,
} from "../cloud/tokens.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import { createGuideReader, runGuidePipeline, type GuideReader } from "./guide-generator.ts";

/**
 * Source Guide workflows (FR-SI-02, FR-UI-02, C-02, D16; [018-curation-text-studio] T042/T044). Runs in the API
 * process (one instance, D16): the guide in the frozen primary language of `(source, revision)` is generated on
 * every `Ready` transition and never charged; other languages are on-demand variants under the per-notebook
 * admission ledger (`2` concurrent, `20` starts per rolling hour; configurable). In-flight identities are
 * deduplicated so a polling client and the Ready watcher never generate the same guide twice.
 */

export interface ReadySourceEvent {
  notebookId: string;
  sourceId: string;
  revision: number;
  /** Observed `Ready` transition (`sources.updated_at`); guide latency is measured from here. */
  readyAt?: string | undefined;
}

@Injectable()
export class SourceGuidesService {
  private readonly pool: Pool;
  private readonly database: Database;
  private readonly reader: GuideReader;
  private readonly inFlight = new Map<string, Promise<void>>();

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(STRUCTURED_MODEL) private readonly model: StructuredModel,
    @Inject(CURATION_LIMITS) private readonly limits: CurationLimits,
    private readonly languages: EffectiveLanguageService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {
    this.database = connection.database;
    this.pool = connection.pool;
    this.reader = createGuideReader(connection.pool);
  }

  /** Resolves once every guide generation started by this process has settled (shutdown, tests). */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) await Promise.allSettled(this.inFlight.values());
  }

  /** `GET .../sources/:sourceId/guide`: the stored guide, or `GuidePending` after starting it. */
  async get(
    userId: string,
    notebookId: string,
    sourceId: string,
    request: { language?: string | undefined; acceptLanguage?: string | undefined },
  ): Promise<EndpointResponse<"getSourceGuide">> {
    const source = await this.readySource(notebookId, sourceId);
    const language = await this.languages.resolve({
      userId,
      notebookId,
      jobLanguage: request.language,
      acceptLanguage: request.acceptLanguage,
    });
    const existing = await getSourceGuide(
      this.database,
      notebookId,
      sourceId,
      source.revision,
      language,
    );
    if (existing) return { guide: toSourceGuideDto(existing) };

    const primary = await this.primaryLanguage(userId, notebookId, sourceId, source.revision);
    const pending = {
      guide: { status: "GuidePending" as const, language, revision: source.revision },
    };
    if (language === primary) {
      void this.dispatch(
        { notebookId, sourceId, revision: source.revision, readyAt: source.readyAt },
        userId,
        primary,
      );
      return pending;
    }
    await this.startVariant(userId, notebookId, sourceId, source.revision, language);
    return pending;
  }

  /** Ready hook (FR-SI-02): the guide in the primary language, once per `(source, revision)`; never charged. */
  async onSourceReady(event: ReadySourceEvent): Promise<void> {
    const owner = await findNotebookOwner(this.database, event.notebookId);
    if (!owner) return; // notebook deleted meanwhile
    const primary = await this.primaryLanguage(
      owner,
      event.notebookId,
      event.sourceId,
      event.revision,
    );
    await this.dispatch(event, owner, primary);
  }

  /** Durable-event completion: the primary-language guide of `(source, revision)` is Ready or Failed. */
  async primaryGuideSettled(event: ReadySourceEvent): Promise<boolean> {
    const owner = await findNotebookOwner(this.database, event.notebookId);
    if (!owner) return true;
    const primary = await this.primaryLanguage(
      owner,
      event.notebookId,
      event.sourceId,
      event.revision,
    );
    const guide = await getSourceGuide(
      this.database,
      event.notebookId,
      event.sourceId,
      event.revision,
      primary,
    );
    return guide !== null && guide.status !== "GuidePending";
  }

  private async readySource(
    notebookId: string,
    sourceId: string,
  ): Promise<{ revision: number; readyAt: string }> {
    const row = await getGuideSourceMetadata(this.database, notebookId, sourceId);
    if (!row) throw new AppError("SourceNotFound", 404, "Source not found");
    if (row.status !== "Ready" || row.active_revision === null) {
      throw new SourceNotReadyError("Requested source revision is not Ready");
    }
    return { revision: row.active_revision, readyAt: row.updated_at.toISOString() };
  }

  /**
   * The primary language is frozen per `(source, revision)` on first use: the Owner's background effective
   * language (notebook > user > `en-US`; no browser locale outside a request).
   */
  private async primaryLanguage(
    owner: string,
    notebookId: string,
    sourceId: string,
    revision: number,
  ): Promise<string> {
    const effective = await this.languages.resolve({ userId: owner, notebookId });
    return claimPrimaryGuideLanguage(this.pool, {
      notebook_id: notebookId,
      user_id: owner,
      source_id: sourceId,
      revision,
      output_language: effective,
    });
  }

  /** Runs the primary-language guide unless one exists or the same identity is already in flight. */
  private dispatch(event: ReadySourceEvent, owner: string, language: string): Promise<void> {
    return this.track(`${event.sourceId}:${event.revision}:${language}`, async () => {
      const existing = await getSourceGuide(
        this.database,
        event.notebookId,
        event.sourceId,
        event.revision,
        language,
      );
      if (existing && existing.status !== "GuidePending") return;
      const reserved = this.guestQuota
        ? await this.guestQuota.reserveAiCall({
            userId: owner,
            feature: "source_guide",
            mode: "background",
          })
        : null;
      if (reserved === "exhausted") return;
      await this.generate(owner, event, language, reserved);
    });
  }

  private async releaseReservation(reservation: GuestAiReservation | null): Promise<void> {
    if (reservation && this.guestQuota) {
      await this.guestQuota.releaseAiCall(reservation.reservationId).catch(() => undefined);
    }
  }

  private async startVariant(
    owner: string,
    notebookId: string,
    sourceId: string,
    revision: number,
    language: string,
  ): Promise<void> {
    const reserved = this.guestQuota
      ? await this.guestQuota.reserveAiCall({
          userId: owner,
          feature: "source_guide",
          mode: "interactive",
        })
      : null;
    const reservation = reserved && reserved !== "exhausted" ? reserved : null;
    let admission;
    try {
      admission = await admitOnDemandGuide(
        this.pool,
        {
          notebook_id: notebookId,
          user_id: owner,
          source_id: sourceId,
          revision,
          output_language: language,
        },
        {
          maxConcurrent: this.limits.guideAdmissionConcurrent,
          maxStartsPerHour: this.limits.guideAdmissionPerHour,
        },
      );
    } catch (err) {
      await this.releaseReservation(reservation);
      throw err;
    }
    if (admission.state === "deduplicated") {
      await this.releaseReservation(reservation);
      return;
    }
    if (admission.state !== "started") {
      await this.releaseReservation(reservation);
      throw new AppError(
        "GuideAdmissionLimited",
        429,
        admission.state === "rate"
          ? "On-demand Source Guide hourly limit reached. Try again later."
          : "On-demand Source Guide concurrency limit reached. Try again after a running guide finishes.",
      );
    }
    void this.track(`${sourceId}:${revision}:${language}`, async () => {
      try {
        await this.generate(owner, { notebookId, sourceId, revision }, language, reservation);
      } finally {
        await finishOnDemandGuide(this.pool, admission.id);
      }
    });
  }

  private async generate(
    owner: string,
    event: ReadySourceEvent,
    language: string,
    reservation?: GuestAiReservation | null,
  ): Promise<void> {
    try {
      const ran = await runWithGuestAiContext(
        { maxOutputTokens: reservation?.maxOutputTokens },
        () =>
          runGuidePipeline(
            {
              reader: this.reader,
              model: this.model,
              store: { save: (guide) => saveSourceGuide(this.database, guide) },
            },
            {
              notebookId: event.notebookId,
              ownerId: owner,
              sourceId: event.sourceId,
              revision: event.revision,
              outputLanguage: language,
              readyAt: event.readyAt,
            },
          ),
      );
      if (reservation && this.guestQuota) {
        await this.guestQuota.settleAiCall({
          reservationId: reservation.reservationId,
          inputTokens: ran.usage.inputTokens,
          outputTokens: ran.usage.outputTokens,
        });
      }
    } catch (err) {
      if (reservation && this.guestQuota) {
        await this.guestQuota.releaseAiCall(reservation.reservationId).catch(() => undefined);
      }
      throw err;
    }
  }

  /** Same identity in flight → join it; failures are logged (sanitized), never thrown to the trigger. */
  private track(key: string, run: () => Promise<void>): Promise<void> {
    const running = this.inFlight.get(key);
    if (running) return running;
    const started = run()
      .catch((err: unknown) => {
        logFailure("source_guide.dispatch", { identity: key }, err, "WARNING", {
          messages: "none",
        });
      })
      .finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, started);
    return started;
  }
}
