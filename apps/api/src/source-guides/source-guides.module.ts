import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { ReadyWatcherService } from "./ready-watcher.service.ts";
import { SourceGuidesController } from "./source-guides.controller.ts";
import { SourceGuidesService } from "./source-guides.service.ts";
import { TopicIconService } from "./topic-icon.service.ts";

/**
 * Source Guide feature module (FR-SI-02, FR-UI-02, C-02, D16; [018-curation-text-studio] T042–T044). Runs in the
 * API process (one instance, D16). Exports `SourceGuidesService` for Studio report suggestions (US3) and the
 * Ready watcher for the topic-emoji hook (US7).
 */
@Module({
  imports: [NotebooksModule, PreferencesModule],
  controllers: [SourceGuidesController],
  providers: [SourceGuidesService, ReadyWatcherService, TopicIconService],
  exports: [SourceGuidesService, ReadyWatcherService],
})
export class SourceGuidesModule {}
