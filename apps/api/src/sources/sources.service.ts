import { recordUsage } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type { ObjectStorage } from "@everlast-lm/cloud";
import {
  AppError,
  DEFAULT_COPIED_TEXT_TITLE,
  GUEST_FILE_TYPE_MESSAGE,
  MAX_SOURCE_BYTES,
  MAX_SOURCE_WORDS,
  UNSUPPORTED_UPLOAD_MESSAGE,
  countWords,
  isAudioMediaType,
  uploadMediaTypeForFileName,
  type EndpointBody,
  type EndpointResponse,
  type GuestQuotaGate,
  type InitSourceUploadItem,
  type InitSourceUploadResult,
} from "@everlast-lm/contracts";
import {
  UPLOAD_EXPIRED_CODE,
  UPLOAD_EXPIRED_MESSAGE,
  acceptReceivedSource,
  admitLinkedImport,
  deleteSource as deleteSourceRecord,
  dismissSourceError,
  failSource,
  getNotebookSource,
  getSource,
  getSourceOperation as getSourceOperationRecord,
  listNotebookSources,
  readSourceForInspection,
  renameSource as renameSourceRecord,
  requestSourceSync,
  reserveSources,
  toSourceDto,
  touchNotebookContentModified,
  type AdmissionEntry,
  type Database,
  type SourceRecord,
  type Pool,
} from "@everlast-lm/db";
import { JOB_NOTIFIER, OBJECT_STORAGE, type JobNotifier } from "../cloud/tokens.ts";
import type { AuthenticatedUser } from "../common/current-user.decorator.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE_CONNECTION, type DatabaseConnection } from "../database/database.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import { MediaService } from "../media/media.service.ts";

/**
 * Source ingestion & quota workflow (FR-SI-01 Subset A, FR-WM-07, C-01).
 * Atomic slot reservation and state transitions happen in `packages/db` under notebook/source locks.
 */

const COPIED_TEXT_STORE_FAILED_MESSAGE = "The pasted text could not be stored. Please try again.";

/** Maps a per-item admission error to its contract status (`contracts/http-api.md`). */
function admissionErrorStatus(code: string): number {
  if (code === "SourceQuotaExceeded") return 409;
  if (code === "InvalidScope") return 403;
  return 422;
}

/** `source.added` after the source was admitted and committed (FR-022); rejected uploads never reach it. */
function recordSourceAdded(
  user: AuthenticatedUser,
  source: { notebook_id: string; media_type: string },
): void {
  recordUsage({
    action: "source.added",
    notebookId: source.notebook_id,
    userId: user.userId,
    outcome: "none",
    mediaType: source.media_type,
  });
}

export function rawObjectName(notebookId: string, sourceId: string): string {
  return `notebooks/${notebookId}/sources/${sourceId}/raw`;
}

function partitionUploadFiles(
  files: readonly InitSourceUploadItem[],
  { maxBytes, isGuest }: { maxBytes: number; isGuest: boolean },
): {
  items: InitSourceUploadResult[];
  admissible: Array<{ index: number; entry: AdmissionEntry }>;
} {
  const items = new Array<InitSourceUploadResult>(files.length);
  const admissible: Array<{ index: number; entry: AdmissionEntry }> = [];
  for (const [index, file] of files.entries()) {
    const mediaType = uploadMediaTypeForFileName(file.file_name);
    if (!mediaType) {
      items[index] = {
        attempt_id: file.attempt_id,
        admitted: false,
        error: { code: "UnsupportedMediaType", message: UNSUPPORTED_UPLOAD_MESSAGE },
      };
    } else if (isGuest && isAudioMediaType(mediaType)) {
      items[index] = {
        attempt_id: file.attempt_id,
        admitted: false,
        error: { code: "GuestFileTypeUnavailable", message: GUEST_FILE_TYPE_MESSAGE },
      };
    } else if (file.declared_bytes > maxBytes) {
      items[index] = {
        attempt_id: file.attempt_id,
        admitted: false,
        error: {
          code: "SourceOversized",
          message: `File exceeds the ${Math.round(maxBytes / 1_000_000)} MB limit`,
        },
      };
    } else {
      admissible.push({
        index,
        entry: {
          attempt_id: file.attempt_id,
          title: file.file_name.trim(),
          media_type: mediaType,
          declared_bytes: file.declared_bytes,
        },
      });
    }
  }
  return { items, admissible };
}

