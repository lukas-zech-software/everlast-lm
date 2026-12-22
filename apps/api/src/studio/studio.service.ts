import { recordUsage } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional, type BeforeApplicationShutdown } from "@nestjs/common";
import {
  AppError,
  countCodePoints,
  InvalidStudioTransitionError,
  CurationError,
  SourceSnapshotInvalidError,
  StudioParamsError,
  type Citation,
  type GuestQuotaGate,
  type StudioGeneratorPlugin,
  type EndpointResponse,
  type ParsedCreateStudioArtifactBody,
  type ParsedRetryStudioArtifactBody,
  type StudioReportPayload,
} from "@everlast-lm/contracts";
import {
  captureScopeSnapshot,
  getSnapshotChunksByIds,
  hydrateNoteDto,
  isUuid,
  listSources,
  saveResponseNote,
  StudioRequestConflictError,
  StudioRetryNotAllowedError,
  toStudioArtifactDto,
  toStudioArtifactSummaryDto,
  touchNotebookContentModified,
  type Database,
  type Pool,
  type StudioArtifactRecord,
} from "@everlast-lm/db";
import { RequestValidationError } from "../common/error-envelope.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { NoteSourceService } from "../notes/note-source.service.ts";
import { recordNoteSaved } from "../notes/note-usage.ts";
import { EffectiveLanguageService } from "../preferences/effective-language.service.ts";
import {
  genericTitle,
  redactUnavailableTitles,
  unavailableReason,
} from "./artifact-availability.ts";
import type { InlineStudioRuntime } from "./studio-runtime.ts";

/**
 * Studio job workflows (FR-ST-08/10/11/18, FR-NM-03, C-02, C-03, D16; [018-curation-text-studio] T053,
 * [019-multimodal-analytics] T042). Submit
 * and retry capture the explicit `(source_id, revision)` snapshot and the effective output language, create one
 * `Queued` artifact per client `request_id` and hand it to the injected dispatcher (inline runner, D16). Every
 * write advances the notebook's modified time. All registered plugins are accepted
 * ([020-active-learning-cutover] T004).
 */

/** The inline Studio runtime ports (repository, registry, dispatcher, access verifier) wired by `StudioModule`. */
export const STUDIO_RUNTIME = Symbol("STUDIO_RUNTIME");

/** Bounded wait for running reports on shutdown; the next start's D16 sweep fails anything left. */
const SHUTDOWN_DRAIN_MS = 5_000;

export interface StudioCaller {
  userId: string;
  notebookId: string;
  acceptLanguage?: string | undefined;
}

function jobParams(body: ParsedCreateStudioArtifactBody) {
  switch (body.plugin_type) {
    case "report": {
      return { params: { custom_prompt: body.custom_prompt }, field: "custom_prompt" };
    }
    case "mindmap": {
      return { params: {}, field: "subtype" };
    }
    case "data_table": {
      return {
        params: { focus_prompt: body.focus_prompt, schema_id: body.schema_id },
        field: "focus_prompt",
      };
    }
    case "flashcards": {
      const { difficulty, card_count, focus_prompt } = body;
      return { params: { difficulty, card_count, focus_prompt }, field: "focus_prompt" };
    }
    case "quiz": {
      const { difficulty, question_count, focus_prompt } = body;
      return { params: { difficulty, question_count, focus_prompt }, field: "focus_prompt" };
    }
    case "learning_overview": {
      const { section_count, focus_prompt } = body;
      return { params: { section_count, focus_prompt }, field: "focus_prompt" };
    }
    case "slide_deck": {
      const { slide_count, focus_prompt } = body;
      return { params: { slide_count, focus_prompt }, field: "focus_prompt" };
    }
    case "infographic": {
      const { style, focus_prompt } = body;
      return { params: { style, focus_prompt }, field: "focus_prompt" };
    }
  }
}

