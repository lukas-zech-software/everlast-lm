import { Module } from "@nestjs/common";
import { MediaController } from "./media.controller.ts";
import { MediaService } from "./media.service.ts";

/**
 * Authorized source media delivery module (FR-SI-01/04/05, FR-PL-01, NFR-SEC-02).
 */
@Module({
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
