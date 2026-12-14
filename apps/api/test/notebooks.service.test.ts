import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { Test } from "@nestjs/testing";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "@everlast-lm/contracts";
import { NotebookQuotaExceededError } from "@everlast-lm/db";
import {
  NOTEBOOK_LIMITS,
  NOTEBOOK_REPOSITORY,
  NotebooksService,
  type NotebookRepository,
} from "../src/notebooks/notebooks.service.ts";
import { JOB_NOTIFIER, type JobNotifier } from "../src/cloud/tokens.ts";
import { ActiveGenerations } from "../src/common/active-generations.ts";

/** specs/016 T063 — the notebook service with an overridden repository port (FR-WM-01, FR-002). */

const USER = { userId: randomUUID(), issuer: "i", subject: "s" };
const NOTEBOOK = {
  id: randomUUID(),
  title: "T",
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:00:00.000Z",
  icon_emoji: "📓",
  icon_source: "default" as const,
  ready_source_count: 0,
  is_pinned: false,
  last_opened_at: null,
};
const QUOTA = {
  notebooks_used: 1,
  notebook_limit: 100,
  sources_used: 0,
  source_limit: 120,
  max_source_bytes: 200_000_000,
  max_source_words: 500_000,
};

async function serviceWith(
  repository: Partial<NotebookRepository>,
  notifyJobs: JobNotifier = vi.fn(),
): Promise<NotebooksService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      NotebooksService,
      ActiveGenerations,
      { provide: JOB_NOTIFIER, useValue: notifyJobs },
      { provide: NOTEBOOK_REPOSITORY, useValue: repository },
      { provide: NOTEBOOK_LIMITS, useValue: { notebookLimit: 100, sourceLimit: 120 } },
    ],
  }).compile();
  return moduleRef.get(NotebooksService);
}

describe("FR-WM-01: NotebooksService", () => {
  it("notifies the worker after the deletion repository commits (FR-WM-01)", async () => {
    const notify = vi.fn();
    const deletion = { deletion_id: randomUUID(), status: "Pending" as const };
    let complete: () => void = () => undefined;
    const promise = new Promise<typeof deletion>((resolve) => {
      complete = () => resolve(deletion);
    });
    const service = await serviceWith({ deleteNotebook: () => promise }, notify);
    const result = service.delete(USER, NOTEBOOK.id);
    expect(notify).not.toHaveBeenCalled();
    complete();
    expect(await result).toEqual(deletion);
    expect(notify).toHaveBeenCalledOnce();
  });

  it("composes { notebook, quota } with the configured source limit", async () => {
    const readNotebookQuota = vi.fn(() => Promise.resolve(QUOTA));
    const service = await serviceWith({
      getNotebook: () => Promise.resolve(NOTEBOOK),
      readNotebookQuota,
    });
    expect(await service.get(USER, NOTEBOOK.id)).toEqual({ notebook: NOTEBOOK, quota: QUOTA });
    expect(readNotebookQuota).toHaveBeenCalledWith(USER.userId, NOTEBOOK.id, {
      notebookLimit: 100,
      sourceLimit: 120,
    });
  });

  it("passes the limit and idempotency key to the repository", async () => {
    const createNotebook = vi.fn(() => Promise.resolve({ notebook: NOTEBOOK, replayed: false }));
    const service = await serviceWith({ createNotebook });
    const key = randomUUID();
    expect(await service.create(USER, { title: "T" }, key)).toEqual({ notebook: NOTEBOOK });
    expect(createNotebook).toHaveBeenCalledWith(
      USER.userId,
      { title: "T" },
      {
        idempotencyKey: key,
        notebookLimit: 100,
      },
    );
  });

  it("rejects a malformed Idempotency-Key with 422 ValidationFailed before the repository", async () => {
    const createNotebook = vi.fn();
    const service = await serviceWith({ createNotebook });
    for (const key of ["", "abc", "x".repeat(129), "not a uuid at all"]) {
      await expect(service.create(USER, { title: "T" }, key)).rejects.toMatchObject({
        code: "ValidationFailed",
        status: 422,
      });
    }
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it("surfaces repository outcomes as AppErrors", async () => {
    const service = await serviceWith({
      createNotebook: () => Promise.reject(new NotebookQuotaExceededError()),
    });
    const error = await service
      .create(USER, { title: "T" }, undefined)
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "NotebookQuotaExceeded", status: 409 });
  });
});
