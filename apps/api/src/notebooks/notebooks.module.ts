import { Module } from "@nestjs/common";
import type { Database } from "@everlast-lm/db";
import { ActiveGenerationsModule } from "../common/active-generations.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { DATABASE } from "../database/database.module.ts";
import { DeletionsController } from "./deletions.controller.ts";
import { NotebookOwnershipGuard } from "./notebook-ownership.guard.ts";
import { NotebooksController } from "./notebooks.controller.ts";
import {
  bindNotebookRepository,
  NOTEBOOK_LIMITS,
  NOTEBOOK_REPOSITORY,
  NotebooksService,
  type NotebookLimits,
} from "./notebooks.service.ts";

/** Notebook feature module (FR-WM-01, FR-WM-04, FR-WM-07). */
@Module({
  imports: [ActiveGenerationsModule],
  controllers: [NotebooksController, DeletionsController],
  providers: [
    NotebooksService,
    NotebookOwnershipGuard,
    {
      provide: NOTEBOOK_REPOSITORY,
      useFactory: (database: Database) => bindNotebookRepository(database),
      inject: [DATABASE],
    },
    {
      provide: NOTEBOOK_LIMITS,
      useFactory: (config: ApiConfig): NotebookLimits => ({
        notebookLimit: config.notebookLimit,
        sourceLimit: config.sourceLimit,
      }),
      inject: [API_CONFIG],
    },
  ],
  exports: [NotebookOwnershipGuard],
})
export class NotebooksModule {}
