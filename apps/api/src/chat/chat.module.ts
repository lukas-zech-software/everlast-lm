import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { ChatController } from "./chat.controller.ts";
import { ChatService } from "./chat.service.ts";

/**
 * Grounded chat domain module (FR-GC-01..03, FR-GC-06, D13, D23).
 */
@Module({
  imports: [NotebooksModule, PreferencesModule],
  controllers: [ChatController],
  providers: [ChatService],
  exports: [ChatService],
})
export class ChatModule {}
