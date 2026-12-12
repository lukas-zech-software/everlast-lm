import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { NotesModule } from "../notes/notes.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { ChatConfigurationService } from "./chat-configuration.service.ts";
import { ChatControlController } from "./chat-control.controller.ts";
import { FeedbackService } from "./feedback.service.ts";
import { FollowUpsService } from "./follow-ups.service.ts";
import { OverviewService } from "./overview.service.ts";

/** Chat control (FR-GC-04/05/07/09, FR-NM-02; [018-curation-text-studio] T034, T067). */
@Module({
  imports: [NotebooksModule, NotesModule, PreferencesModule],
  controllers: [ChatControlController],
  providers: [OverviewService, FollowUpsService, ChatConfigurationService, FeedbackService],
})
export class ChatControlModule {}
