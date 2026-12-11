import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { NotesModule } from "../notes/notes.module.ts";
import { ChatControlController } from "./chat-control.controller.ts";

/** FR-GC-09 / FR-NM-02 composition; extended with chat configuration and feedback in T067. */
@Module({
  imports: [NotebooksModule, NotesModule],
  controllers: [ChatControlController],
})
export class ChatControlModule {}
