import { recordUsage } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  AppError,
  CurationError,
  NOTE_SOURCE_MAX_BYTES,
  NOTE_SOURCE_MAX_WORDS,
  countNoteWords,
  noteSourceTitle,
  stripCitationMarkers,
  type GuestQuotaGate,
  type NoteSourceOrigin,
  type SourceDto,
} from "@everlast-lm/contracts";
import {
  findNoteConversionAttempt,
  getNotebookSource,
  type Database,
  type NoteRecord,
} from "@everlast-lm/db";
import { NoteSourceIngestionError, type NoteSourceStore } from "@everlast-lm/notes";
import { DATABASE } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";

/**
 * Notes → one `note_markdown` source (FR-NM-03, FR-WM-07, C-01, D16; [018-curation-text-studio] T033). Limits are
 * checked before any reservation; the slot is reserved with the shared `reserveSources` under the notebook row
 * lock (uploads and note-sources share one quota); the Markdown runs through the v1 ingestion to `Ready` with
 * provenance, and any failure leaves the source `Failed` with its slot released. The request's `request_id` is the
 * reservation's `attempt_id`, so a replay returns the same source instead of a second one. A replay that arrives
 * while the original conversion is still running joins it in process (D16: one API instance) and never ingests twice.
 */

export const NOTE_SOURCE_STORE = Symbol("NOTE_SOURCE_STORE");

/** FR-NM-03: `# title` + body per note in display order; verified citation markers removed. */
export function composeNoteMarkdown(
  notes: ReadonlyArray<Pick<NoteRecord, "title" | "content_md" | "citations">>,
): string {
  return notes
    .map((n) => {
      const body = stripCitationMarkers(
        n.content_md,
        new Set(n.citations.map((c) => c.badge_number)),
      );
      return `# ${n.title}\n\n${body}`.trimEnd();
    })
    .join("\n\n");
}

@Injectable()
export class NoteSourceService {
  private readonly inFlight = new Map<string, Promise<SourceDto>>();

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(NOTE_SOURCE_STORE) private readonly store: NoteSourceStore,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {}

  slots(notebookId: string): Promise<{ used: number; limit: number }> {
    return this.store.slots(notebookId);
  }

  /**
   * FR-NM-04: the Ready note-source converted from exactly these notes at these revisions (no new slot), else a
   * new conversion through `convert`.
   */
  async reuseOrConvert(
    ownerId: string,
    notebookId: string,
    notes: readonly NoteRecord[],
    requestId: string,
  ): Promise<{ source: SourceDto; reused: boolean }> {
    const origins = notes.map((n) => ({ note_id: n.id, revision: n.revision, title: n.title }));
    const existing = await this.store.findReusable(ownerId, notebookId, origins);
    if (existing) {
      return {
        source: await getNotebookSource(this.database, ownerId, notebookId, existing.id),
        reused: true,
      };
    }
    return { source: await this.convert(ownerId, notebookId, notes, requestId), reused: false };
  }

  /** Snapshot `notes` (display order) into one Ready note-source; `requestId` replays return the same source. */
  convert(
    ownerId: string,
    notebookId: string,
    notes: readonly NoteRecord[],
    requestId: string,
  ): Promise<SourceDto> {
    const key = `${notebookId}:${requestId}`;
    const running = this.inFlight.get(key);
    if (running) return running;
    const started = this.convertOnce(ownerId, notebookId, notes, requestId).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, started);
    return started;
  }

  private async convertOnce(
    ownerId: string,
    notebookId: string,
    notes: readonly NoteRecord[],
    requestId: string,
  ): Promise<SourceDto> {
    const prior = await findNoteConversionAttempt(this.database, notebookId, requestId);
    if (prior) return getNotebookSource(this.database, ownerId, notebookId, prior);

    if (notes.length === 0 || notes.every((n) => n.content_md.trim() === "")) {
      throw new CurationError("EmptyNoteContent", "The selected notes have no content to convert");
    }
    const guestLimits = await this.guestQuota?.getLimitsForUser(ownerId);
    const maxBytes = guestLimits
      ? Math.min(NOTE_SOURCE_MAX_BYTES, guestLimits.maxSourceBytes)
      : NOTE_SOURCE_MAX_BYTES;
    const maxWords = guestLimits
      ? Math.min(NOTE_SOURCE_MAX_WORDS, guestLimits.maxSourceWords)
      : NOTE_SOURCE_MAX_WORDS;
    const markdown = composeNoteMarkdown(notes);
    if (Buffer.byteLength(markdown, "utf8") > maxBytes) {
      throw new AppError(
        "SourceOversized",
        422,
        `Combined notes exceed ${maxBytes.toLocaleString("en-US")} bytes`,
      );
    }
    if (countNoteWords(markdown) > maxWords) {
      throw new AppError(
        "SourceOversizedWords",
        422,
        `Combined notes exceed ${maxWords.toLocaleString("en-US")} words`,
      );
    }
    const origins: NoteSourceOrigin[] = notes.map((n) => ({
      note_id: n.id,
      revision: n.revision,
      title: n.title,
    }));
    try {
      const created = await this.store.create(ownerId, notebookId, {
        title: noteSourceTitle(notes.map((n) => n.title)),
        markdown,
        origin_notes: origins,
        origin_citations: notes.flatMap((n) => n.citations),
        attempt_id: requestId,
      });
      const source = await getNotebookSource(this.database, ownerId, notebookId, created.id);
      recordUsage({
        action: "source.added",
        notebookId,
        userId: ownerId,
        outcome: "none",
        mediaType: source.media_type,
      });
      return source;
    } catch (err) {
      if (err instanceof NoteSourceIngestionError) {
        throw new AppError("RetryableFailure", 503, err.message);
      }
      throw err;
    }
  }
}
