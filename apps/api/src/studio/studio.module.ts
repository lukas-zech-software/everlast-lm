import { Module } from "@nestjs/common";
import { sweepInterruptedStudioArtifacts, type Database, type Pool } from "@everlast-lm/db";
import { ChatModule } from "../chat/chat.module.ts";
import {
  DATA_TABLE_MODEL,
  JOB_NOTIFIER,
  MINDMAP_MODEL,
  REPORT_MODEL,
  type DataTableModelClient,
  type JobNotifier,
  type MindmapModelClient,
  type ReportModelClient,
} from "../cloud/tokens.ts";
import { PG_POOL } from "../database/database.module.ts";
import type { RestartSweep } from "../lifecycle/lifecycle.service.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { NotesModule } from "../notes/notes.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { MindmapService } from "./mindmap.service.ts";
import { ReportSuggestionsService } from "./report-suggestions.service.ts";
import { StudioController } from "./studio.controller.ts";
import { createInlineStudioRuntime, type InlineStudioRuntime } from "./studio-runtime.ts";
import { TableController } from "./table.controller.ts";
import { TableService } from "./table.service.ts";
import { STUDIO_RUNTIME, StudioService } from "./studio.service.ts";

/**
 * Studio feature module (FR-ST-10, FR-ST-11, C-03, D16; [018-curation-text-studio] T053). Composition root of the
 * inline report runner: repository, registry and dispatcher come from `@everlast-lm/studio` + `@everlast-lm/db`
 * with the injected `REPORT_MODEL`. `NotesModule` supplies the note-source conversion for Convert to source.
 */

/** D16: reports left `Queued`/`Running` by a stopped API process become `Failed` (`GenerationError`) before listening. */
export const STUDIO_RESTART_SWEEPS: readonly RestartSweep[] = [
  {
    name: "studio.interrupted-reports",
    run: async (database: Database): Promise<void> => {
      await sweepInterruptedStudioArtifacts(database);
    },
  },
];

@Module({
  imports: [ChatModule, NotebooksModule, NotesModule, PreferencesModule],
  controllers: [StudioController, TableController],
  providers: [
    StudioService,
    MindmapService,
    ReportSuggestionsService,
    TableService,
    {
      provide: STUDIO_RUNTIME,
      inject: [PG_POOL, REPORT_MODEL, MINDMAP_MODEL, DATA_TABLE_MODEL, JOB_NOTIFIER],
      useFactory: (
        pool: Pool,
        reportModel: ReportModelClient,
        mindmapModel: MindmapModelClient,
        dataTableModel: DataTableModelClient,
        notifyJobs: JobNotifier,
      ): InlineStudioRuntime =>
        createInlineStudioRuntime(pool, { reportModel, mindmapModel, dataTableModel }, notifyJobs),
    },
  ],
  exports: [StudioService],
})
export class StudioModule {}
