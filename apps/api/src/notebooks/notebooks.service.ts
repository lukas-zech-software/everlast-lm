import { recordUsage } from "@everlast-lm/telemetry";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { ActiveGenerations } from "../common/active-generations.ts";
import {
  AppError,
  CurationError,
  IdempotencyKeySchema,
  SetNotebookIconBodySchema,
  type EndpointResponse,
  type GuestQuotaGate,
  type ParsedCreateNotebookBody,
} from "@everlast-lm/contracts";
import {
  createNotebook,
  deleteNotebook,
  getNotebook,
  getNotebookDeletion,
  listNotebooks,
  readNotebookQuota,
  recordNotebookOpened,
  renameNotebook,
  setNotebookIconRecord,
  type Database,
} from "@everlast-lm/db";
import { JOB_NOTIFIER, type JobNotifier } from "../cloud/tokens.ts";
import type { AuthenticatedUser } from "../common/current-user.decorator.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";

/**
 * Notebook workflows (FR-WM-01, FR-WM-04, FR-WM-07): applies the configured limits, checks the idempotency key and
 * composes `{ notebook, quota }`. The repository (adapter) owns SQL and transactions (CC-09).
 */

type DropDb<F> = F extends (db: Database, ...args: infer A) => infer R ? (...args: A) => R : never;

/** Repository port bound to the database (overridable in tests). */
export interface NotebookRepository {
  createNotebook: DropDb<typeof createNotebook>;
  listNotebooks: DropDb<typeof listNotebooks>;
  getNotebook: DropDb<typeof getNotebook>;
  renameNotebook: DropDb<typeof renameNotebook>;
  deleteNotebook: DropDb<typeof deleteNotebook>;
  readNotebookQuota: DropDb<typeof readNotebookQuota>;
  getNotebookDeletion: DropDb<typeof getNotebookDeletion>;
  setNotebookIconRecord: DropDb<typeof setNotebookIconRecord>;
  recordNotebookOpened: DropDb<typeof recordNotebookOpened>;
}

export const NOTEBOOK_REPOSITORY = Symbol("NOTEBOOK_REPOSITORY");
export const NOTEBOOK_LIMITS = Symbol("NOTEBOOK_LIMITS");

export interface NotebookLimits {
  notebookLimit: number;
  sourceLimit: number;
}

export function bindNotebookRepository(database: Database): NotebookRepository {
  return {
    createNotebook: (...args) => createNotebook(database, ...args),
    listNotebooks: (...args) => listNotebooks(database, ...args),
    getNotebook: (...args) => getNotebook(database, ...args),
    renameNotebook: (...args) => renameNotebook(database, ...args),
    deleteNotebook: (...args) => deleteNotebook(database, ...args),
    readNotebookQuota: (...args) => readNotebookQuota(database, ...args),
    getNotebookDeletion: (...args) => getNotebookDeletion(database, ...args),
    setNotebookIconRecord: (...args) => setNotebookIconRecord(database, ...args),
    recordNotebookOpened: (...args) => recordNotebookOpened(database, ...args),
  };
}

@Injectable()
export class NotebooksService {
  constructor(
    @Inject(NOTEBOOK_REPOSITORY) private readonly repository: NotebookRepository,
    @Inject(NOTEBOOK_LIMITS) private readonly limits: NotebookLimits,
    private readonly generations: ActiveGenerations,
    @Inject(JOB_NOTIFIER) private readonly notifyJobs: JobNotifier,
    @Optional() @Inject(GUEST_QUOTA_GATE) private readonly guestQuota?: GuestQuotaGate,
  ) {}

  private async effectiveLimits(userId: string): Promise<NotebookLimits> {
    const guestLimits = await this.guestQuota?.getLimitsForUser(userId);
    if (!guestLimits) return this.limits;
    return {
      notebookLimit: Math.min(this.limits.notebookLimit, guestLimits.maxNotebooks),
      sourceLimit: Math.min(this.limits.sourceLimit, guestLimits.maxSourcesPerNotebook),
    };
  }

