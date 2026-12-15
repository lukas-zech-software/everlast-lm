import { runWithTelemetryContext } from "@everlast-lm/telemetry";
import { Inject, Injectable } from "@nestjs/common";
import { isSingleEmojiGrapheme } from "@everlast-lm/contracts";
import {
  applyTopicIconRecord,
  claimTopicSelection,
  readTopicSourceInput,
  type Database,
} from "@everlast-lm/db";
import { TOPIC_EMOJI_SELECTOR, type TopicEmojiSelector } from "../cloud/tokens.ts";
import { DATABASE } from "../database/database.module.ts";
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
  ) {}

  async onSourceReady(event: ReadySourceEvent): Promise<void> {
    if (!(await claimTopicSelection(this.database, event.notebookId))) return;
    const input = await readTopicSourceInput(this.database, event.notebookId, event.sourceId);
    if (!input) return;
    const emoji = await runWithTelemetryContext(
      { feature: "topic_emoji", notebookId: event.notebookId },
      () => this.selector.suggest(input),
    ).catch(() => null);
    if (emoji === null || !isSingleEmojiGrapheme(emoji)) return;
    await applyTopicIconRecord(this.database, event.notebookId, emoji);
  }
}
