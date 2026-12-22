import { runWithGuestAiContext } from "@everlast-lm/cloud";
import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  AppError,
  countCodePoints,
  CurationError,
  type EndpointResponse,
  type FollowUpChip,
  type GuestQuotaGate,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  chartProvenanceAvailable,
  filterChunksInScope,
  getMessageFollowUpsRecord,
  listScopeMaterial,
  requireOwnAssistantMessage,
  saveMessageFollowUpsRecord,
  type Database,
  type OwnAssistantMessage,
  type Pool,
} from "@everlast-lm/db";
import { STRUCTURED_MODEL, type StructuredModel } from "../cloud/tokens.ts";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";

/**
 * Follow-up chips (FR-GC-05, C-02, D13; [018-curation-text-studio] T067). Generated once per assistant message and
 * output language from the message's own provenance snapshot, kept only when every chip is supported by chunks of
 * that snapshot (`0–3`, `≤ 100` characters, unique), and filtered on every read to the chips whose support lies in
 * the current selection.
 */

const CHUNKS_PER_SOURCE = 6;
const UNAVAILABLE = "Follow-up suggestions are temporarily unavailable.";

@Injectable()
export class FollowUpsService {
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
    messageId: string,
    activeSourceIds: string[],
    acceptLanguage: string | undefined,
  ): Promise<EndpointResponse<"getMessageFollowUps">> {
    const current = await captureScopeSnapshot(this.pool, ownerId, notebookId, activeSourceIds);
    const message = await requireOwnAssistantMessage(this.database, ownerId, notebookId, messageId);
    // FR-SI-05, NFR-EVAL-04: an answer hidden because a source was deleted or revoked has no follow-ups.
    if (
      message.provenance.length > 0 &&
      !(await chartProvenanceAvailable(this.pool, notebookId, message.provenance))
    ) {
      throw new CurationError("MessageNotFound", "Message not found");
    }
    const language = await this.languages.resolve({
      userId: ownerId,
      notebookId,
      jobLanguage: undefined,
      acceptLanguage,
    });
    const stored =
      (await getMessageFollowUpsRecord(this.database, ownerId, notebookId, messageId, language)) ??
      (await this.generate(ownerId, notebookId, message, language));
    const support = await filterChunksInScope(
      this.pool,
      current,
      stored.follow_ups.flatMap((c) => c.supporting_chunk_ids),
    );
    return {
      follow_ups: stored.follow_ups.filter((c) =>
        c.supporting_chunk_ids.every((id) => support.has(id)),
      ),
    };
  }

  private async generate(
    ownerId: string,
    notebookId: string,
    message: OwnAssistantMessage,
    language: string,
  ) {
    const chips =
      message.kind === "answer" && message.provenance.length > 0
        ? await this.chipsFor(ownerId, notebookId, message, language)
        : [];
    return saveMessageFollowUpsRecord(this.database, {
      ownerId,
      notebookId,
      messageId: message.id,
      outputLanguage: language,
      sourceRevisions: message.provenance,
      followUps: chips,
    });
  }

  private async chipsFor(
    ownerId: string,
    notebookId: string,
    message: OwnAssistantMessage,
    language: string,
  ): Promise<FollowUpChip[]> {
    const material = await listScopeMaterial(
      this.pool,
      { notebook_id: notebookId, owner_id: ownerId, sources: message.provenance },
      CHUNKS_PER_SOURCE,
    );
    const inScope = new Set(material.flatMap((m) => m.chunks.map((c) => c.chunk_id)));
    const reserved = this.guestQuota
      ? await this.guestQuota.reserveAiCall({
          userId: ownerId,
          feature: "follow_ups",
          mode: "background",
        })
      : null;
    if (reserved === "exhausted") return [];
    let generated: Awaited<ReturnType<StructuredModel["generateFollowUps"]>>;
    try {
      const ran = await runWithGuestAiContext({ maxOutputTokens: reserved?.maxOutputTokens }, () =>
        runWithTelemetryContext({ feature: "follow_ups", notebookId, userId: ownerId }, () =>
          this.model.generateFollowUps({
            answer: message.content,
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
    const seen = new Set<string>();
    const chips: FollowUpChip[] = [];
    for (const chip of generated.suggested_followups) {
      const text = chip.text.trim();
      const key = text.toLocaleLowerCase();
      const supported =
        chip.supporting_chunk_ids.length > 0 &&
        chip.supporting_chunk_ids.every((id) => inScope.has(id));
      if (!supported || text === "" || countCodePoints(text) > 100 || seen.has(key)) continue;
      seen.add(key);
      chips.push({ text, supporting_chunk_ids: [...new Set(chip.supporting_chunk_ids)] });
    }
    return chips.slice(0, 3);
  }
}
