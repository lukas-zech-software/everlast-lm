import { Module } from "@nestjs/common";
import { ConnectionsController } from "./connections.controller.ts";
import { ConnectionsService } from "./connections.service.ts";
import { DriveWebhookController } from "./drive-webhook.controller.ts";

/**
 * Delegated Google Drive connections & webhook module (FR-SI-01 Subset B, FR-SI-05, D11).
 */
@Module({
  controllers: [ConnectionsController, DriveWebhookController],
  providers: [ConnectionsService],
  exports: [ConnectionsService],
})
export class ConnectionsModule {}
