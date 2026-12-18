import { Controller, Get, Param, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { applyEmbeddableMediaHeaders } from "../common/media-headers.ts";
import { Public } from "../common/public.decorator.ts";
import { MediaService } from "./media.service.ts";

/**
 * Authorized source media endpoint (FR-SI-01/04/05, FR-PL-01, NFR-SEC-02).
 * Marked `@Public()` because browser `<audio>` / `<video>` elements authenticate via the short-lived,
 * revision-bound capability parameter rather than an `Authorization` header.
 */
@Controller("media")
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Public()
  @Get(":capability")
  async stream(
    @Param("capability") capability: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const payload = await this.media.resolveMediaStream(capability, req.headers.range);
    applyEmbeddableMediaHeaders(res);
    res.writeHead(payload.status, payload.headers).end(payload.body);
  }
}