@Injectable()
export class StudioService implements BeforeApplicationShutdown {
  private readonly database: Database;
  private readonly pool: Pool;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(STUDIO_RUNTIME) private readonly runtime: InlineStudioRuntime,
    private readonly languages: EffectiveLanguageService,
    private readonly noteSources: NoteSourceService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {
    this.database = connection.database;
    this.pool = connection.pool;
  }

  private get repo(): InlineStudioRuntime["repo"] {
    return this.runtime.repo;
  }

  private get registry(): InlineStudioRuntime["registry"] {
    return this.runtime.registry;
  }

  private get dispatcher(): InlineStudioRuntime["dispatcher"] {
    return this.runtime.dispatcher;
  }

  async beforeApplicationShutdown(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      this.dispatcher.idle(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SHUTDOWN_DRAIN_MS);
        timer.unref();
      }),
    ]);
    clearTimeout(timer);
  }

  private async touch(notebookId: string): Promise<void> {
    await touchNotebookContentModified(this.database, notebookId);
  }

  private async owned(caller: StudioCaller, artifactId: string): Promise<StudioArtifactRecord> {
    const row = isUuid(artifactId)
      ? await this.repo.get(caller.notebookId, caller.userId, artifactId)
      : null;
    if (!row) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    return row;
  }

  private language(caller: StudioCaller, explicit: string | undefined): Promise<string> {
    return this.languages.resolve({
      userId: caller.userId,
      notebookId: caller.notebookId,
      jobLanguage: explicit,
      acceptLanguage: caller.acceptLanguage,
    });
  }

  /** Inserts once per `request_id`; a replay (also a concurrent one) returns the first artifact, never a second job. */
  private async createOnce(
    caller: StudioCaller,
    requestId: string,
    insert: () => Promise<StudioArtifactRecord>,
  ): Promise<EndpointResponse<"createStudioArtifact">> {
    const prior = await this.repo.findByRequestId(caller.notebookId, caller.userId, requestId);
    if (prior) return this.visibleArtifact(caller, prior);
    let row: StudioArtifactRecord;
    try {
      row = await insert();
    } catch (err) {
      if (!(err instanceof StudioRequestConflictError)) throw err;
      const winner = await this.repo.findByRequestId(caller.notebookId, caller.userId, requestId);
      if (!winner) throw err;
      return this.visibleArtifact(caller, winner);
    }
    await this.dispatcher.enqueue(row.id, caller.userId);
    await this.touch(caller.notebookId);
    recordUsage({
      action: "studio.requested",
      notebookId: caller.notebookId,
      userId: caller.userId,
      outcome: "none",
      artifactType: row.plugin_type,
    });
    return { artifact: toStudioArtifactDto(row) };
  }

  private async enforceGuestCreateLimits(
    userId: string,
    pluginType: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (!this.guestQuota) return;
    const limits = await this.guestQuota.getLimitsForUser(userId);
    if (!limits) return;
    let promptValue: string | undefined;
    if (typeof params.custom_prompt === "string") {
      promptValue = params.custom_prompt;
    } else if (typeof params.focus_prompt === "string") {
      promptValue = params.focus_prompt;
    }
    if (promptValue && countCodePoints(promptValue.trim()) > limits.maxPromptChars) {
      throw new AppError(
        "GuestPromptTooLong",
        422,
        `Prompt exceeds the demo limit of ${limits.maxPromptChars} characters.`,
        { details: { max_prompt_chars: limits.maxPromptChars } },
      );
    }
    // Fail fast on exhausted guest quota before enqueueing a doomed artifact.
    const probe = await this.guestQuota.reserveAiCall({
      userId,
      feature: pluginType,
      mode: "interactive",
    });
    if (probe && probe !== "exhausted") {
      await this.guestQuota.releaseAiCall(probe.reservationId).catch(() => undefined);
    }
  }

  async create(
    caller: StudioCaller,
    body: ParsedCreateStudioArtifactBody,
  ): Promise<EndpointResponse<"createStudioArtifact">> {
    const prior = await this.repo.findByRequestId(
      caller.notebookId,
      caller.userId,
      body.request_id,
    );
    if (prior) return this.visibleArtifact(caller, prior);
    const { params, field } = jobParams(body);
    await this.enforceGuestCreateLimits(caller.userId, body.plugin_type, params);
    const snapshot = (
      await captureScopeSnapshot(
        this.pool,
        caller.userId,
        caller.notebookId,
        body.active_source_ids,
      )
    ).sources;
    const outputLanguage = await this.language(caller, body.output_language);
    let plan: ReturnType<StudioGeneratorPlugin["triggerJob"]>;
    try {
      plan = this.registry.get(body.plugin_type).triggerJob({
        notebook_id: caller.notebookId,
        subtype: body.subtype,
        params,
        snapshot,
        output_language: outputLanguage,
      });
    } catch (err) {
      if (err instanceof StudioParamsError) {
        throw new RequestValidationError([{ path: [field], message: err.message }]);
      }
      throw err;
    }
    return this.createOnce(caller, body.request_id, () =>
      this.repo.createQueued({
        notebook_id: caller.notebookId,
        owner_id: caller.userId,
        plugin_type: body.plugin_type,
        subtype: body.subtype,
        title: plan.title,
        params_json: plan.params_json,
        snapshot,
        output_language: outputLanguage,
        request_id: body.request_id,
      }),
    );
  }

  private verifier(caller: StudioCaller) {
    return (snapshot: StudioArtifactRecord["source_revisions_snapshot"]) =>
      this.runtime.access.verifySnapshot(caller.userId, caller.notebookId, snapshot);
  }

  async list(caller: StudioCaller): Promise<EndpointResponse<"listStudioArtifacts">> {
    const rows = await this.repo.list(caller.notebookId, caller.userId);
    const visible = await redactUnavailableTitles(rows, this.verifier(caller));
    return { artifacts: visible.map(toStudioArtifactSummaryDto) };
  }

  async get(
    caller: StudioCaller,
    artifactId: string,
  ): Promise<EndpointResponse<"getStudioArtifact">> {
    return this.visibleArtifact(caller, await this.owned(caller, artifactId));
  }

  private async visibleArtifact(
    caller: StudioCaller,
    row: StudioArtifactRecord,
  ): Promise<EndpointResponse<"getStudioArtifact">> {
    const unavailable =
      row.status === "Completed" ? await unavailableReason(row, this.verifier(caller)) : undefined;
    if (!unavailable) return { artifact: toStudioArtifactDto(row) };
    const title = row.plugin_type === "report" ? row.title : genericTitle(row.plugin_type);
    const redacted = { ...row, title, payload_json: null };
    return { artifact: toStudioArtifactDto(redacted), unavailable };
  }

  /** Every durable kind; reports have no cancel action (FR-ST-10). */
  async cancel(
    caller: StudioCaller,
    artifactId: string,
  ): Promise<EndpointResponse<"cancelStudioArtifact">> {
    const row = await this.owned(caller, artifactId);
    if (row.plugin_type === "report") {
      throw new CurationError("ArtifactNotFound", "Reports cannot be cancelled");
    }
    const active = row.status === "Queued" || row.status === "Running";
    const cancelled = active
      ? await this.runtime.cancel(row.id).catch((err: unknown) => {
          if (!(err instanceof InvalidStudioTransitionError)) throw err;
          return row;
        })
      : row;
    if (!active || cancelled.status !== "Cancelled") {
      throw new CurationError("CancelNotAllowed", "Only a queued or running job can be cancelled");
    }
    await this.touch(caller.notebookId);
    return { artifact: toStudioArtifactDto(cancelled) };
  }

  async remove(caller: StudioCaller, artifactId: string): Promise<void> {
    const deleted =
      isUuid(artifactId) && (await this.repo.delete(caller.notebookId, caller.userId, artifactId));
    if (!deleted) throw new CurationError("ArtifactNotFound", "Studio artifact not found");
    await this.touch(caller.notebookId);
  }

  /** C-03: a new attempt of a `Failed` or `Cancelled` artifact with fresh authorization, scope and language. */
  async retry(
    caller: StudioCaller,
    artifactId: string,
    body: ParsedRetryStudioArtifactBody,
  ): Promise<EndpointResponse<"retryStudioArtifact">> {
    const prior = await this.repo.findByRequestId(
      caller.notebookId,
      caller.userId,
      body.request_id,
    );
    if (prior) return this.visibleArtifact(caller, prior);
    const previous = await this.owned(caller, artifactId);
    if (previous.status !== "Failed" && previous.status !== "Cancelled") {
      throw new CurationError("RetryNotAllowed", "Only a failed or cancelled job can be retried");
    }
    const snapshot = (
      await captureScopeSnapshot(
        this.pool,
        caller.userId,
        caller.notebookId,
        body.active_source_ids,
      )
    ).sources;
    const outputLanguage = await this.language(caller, body.output_language);
    return this.createOnce(caller, body.request_id, async () => {
      try {
        return await this.repo.createRetry({
          previous_id: previous.id,
          owner_id: caller.userId,
          snapshot,
          output_language: outputLanguage,
          request_id: body.request_id,
        });
      } catch (err) {
        if (err instanceof StudioRetryNotAllowedError) {
          throw new CurationError("RetryNotAllowed", "Only a Failed artifact can be retried");
        }
        throw err;
      }
    });
  }

  /**
   * FR-ST-10 → FR-NM-03: the Completed report becomes a read-only saved note (idempotent per artifact, citations
   * resolved against its captured snapshot), and that note is converted through the shared note-source path
   * (quota, limits, `request_id` replay).
   */
  async convertToSource(
    caller: StudioCaller,
    artifactId: string,
    requestId: string,
  ): Promise<EndpointResponse<"convertArtifactToSource">> {
    const row = await this.owned(caller, artifactId);
    if (row.plugin_type !== "report" || row.status !== "Completed" || row.payload_json === null) {
      throw new CurationError("ArtifactNotCompleted", "Only a Completed report can be converted");
    }
    const snapshot = row.source_revisions_snapshot;
    await this.runtime.access.verifySnapshot(caller.userId, caller.notebookId, snapshot);
    const payload = row.payload_json as StudioReportPayload;
    const citations = await this.resolveCitations(caller, snapshot, payload);
    const saved = await saveResponseNote(this.database, caller.userId, caller.notebookId, {
      message_id: row.id,
      content: payload.content_md,
      citations,
      title: row.title,
    });
    if (saved.created) recordNoteSaved(caller.userId, caller.notebookId);
    const source = await this.noteSources.convert(
      caller.userId,
      caller.notebookId,
      [saved.note],
      requestId,
    );
    await this.touch(caller.notebookId);
    return { note: await hydrateNoteDto(this.database, saved.note), source };
  }

  private async resolveCitations(
    caller: StudioCaller,
    snapshot: StudioArtifactRecord["source_revisions_snapshot"],
    payload: StudioReportPayload,
  ): Promise<Citation[]> {
    const scope = { notebook_id: caller.notebookId, owner_id: caller.userId, sources: snapshot };
    const [chunks, sources] = await Promise.all([
      getSnapshotChunksByIds(
        this.pool,
        scope,
        payload.citations.map((c) => c.chunk_id),
      ),
      listSources(this.pool, caller.userId, caller.notebookId),
    ]);
    const chunkById = new Map(chunks.map((c) => [c.chunk_id, c]));
    const titleById = new Map(sources.map((x) => [x.id, x.title]));
    return payload.citations.map((c) => {
      const chunk = chunkById.get(c.chunk_id);
      const title = titleById.get(c.source_id);
      if (!chunk || !title) {
        throw new SourceSnapshotInvalidError(
          "A cited source of this report is no longer available",
        );
      }
      return {
        badge_number: c.badge_number,
        source_id: c.source_id,
        source_title: title,
        chunk_id: c.chunk_id,
        snippet: c.snippet,
        locator: chunk.locator,
      };
    });
  }
}
