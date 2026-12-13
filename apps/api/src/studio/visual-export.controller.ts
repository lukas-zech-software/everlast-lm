import { Body, Controller, Header, HttpCode, Param, Post, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import type { z } from "zod";
import {
  InfographicExportRequestSchema,
  SlideDeckExportRequestSchema,
  type EndpointResponse,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { VisualExportService } from "./visual-export.service.ts";

/** Visual export transport; the slide deck download is binary (FR-ST-16, FR-ST-17, NFR-SEC-02). */
@Controller("api/notebooks/:notebookId/studio/artifacts/:artifactId")
@UseGuards(NotebookOwnershipGuard)
export class VisualExportController {
  constructor(private readonly exports: VisualExportService) {}

  @Post("export-slides")
  @HttpCode(200)
  async exportSlides(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: { notebookId: string; artifactId: string },
    @Body({ schema: SlideDeckExportRequestSchema })
    body: z.output<typeof SlideDeckExportRequestSchema>,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.exports.slides(
      { userId: user.userId, notebookId: params.notebookId },
      params.artifactId,
      body,
    );
    res
      .writeHead(200, {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": file.bytes.byteLength,
      })
      .end(Buffer.from(file.bytes));
  }

  @Post("export-infographic")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  exportInfographic(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: { notebookId: string; artifactId: string },
    @Body({ schema: InfographicExportRequestSchema })
    body: z.output<typeof InfographicExportRequestSchema>,
  ): Promise<EndpointResponse<"exportInfographic">> {
    return this.exports.infographic(
      { userId: user.userId, notebookId: params.notebookId },
      params.artifactId,
      body,
    );
  }
}
