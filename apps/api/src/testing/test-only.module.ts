import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { AppError, RenameNotebookBodySchema } from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { applyEmbeddableMediaHeaders } from "../common/media-headers.ts";
import { SseResponder } from "../common/sse.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";

/**
 * TEST-ONLY routes (FR-012, specs/016 T052): exercise transport building blocks that later packages use (media
 * headers, raw uploads behind the ownership guard, SSE failures) before those packages exist. Registered only by
 * `createTestApp({ testRoutes: true })`; `main.ts` and `AppModule` never import this file.
 */

/** Observations for tests (raw body bytes actually read by the upload route). */
export const testOnlyProbe = { rawBytesRead: 0 };

@Controller("__test")
class TestOnlyController {
  @Get("whoami")
  whoami(@CurrentUser() user: AuthenticatedUser): { user_id: string } {
    return { user_id: user.userId };
  }

  @Get("notebooks/:notebookId/media")
  @UseGuards(NotebookOwnershipGuard)
  media(@Res() res: Response): void {
    applyEmbeddableMediaHeaders(res);
    res.type("application/octet-stream").send(Buffer.from("media"));
  }

  @Post("notebooks/:notebookId/raw")
  @UseGuards(NotebookOwnershipGuard)
  async raw(@Req() req: Request): Promise<{ bytes: number }> {
    let bytes = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      testOnlyProbe.rawBytesRead += chunk.length;
    }
    return { bytes };
  }

  @Patch("notebooks/:notebookId/echo")
  @UseGuards(NotebookOwnershipGuard)
  echo(
    @Param("notebookId") notebookId: string,
    @Body({ schema: RenameNotebookBodySchema }) body: { title: string },
  ): { notebook_id: string; title: string } {
    return { notebook_id: notebookId, title: body.title };
  }

  @Get("sse")
  async sse(
    @Req() req: Request,
    @Res() res: Response,
    @Query("fail") fail?: string,
  ): Promise<void> {
    await new SseResponder(req, res).stream(async (send) => {
      send("progress", { step: 1 });
      await Promise.resolve();
      if (fail === "1") throw new Error("stream failed with secret source text");
      send("final", { done: true });
    });
  }

  @Get("boom")
  boom(): never {
    throw new AppError("InternalError", 500, "Internal server error");
  }
}

@Module({ controllers: [TestOnlyController] })
export class TestOnlyModule {}