@Injectable()
export class SourcesStorageDeps {
  constructor(
    @Inject(OBJECT_STORAGE) readonly storage: ObjectStorage,
    @Inject(JOB_NOTIFIER) readonly notifyJobs: JobNotifier,
  ) {}
}

@Injectable()
export class SourcesService {
  private readonly pool: Pool;
  private readonly database: Database;
  private readonly storage: ObjectStorage;
  private readonly notifyJobs: JobNotifier;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_CONFIG) private readonly config: ApiConfig,
    storageDeps: SourcesStorageDeps,
    private readonly media: MediaService,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {
    this.pool = connection.pool;
    this.database = connection.database;
    this.storage = storageDeps.storage;
    this.notifyJobs = storageDeps.notifyJobs;
  }

  private async effectiveSourceLimits(userId: string): Promise<{
    sourceLimit: number;
    maxBytes: number;
    maxWords: number;
    isGuest: boolean;
  }> {
    const guestLimits = await this.guestQuota?.getLimitsForUser(userId);
    if (!guestLimits) {
      return {
        sourceLimit: this.config.sourceLimit,
        maxBytes: MAX_SOURCE_BYTES,
        maxWords: MAX_SOURCE_WORDS,
        isGuest: false,
      };
    }
    return {
      sourceLimit: Math.min(this.config.sourceLimit, guestLimits.maxSourcesPerNotebook),
      maxBytes: Math.min(MAX_SOURCE_BYTES, guestLimits.maxSourceBytes),
      maxWords: Math.min(MAX_SOURCE_WORDS, guestLimits.maxSourceWords),
      isGuest: true,
    };
  }

  async list(
    user: AuthenticatedUser,
    notebookId: string,
  ): Promise<EndpointResponse<"listSources">> {
    const sources = await listNotebookSources(this.database, user.userId, notebookId);
    return { sources };
  }

  async get(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
  ): Promise<EndpointResponse<"getSource">> {
    const source = await getNotebookSource(this.database, user.userId, notebookId, sourceId);
    return { source };
  }

  private async buildUploadResult(
    notebookId: string,
    result: Awaited<ReturnType<typeof reserveSources>>[number],
    maxBytes: number,
  ): Promise<InitSourceUploadResult> {
    const item: InitSourceUploadResult = {
      attempt_id: result.attempt_id,
      admitted: result.admitted,
      ...(result.source ? { source: toSourceDto(result.source) } : {}),
      ...(result.error ? { error: result.error } : {}),
    };
    if (result.source?.failure_code === UPLOAD_EXPIRED_CODE) {
      return { ...item, error: { code: UPLOAD_EXPIRED_CODE, message: UPLOAD_EXPIRED_MESSAGE } };
    }
    if (result.admitted && result.source?.status === "Uploading") {
      const expiresAt = new Date(result.source.upload_expires_at ?? 0);
      if (expiresAt.getTime() <= Date.now()) {
        return {
          ...item,
          admitted: false,
          error: { code: UPLOAD_EXPIRED_CODE, message: UPLOAD_EXPIRED_MESSAGE },
        };
      }
      item.upload = await this.storage.createUploadUrl(
        rawObjectName(notebookId, result.source.id),
        {
          contentType: result.source.media_type,
          maxBytes,
          expiresAt,
        },
      );
    }
    return item;
  }

  async initUploads(
    user: AuthenticatedUser,
    notebookId: string,
    files: readonly InitSourceUploadItem[],
  ): Promise<EndpointResponse<"initSourceUploads">> {
    const limits = await this.effectiveSourceLimits(user.userId);
    const { items, admissible } = partitionUploadFiles(files, limits);
    if (admissible.length === 0) return { items };

    const results = await reserveSources(
      this.pool,
      user.userId,
      notebookId,
      admissible.map((a) => a.entry),
      { sourceLimit: limits.sourceLimit, onExpiredUploads: this.notifyJobs },
    );
    for (const [i, result] of results.entries()) {
      const targetIndex = admissible[i]?.index;
      if (targetIndex !== undefined) {
        items[targetIndex] = await this.buildUploadResult(notebookId, result, limits.maxBytes);
      }
    }
    return { items };
  }

  async completeUpload(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
    attemptId: string,
  ): Promise<EndpointResponse<"completeSourceUpload">> {
    const source = await getSource(this.pool, user.userId, notebookId, sourceId);
    if (source.attempt_id !== attemptId) {
      throw new AppError("ValidationFailed", 409, "attempt_id does not match this source");
    }
    if (source.status !== "Uploading") {
      return { source: toSourceDto(source) };
    }
    const objectName = rawObjectName(source.notebook_id, source.id);
    const metadata = await this.storage.stat(objectName);
    if (!metadata) {
      throw new AppError("ValidationFailed", 409, "Upload has not been received");
    }
    const outcome = await acceptReceivedSource(this.pool, {
      sourceId: source.id,
      attemptId: source.attempt_id,
      actualBytes: metadata.size,
      objectName,
      objectGeneration: metadata.generation,
    });
    if (outcome.outcome === "rejected") {
      if (outcome.reason === "fenced") {
        throw new AppError("NotebookNotFound", 404, "Notebook no longer exists");
      }
      const current = await getSource(this.pool, user.userId, notebookId, sourceId);
      return { source: toSourceDto(current) };
    }
    if (outcome.outcome === "failed") {
      const versions = await this.storage.listVersions(
        `notebooks/${source.notebook_id}/sources/${source.id}/`,
      );
      for (const version of versions) {
        await this.storage.deleteVersion(version.name, version.generation).catch(() => undefined);
      }
    } else {
      this.notifyJobs();
      recordSourceAdded(user, outcome.source);
    }
    return { source: toSourceDto(outcome.source) };
  }

  async createCopiedText(
    user: AuthenticatedUser,
    notebookId: string,
    input: { attempt_id: string; text: string },
  ): Promise<EndpointResponse<"createCopiedTextSource">> {
    if (input.text.trim().length < 1) {
      throw new AppError(
        "ValidationFailed",
        422,
        "Pasted text must contain at least one character",
      );
    }
    const limits = await this.effectiveSourceLimits(user.userId);
    const bytes = Buffer.from(input.text, "utf8");
    if (bytes.length > limits.maxBytes) {
      throw new AppError(
        "SourceOversized",
        413,
        `Exceeds ${limits.maxBytes.toLocaleString("en-US")} bytes limit`,
      );
    }
    if (countWords(input.text) > limits.maxWords) {
      throw new AppError(
        "SourceOversizedWords",
        422,
        `Exceeds ${limits.maxWords.toLocaleString("en-US")} words limit`,
      );
    }
    const [result] = await reserveSources(
      this.pool,
      user.userId,
      notebookId,
      [
        {
          attempt_id: input.attempt_id,
          title: DEFAULT_COPIED_TEXT_TITLE,
          media_type: "copied_text",
          declared_bytes: bytes.length,
        },
      ],
      {
        sourceLimit: limits.sourceLimit,
        uploadTtlSeconds: null,
        onExpiredUploads: this.notifyJobs,
      },
    );
    // An attempt replay returns its existing row, including a Failed one (idempotent `attempt_id`).
    if (!result?.source) {
      const error = result?.error ?? {
        code: "SourceQuotaExceeded",
        message: "Source limit reached",
      };
      throw new AppError(
        error.code as AppError["code"],
        admissionErrorStatus(error.code),
        error.message,
      );
    }
    let source = result.source;
    if (source.status === "Uploading") {
      source = await this.storeCopiedText(user, source, bytes);
    }
    return { source: toSourceDto(source) };
  }

  /**
   * Writes the reserved copied text and hands it to ingestion. Any failure releases the reserved slot (the row
   * becomes a dismissible Failed row) so a storage or database outage cannot leak quota (FR-WM-07).
   */
  private async storeCopiedText(
    user: AuthenticatedUser,
    source: SourceRecord,
    bytes: Buffer,
  ): Promise<SourceRecord> {
    const objectName = rawObjectName(source.notebook_id, source.id);
    try {
      const written = await this.storage.write(objectName, bytes, "text/plain; charset=utf-8");
      const outcome = await acceptReceivedSource(this.pool, {
        sourceId: source.id,
        attemptId: source.attempt_id,
        actualBytes: written.size,
        objectName,
        objectGeneration: written.generation,
      });
      if (outcome.outcome === "processing") {
        this.notifyJobs();
        recordSourceAdded(user, outcome.source);
        return outcome.source;
      }
      return outcome.outcome === "failed" ? outcome.source : source;
    } catch (err) {
      const released = await failSource(this.pool, {
        sourceId: source.id,
        attemptId: source.attempt_id,
        code: "StorageUnavailable",
        message: COPIED_TEXT_STORE_FAILED_MESSAGE,
      }).catch(() => false);
      throw new AppError("RetryableFailure", 503, COPIED_TEXT_STORE_FAILED_MESSAGE, {
        cause: released ? err : new Error("slot release failed", { cause: err }),
      });
    }
  }

  async importLinked(
    user: AuthenticatedUser,
    notebookId: string,
    rawBody: unknown,
  ): Promise<EndpointResponse<"importSource">> {
    const limits = await this.effectiveSourceLimits(user.userId);
    const result = await admitLinkedImport(this.pool, user.userId, notebookId, rawBody, {
      sourceLimit: limits.sourceLimit,
    });
    if (!result.replayed) {
      this.notifyJobs();
      await touchNotebookContentModified(this.database, notebookId);
      recordSourceAdded(user, result.source);
    }
    return {
      source_id: result.source.id,
      operation_id: result.operation.operation_id,
      status: "Processing",
    };
  }

  async rename(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
    rawBody: unknown,
  ): Promise<EndpointResponse<"renameSource">> {
    await getSource(this.pool, user.userId, notebookId, sourceId);
    const source = await renameSourceRecord(this.pool, user.userId, notebookId, sourceId, rawBody);
    await touchNotebookContentModified(this.database, notebookId);
    return { source: toSourceDto(source) };
  }

  async remove(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
  ): Promise<EndpointResponse<"deleteSource">> {
    const { media_type: mediaType } = await deleteSourceRecord(
      this.pool,
      user.userId,
      notebookId,
      sourceId,
    );
    this.notifyJobs();
    recordUsage({
      action: "source.removed",
      notebookId,
      userId: user.userId,
      outcome: "none",
      mediaType,
    });
    return undefined;
  }

  async sync(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
    input: EndpointBody<"syncSource">,
  ): Promise<EndpointResponse<"syncSource">> {
    const source = await getSource(this.pool, user.userId, notebookId, sourceId);
    const { operation, replayed } = await requestSourceSync(
      this.pool,
      user.userId,
      notebookId,
      sourceId,
      { attemptId: input.attempt_id, trigger: "manual" },
    );
    if (!replayed) {
      this.notifyJobs();
    }
    return {
      operation_id: operation.operation_id,
      source_id: operation.source_id,
      committed_revision: operation.committed_revision ?? source.active_revision ?? 1,
    };
  }

  getOperation(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
    operationId: string,
  ): Promise<EndpointResponse<"getSourceOperation">> {
    return getSourceOperationRecord(this.pool, user.userId, notebookId, sourceId, operationId);
  }

  async mediaUrl(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
  ): Promise<EndpointResponse<"getSourceMediaUrl">> {
    const source = await getSource(this.pool, user.userId, notebookId, sourceId);
    if (source.status !== "Ready" || source.active_revision === null) {
      throw new AppError("SourceNotReady", 409, "Source is not ready");
    }
    return {
      url: this.media.mediaUrlFor(
        user.userId,
        source.notebook_id,
        source.id,
        source.active_revision,
      ),
    };
  }

  async dismissError(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
  ): Promise<EndpointResponse<"dismissFailedSource">> {
    await dismissSourceError(this.pool, user.userId, notebookId, sourceId);
    this.notifyJobs();
    return undefined;
  }

  async inspectContent(
    user: AuthenticatedUser,
    notebookId: string,
    sourceId: string,
    query: { chunk_id?: string | undefined; cursor?: string | undefined },
  ): Promise<EndpointResponse<"getSourceContent">> {
    const content = await readSourceForInspection(this.pool, user.userId, notebookId, sourceId, {
      highlightChunkId: query.chunk_id,
      cursor: query.cursor,
    });
    if (content.player?.type === "audio" || content.player?.type === "video") {
      content.player = {
        type: content.player.type,
        url: this.media.mediaUrlFor(user.userId, notebookId, sourceId, content.source.revision),
        duration_ms: content.source.media_duration_ms,
      };
    }
    return content;
  }
}
