import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  ChatSearchQuerySchema,
  ChatTurnRequestSchema,
  EmptyScopeError,
  isAppError,
  type EndpointResponse,
  type ParsedChatSearchQuery,
  type ParsedChatTurnRequest,
} from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { RequestValidationError, toValidationIssues } from "../common/error-envelope.ts";
import { requestIdOf } from "../common/request-context.ts";
import { SseResponder } from "../common/sse.ts";
import { NotebookOwnershipGuard } from "../notebooks/notebook-ownership.guard.ts";
import { ChatService } from "./chat.service.ts";

/**
 * Grounded Chat HTTP/SSE transport (FR-GC-01..03, FR-PL-01, D13).
 * Protected by `NotebookOwnershipGuard` before request validation so foreign notebooks answer 403.
 */

function parseChatTurnBody(raw: unknown): ParsedChatTurnRequest {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new RequestValidationError([{ path: [], message: "Request body must be an object" }]);
  }
  const active = (raw as { active_source_ids?: unknown }).active_source_ids;
  if (active === undefined || (Array.isArray(active) && active.length === 0)) {
    throw new EmptyScopeError();
  }
  const parsed = ChatTurnRequestSchema.safeParse(raw);
  if (!parsed.success) {
    throw new RequestValidationError(toValidationIssues(parsed.error.issues));
  }
  return parsed.data;
}

function logTurnFailure(err: unknown, requestId: string): void {
  // NFR-SEC-01: chat errors may quote questions or source chunks, so log only metadata and frames.
  if (!isAppError(err)) {
    logFailure("chat.turn", { request_id: requestId }, err, "ERROR", { messages: "none" });
  } else if (err.status >= 500) {
    logFailure("chat.turn", { request_id: requestId, code: err.code }, err, "WARNING", {
      messages: "none",
    });
  }
}

@Controller("api/notebooks/:notebookId/chat")
@UseGuards(NotebookOwnershipGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"getChatHistory">> {
    return this.chat.getHistory(user.userId, notebookId);
  }

  @Delete()
  clearHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
  ): Promise<EndpointResponse<"clearChatHistory">> {
    return this.chat.clearHistory(user.userId, notebookId);
  }

  @Get("search")
  searchHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Query({ schema: ChatSearchQuerySchema }) query: ParsedChatSearchQuery,
  ): Promise<EndpointResponse<"searchChatHistory">> {
    return this.chat.searchHistory(user.userId, notebookId, query.q ?? "");
  }

  @Post("turns")
  async streamTurn(
    @CurrentUser() user: AuthenticatedUser,
    @Param("notebookId") notebookId: string,
    @Body() rawBody: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const body = parseChatTurnBody(rawBody);
    const controller = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        controller.abort(new Error("Client disconnected"));
      }
    };
    res.on("close", onClose);
    const responder = new SseResponder(req, res);
    try {
      await responder.stream(async (send) => {
        try {
          for await (const event of this.chat.runTurn(
            {
              ownerId: user.userId,
              notebookId,
              message: body.message,
              activeSourceIds: body.active_source_ids,
              requestId: body.request_id,
              acceptLanguage: req.header("accept-language"),
            },
            controller.signal,
          )) {
            if (event.type === "status") {
              // FR-GC-08 FR-004: running_code carries only its execution identity and attempt ordinal.
              send(
                "status",
                event.phase === "running_code"
                  ? { phase: event.phase, execution_id: event.execution_id, attempt: event.attempt }
                  : { phase: event.phase },
              );
            } else {
              send("final", { messages: event.messages, replayed: event.replayed });
            }
          }
        } catch (err) {
          logTurnFailure(err, requestIdOf(req));
          throw err;
        }
      });
    } finally {
      res.off("close", onClose);
    }
  }
}
