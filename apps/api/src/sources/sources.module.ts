import { Module } from "@nestjs/common";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { SourcesController } from "./sources.controller.ts";
import { SourcesService } from "./sources.service.ts";

/**
 * Sources domain module (FR-SI-01, FR-SI-03, FR-SI-04, FR-WM-07).
 */
@Module({
  imports: [NotebooksModule],
  controllers: [SourcesController],
  providers: [SourcesService],
  exports: [SourcesService],
})
export class SourcesModule {}