  async list(user: AuthenticatedUser): Promise<EndpointResponse<"listNotebooks">> {
    const limits = await this.effectiveLimits(user.userId);
    return this.repository.listNotebooks(user.userId, { notebookLimit: limits.notebookLimit });
  }

  async create(
    user: AuthenticatedUser,
    body: ParsedCreateNotebookBody,
    idempotencyKey: string | undefined,
  ): Promise<EndpointResponse<"createNotebook">> {
    if (idempotencyKey !== undefined && !IdempotencyKeySchema.safeParse(idempotencyKey).success) {
      throw new AppError("ValidationFailed", 422, "Idempotency-Key must be a UUID");
    }
    const limits = await this.effectiveLimits(user.userId);
    const { notebook, replayed } = await this.repository.createNotebook(
      user.userId,
      { title: body.title },
      { idempotencyKey, notebookLimit: limits.notebookLimit },
    );
    if (!replayed) {
      recordUsage({
        action: "notebook.created",
        notebookId: notebook.id,
        userId: user.userId,
        outcome: "none",
      });
    }
    return { notebook };
  }

  async get(user: AuthenticatedUser, notebookId: string): Promise<EndpointResponse<"getNotebook">> {
    const notebook = await this.repository.getNotebook(user.userId, notebookId);
    const limits = await this.effectiveLimits(user.userId);
    const quota = await this.repository.readNotebookQuota(user.userId, notebookId, limits);
    return { notebook, quota };
  }

  async rename(
    user: AuthenticatedUser,
    notebookId: string,
    title: string,
  ): Promise<EndpointResponse<"renameNotebook">> {
    return { notebook: await this.repository.renameNotebook(user.userId, notebookId, title) };
  }

  async delete(
    user: AuthenticatedUser,
    notebookId: string,
  ): Promise<EndpointResponse<"deleteNotebook">> {
    const deletion = await this.repository.deleteNotebook(user.userId, notebookId);
    // FR-GC-08: stop running turns and their sandboxes; the database fence already blocks publication.
    this.generations.abortNotebook(notebookId);
    this.notifyJobs();
    recordUsage({ action: "notebook.deleted", notebookId, userId: user.userId, outcome: "none" });
    return deletion;
  }

  async quota(
    user: AuthenticatedUser,
    notebookId: string,
  ): Promise<EndpointResponse<"getNotebookQuota">> {
    const limits = await this.effectiveLimits(user.userId);
    return this.repository.readNotebookQuota(user.userId, notebookId, limits);
  }

  /** FR-WM-02: one emoji grapheme cluster becomes the custom icon; `updated_at` stays (not a content change). */
  async setIcon(
    user: AuthenticatedUser,
    notebookId: string,
    raw: unknown,
  ): Promise<EndpointResponse<"setNotebookIcon">> {
    const parsed = SetNotebookIconBodySchema.safeParse(raw);
    if (!parsed.success) {
      throw new CurationError("InvalidEmoji", "Icon must be exactly one emoji");
    }
    await this.repository.setNotebookIconRecord(notebookId, parsed.data.icon_emoji);
    return { notebook: await this.repository.getNotebook(user.userId, notebookId) };
  }

  /** FR-WM-03: the `recent` sort key; never changes `updated_at`. */
  async opened(user: AuthenticatedUser, notebookId: string): Promise<void> {
    await this.repository.recordNotebookOpened(user.userId, notebookId);
    recordUsage({ action: "notebook.opened", notebookId, userId: user.userId, outcome: "none" });
  }

  deletion(
    user: AuthenticatedUser,
    deletionId: string,
  ): Promise<EndpointResponse<"getNotebookDeletion">> {
    return this.repository.getNotebookDeletion(user.userId, deletionId);
  }
}
