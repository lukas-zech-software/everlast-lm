import { runWithGuestAiContext } from "@everlast-lm/cloud";
import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { isSingleEmojiGrapheme, type GuestQuotaGate } from "@everlast-lm/contracts";
import {
  applyTopicIconRecord,
  claimTopicSelection,
  findNotebookOwner,
  readTopicSourceInput,
  type Database,
} from "@everlast-lm/db";
import { TOPIC_EMOJI_SELECTOR, type TopicEmojiSelector } from "../cloud/tokens.ts";
import { DATABASE } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import type { ReadySourceEvent } from "./source-guides.service.ts";

/**
 * Topic emoji Ready hook (FR-WM-02, D16, D23; [018-curation-text-studio] T081): the first `Ready` source of a
 * notebook claims the single topic selection, sends only its title and media type to `TOPIC_EMOJI_SELECTOR` and
 * applies a valid single emoji unless the user chose an icon. Every failure leaves the icon and ingestion unchanged.
 */
@Injectable()
export class TopicIconService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(TOPIC_EMOJI_SELECTOR) private readonly selector: TopicEmojiSelector,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {}

  async onSourceReady(event: ReadySourceEvent): Promise<void> {
    if (!(await claimTopicSelection(this.database, event.notebookId))) return;
    const input = await readTopicSourceInput(this.database, event.notebookId, event.sourceId);
    if (!input) return;
    const owner = this.guestQuota ? await findNotebookOwner(this.database, event.notebookId) : null;
    const reserved =
      owner && this.guestQuota
        ? await this.guestQuota.reserveAiCall({
            userId: owner,
            feature: "topic_emoji",
            mode: "background",
          })
        : null;
    if (reserved === "exhausted") return;
    const ran = await runWithGuestAiContext({ maxOutputTokens: reserved?.maxOutputTokens }, () =>
      runWithTelemetryContext({ feature: "topic_emoji", notebookId: event.notebookId }, () =>
        this.selector.suggest(input),
      ),
    ).catch(async () => {
      if (reserved && this.guestQuota) {
        await this.guestQuota.releaseAiCall(reserved.reservationId).catch(() => undefined);
      }
      return null;
    });
    if (!ran) return;
    if (reserved && this.guestQuota) {
      await this.guestQuota
        .settleAiCall({
          reservationId: reserved.reservationId,
          inputTokens: ran.usage.inputTokens,
          outputTokens: ran.usage.outputTokens,
        })
        .catch(() => undefined);
    }
    const emoji = ran.result;
    if (emoji === null || !isSingleEmojiGrapheme(emoji)) return;
    await applyTopicIconRecord(this.database, event.notebookId, emoji);
  }
}
