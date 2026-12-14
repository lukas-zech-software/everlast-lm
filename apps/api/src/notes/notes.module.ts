import { Module } from "@nestjs/common";
import type { Embedder, ObjectStorage } from "@everlast-lm/cloud";
import type { Pool } from "@everlast-lm/db";
import { createPostgresNoteSources } from "@everlast-lm/notes";
import { PG_POOL } from "../database/database.module.ts";
import { EMBEDDER, JOB_NOTIFIER, OBJECT_STORAGE, type JobNotifier } from "../cloud/tokens.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { ChatModule } from "../chat/chat.module.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { NotesAssistantService } from "./notes-assistant.service.ts";
import { NoteSourceService, NOTE_SOURCE_STORE } from "./note-source.service.ts";
import { NotesController } from "./notes.controller.ts";
import { NotesService } from "./notes.service.ts";

/**
 * Notes domain module (FR-NM-01..04, FR-WM-07, C-01; [018-curation-text-studio] T034, T061: Note Assistant over
 * `ChatService.runPreparedTurn`). Exports `NotesService`
 * (save-note action of the chat toolbar) and `NoteSourceService` (Studio report conversion, US3).
 */
@Module({
  imports: [NotebooksModule, ChatModule, PreferencesModule],
  controllers: [NotesController],
  providers: [
    NotesService,
    NotesAssistantService,
    NoteSourceService,
    {
      provide: NOTE_SOURCE_STORE,
      inject: [PG_POOL, API_CONFIG, OBJECT_STORAGE, EMBEDDER, JOB_NOTIFIER],
      useFactory: (
        pool: Pool,
        config: ApiConfig,
        storage: ObjectStorage,
        embedder: Embedder,
        notifyJobs: JobNotifier,
      ) =>
        createPostgresNoteSources({
          pool,
          storage,
          embedder,
          notifyJobs,
          sourceLimit: config.sourceLimit,
        }),
    },
  ],
  exports: [NotesService, NoteSourceService],
})
export class NotesModule {}
