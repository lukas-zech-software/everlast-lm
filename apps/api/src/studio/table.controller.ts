import { Body, Controller, HttpCode, Param, Post, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import type { z } from "zod";
import { DataTableExportRequestSchema } from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { TableService } from "./table.service.ts";

/** Binary data table download, outside the JSON manifest (FR-ST-18, FR-PL-01, NFR-SEC-02). */
@Controller("api/notebooks/:notebookId/studio/artifacts/:artifactId/export-table")
@UseGuards(NotebookOwnershipGuard)
export class TableController {
  constructor(private readonly tables: TableService) {}

  @Post()
  @HttpCode(200)
  async exportTable(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: { notebookId: string; artifactId: string },
    @Body({ schema: DataTableExportRequestSchema })
    body: z.output<typeof DataTableExportRequestSchema>,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.tables.export(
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
}
