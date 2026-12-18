import { Controller, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Public } from "../common/public.decorator.ts";
import { ConnectionsService } from "./connections.service.ts";

/**
 * Push webhook receiver for Drive file updates (FR-SI-05, NFR-SEC-02).
 * Unknown, wrong-token, or expired channels return an empty `404` without revealing internal state.
 */
@Controller("webhooks")
export class DriveWebhookController {
  constructor(private readonly connections: ConnectionsService) {}

  @Public()
  @Post("google-drive")
  async handleGoogleDrive(@Req() req: Request, @Res() res: Response): Promise<void> {
    const status = await this.connections.handleWebhook(req.headers);
    res.status(status).end();
  }
}
