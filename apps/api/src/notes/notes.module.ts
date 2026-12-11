import { Module } from "@nestjs/common";
import type { Embedder, ObjectStorage } from "@everlast-lm/cloud";
import type { Pool } from "@everlast-lm/db";
import { createPostgresNoteSources } from "@everlast-lm/notes";
import { PG_POOL } from "../database/database.module.ts";
import { EMBEDDER, OBJECT_STORAGE } from "../cloud/tokens.ts";
import { API_CONFIG, type ApiConfig } from "../config/api-config.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { NoteSourceService, NOTE_SOURCE_STORE } from "./note-source.service.ts";
import { NotesController } from "./notes.controller.ts";
import { NotesService } from "./notes.service.ts";

/**
 * Notes domain module (FR-NM-01..04, FR-WM-07, C-01; [018-curation-text-studio] T034). Exports `NotesService`
 * (save-note action of the chat toolbar) and `NoteSourceService` (Studio report conversion, US3).
 */
@Module({
  imports: [NotebooksModule],
  controllers: [NotesController],
  providers: [
    NotesService,
    NoteSourceService,
    {
      provide: NOTE_SOURCE_STORE,
      inject: [PG_POOL, API_CONFIG, OBJECT_STORAGE, EMBEDDER],
      useFactory: (pool: Pool, config: ApiConfig, storage: ObjectStorage, embedder: Embedder) =>
        createPostgresNoteSources({ pool, storage, embedder, sourceLimit: config.sourceLimit }),
    },
  ],
  exports: [NotesService, NoteSourceService],
})
export class NotesModule {}
