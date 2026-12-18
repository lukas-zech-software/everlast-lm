import { Controller, Get, Param, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { applyEmbeddableMediaHeaders } from "../common/media-headers.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { ChartsService } from "./charts.service.ts";

/** Chart delivery (FR-GC-08 FR-005, FR-PL-01): bearer-authenticated, private, sandboxed even for SVG. */

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox";

function sendBytes(
  req: Request,
  res: Response,
  bytes: Buffer,
  headers: Record<string, string>,
): void {
  const size = bytes.length;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (!range || (!range[1] && !range[2])) {
    res.writeHead(200, { ...headers, "Content-Length": size }).end(bytes);
    return;
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end || start >= size) {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` }).end();
    return;
  }
  const body = bytes.subarray(start, end + 1);
  res
    .writeHead(206, {
      ...headers,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": body.length,
    })
    .end(body);
}

@Controller("api/notebooks/:notebookId/chat/messages/:messageId/charts")
@UseGuards(NotebookOwnershipGuard)
export class ChartsController {
  constructor(private readonly charts: ChartsService) {}

  @Get(":artifactId")
  async getChart(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: { notebookId: string; messageId: string; artifactId: string },
    @Query("download") download: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const chart = await this.charts.read({
      ownerId: user.userId,
      notebookId: params.notebookId,
      messageId: params.messageId,
      artifactId: params.artifactId,
    });
    applyEmbeddableMediaHeaders(res);
    sendBytes(req, res, chart.bytes, {
      "Content-Type": chart.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": CSP,
      "Content-Disposition": `${download === "1" ? "attachment" : "inline"}; filename="${chart.filename}"`,
      "Accept-Ranges": "bytes",
    });
  }
}
