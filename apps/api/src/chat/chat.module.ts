import { Module } from "@nestjs/common";
import { ActiveGenerationsModule } from "../common/active-generations.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { PreferencesModule } from "../preferences/preferences.module.ts";
import { ChartsController } from "./charts.controller.ts";
import { ChartsService } from "./charts.service.ts";
import { CodeExecutionReconcilerService } from "./execution/reconciler.service.ts";
import { ChatController } from "./chat.controller.ts";
import { ComputeRuntime, TurnModels } from "./chat.dependencies.ts";
import { ChatService } from "./chat.service.ts";

/**
 * Grounded chat domain module (FR-GC-01..03, FR-GC-06, FR-GC-08, D13, D18, D23).
 */
@Module({
  imports: [ActiveGenerationsModule, NotebooksModule, PreferencesModule],
  controllers: [ChatController, ChartsController],
  providers: [
    ChatService,
    ChartsService,
    CodeExecutionReconcilerService,
    ComputeRuntime,
    TurnModels,
  ],
  exports: [ChatService],
})
export class ChatModule {}
