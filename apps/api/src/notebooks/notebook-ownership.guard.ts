import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import {
  findNotebookOwner,
  NotebookForbiddenError,
  NotebookNotFoundError,
  type Database,
} from "@everlast-lm/db";
import { userOf } from "../common/current-user.decorator.ts";
import { DATABASE } from "../database/database.module.ts";

/**
 * Notebook ownership (FR-010, FR-WM-04): on every route with `:notebookId`, before pipes, body handling or storage.
 * Malformed or unknown → `404 NotebookNotFound`; another owner's → `403 Forbidden`.
 */
@Injectable()
export class NotebookOwnershipGuard implements CanActivate {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const user = userOf(req);
    const notebookId = req.params.notebookId;
    if (user === undefined || typeof notebookId !== "string") throw new NotebookNotFoundError();
    const owner = await findNotebookOwner(this.database, notebookId);
    if (owner === null) throw new NotebookNotFoundError();
    if (owner !== user.userId) throw new NotebookForbiddenError();
    return true;
  }
}
