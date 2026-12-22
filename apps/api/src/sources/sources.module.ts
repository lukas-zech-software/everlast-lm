import { Module } from "@nestjs/common";
import { MediaModule } from "../media/media.module.ts";
import { NotebooksModule } from "../notebooks/notebooks.module.ts";
import { SourcesController } from "./sources.controller.ts";
import { SourcesService, SourcesStorageDeps } from "./sources.service.ts";

/**
 * Sources domain module (FR-SI-01, FR-SI-03, FR-SI-04, FR-SI-05, FR-WM-07).
 */
@Module({
  imports: [NotebooksModule, MediaModule],
  controllers: [SourcesController],
  providers: [SourcesStorageDeps, SourcesService],
  exports: [SourcesService],
})
export class SourcesModule {}
