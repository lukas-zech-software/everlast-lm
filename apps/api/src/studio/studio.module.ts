import { Module } from "@nestjs/common";
import type { GuestQuotaGate } from "@everlast-lm/contracts";
import { sweepInterruptedStudioArtifacts, type Database, type Pool } from "@everlast-lm/db";
import { ChatModule } from "../chat/chat.module.ts";
import { GUEST_QUOTA_GATE } from "../guest/tokens.ts";
import {
  DATA_TABLE_MODEL,
  JOB_NOTIFIER,
  LEARNING_STUDIO_MODELS,
  MINDMAP_MODEL,
  REPORT_MODEL,
  type DataTableModelClient,
  type JobNotifier,
  type LearningStudioModels,
  type MindmapModelClient,
  type ReportModelClient,
} from "../cloud/tokens.ts";
import { DATABASE, PG_POOL } from "../database/database.module.ts";
import type { RestartSweep } from "../lifecycle/lifecycle.service.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { NotesModule } from "../notes/notes.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { GroundedTurnService } from "./grounded-turn.service.ts";
import { LearningController } from "./learning.controller.ts";
import { LearningService } from "./learning.service.ts";
import { MindmapService } from "./mindmap.service.ts";
import { ReportSuggestionsService } from "./report-suggestions.service.ts";
import { StudioController } from "./studio.controller.ts";
import {
  createInlineStudioRuntime,
  type InlineStudioModels,
  type InlineStudioRuntime,
} from "./studio-runtime.ts";
import { TableController } from "./table.controller.ts";
import { TableService } from "./table.service.ts";
import { STUDIO_RUNTIME, StudioService } from "./studio.service.ts";
import { VisualExportController } from "./visual-export.controller.ts";
import { VisualExportService } from "./visual-export.service.ts";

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

/** Every generator of the inline runner as one value. */
const INLINE_STUDIO_MODELS = Symbol("INLINE_STUDIO_MODELS");

@Module({
  imports: [ChatModule, NotebooksModule, NotesModule, PreferencesModule],
  controllers: [StudioController, TableController, LearningController, VisualExportController],
  providers: [
    StudioService,
    GroundedTurnService,
    LearningService,
    MindmapService,
    ReportSuggestionsService,
    TableService,
    VisualExportService,
    {
      provide: INLINE_STUDIO_MODELS,
      inject: [REPORT_MODEL, MINDMAP_MODEL, DATA_TABLE_MODEL, LEARNING_STUDIO_MODELS],
      useFactory: (
        reportModel: ReportModelClient,
        mindmapModel: MindmapModelClient,
        dataTableModel: DataTableModelClient,
        learning: LearningStudioModels,
      ): InlineStudioModels => ({ reportModel, mindmapModel, dataTableModel, ...learning }),
    },
    {
      provide: STUDIO_RUNTIME,
      inject: [
        PG_POOL,
        DATABASE,
        INLINE_STUDIO_MODELS,
        JOB_NOTIFIER,
        { token: GUEST_QUOTA_GATE, optional: true },
      ],
      useFactory: (
        pool: Pool,
        database: Database,
        models: InlineStudioModels,
        notifyJobs: JobNotifier,
        guestQuota?: GuestQuotaGate,
      ): InlineStudioRuntime =>
        createInlineStudioRuntime(pool, database, models, notifyJobs, guestQuota),
    },
  ],
  exports: [StudioService],
})
export class StudioModule {}
