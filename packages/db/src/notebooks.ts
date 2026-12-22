import { AppError, MAX_NOTEBOOKS_PER_USER } from "@everlast-lm/contracts";
import type { Queryable } from "./transaction.ts";

/**
 * Notebook access helpers and errors shared by the `pg` repositories of later packages (FR-WM-01, FR-WM-04).
 * Notebook create/list/get/rename/delete live in the Kysely repository `workspace/notebook-repository.ts`
 * (package 4.5.1, FR-PL-03).
 */

export const MAX_NOTEBOOKS_PER_OWNER = MAX_NOTEBOOKS_PER_USER;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class NotebookQuotaExceededError extends AppError {
  constructor(message = `Notebook limit of ${MAX_NOTEBOOKS_PER_OWNER} reached`) {
    super("NotebookQuotaExceeded", 409, message);
    this.name = "NotebookQuotaExceededError";
  }
}

export class NotebookNotFoundError extends AppError {
  constructor(message = "Notebook no longer exists") {
    super("NotebookNotFound", 404, message);
    this.name = "NotebookNotFoundError";
  }
}

export class NotebookForbiddenError extends AppError {
  constructor(message = "Notebook is not owned by the caller") {
    super("Forbidden", 403, message);
    this.name = "NotebookForbiddenError";
  }
}

/** Notebook title outside 1–100 code points; one `ValidationFailed` code for every validation failure (FR-016). */
export class InvalidTitleError extends AppError {
  constructor(message: string) {
    super("ValidationFailed", 422, message);
    this.name = "InvalidTitleError";
  }
}

interface NotebookRow {
  id: string;
  owner_id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
}

/** Storage namespace for every object belonging to a notebook (raw uploads, derived files). */
export function notebookObjectPrefix(notebookId: string): string {
  return `notebooks/${notebookId}/`;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function lockSuffix(lock: "none" | "share" | "update"): string {
  switch (lock) {
    case "update":
      return " FOR UPDATE";
    case "share":
      return " FOR SHARE";
    case "none":
      return "";
  }
}

/**
 * Loads a notebook and enforces ownership: absent → 404, foreign → 403 (workspace API contract).
 * `lock` takes a row lock inside the caller's transaction.
 */
export async function requireOwnedNotebook(
  db: Queryable,
  ownerId: string,
  notebookId: string,
  lock: "none" | "share" | "update" = "none",
): Promise<NotebookRow> {
  if (!isUuid(notebookId)) throw new NotebookNotFoundError();
  const suffix = lockSuffix(lock);
  const result = await db.query<
    NotebookRow & {
      account_type: "owner" | "guest";
      guest_status: string | null;
      guest_expires_at: Date | null;
    }
  >(
    `SELECT n.id, n.owner_id, n.title, n.created_at, n.updated_at,
            u.account_type, u.guest_status, u.guest_expires_at
     FROM notebooks n
     JOIN users u ON u.id = n.owner_id
     WHERE n.id = $1${suffix ? `${suffix} OF n` : ""}`,
    [notebookId],
  );
  const row = result.rows[0];
  if (!row) throw new NotebookNotFoundError();
  if (row.owner_id !== ownerId) throw new NotebookForbiddenError();
  // FR-GA-02 / C-02: locked or expired guest accounts are fenced from reads and background publication.
  if (
    row.account_type === "guest" &&
    (row.guest_status !== "active" ||
      (row.guest_expires_at !== null && row.guest_expires_at.getTime() <= Date.now()))
  ) {
    throw new NotebookForbiddenError("Guest demo session has expired or been locked");
  }
  return {
    id: row.id,
    owner_id: row.owner_id,
    title: row.title,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
