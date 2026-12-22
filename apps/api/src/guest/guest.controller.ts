import { Body, Controller, Get, Headers, HttpCode, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import type { EndpointResponse } from "@everlast-lm/contracts";
import { CurrentUser, type AuthenticatedUser } from "../common/current-user.decorator.ts";
import { AllowBeforeDisclaimer } from "../common/guest-decorators.ts";
import { Public } from "../common/public.decorator.ts";
import { GuestService } from "./guest.service.ts";
import { WakeService } from "./wake.service.ts";

/**
 * Guest invitation, wake-up, session & disclaimer transport endpoints (FR-GA-01..04, FR-GA-06, D31).
 */
@Controller("guest")
export class GuestController {
  constructor(
    private readonly guestService: GuestService,
    private readonly wakeService: WakeService,
  ) {}

  @Public()
  @Get("config")
  getConfig(): EndpointResponse<"guestConfig"> {
    return this.guestService.getConfig();
  }

  @Public()
  @Post("wake")
  async wake(
    @Body() body: unknown,
    @Headers("authorization") authorization: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<EndpointResponse<"guestWake">> {
    const result = await this.wakeService.wake({
      rawBody: body,
      authorization,
      ip: req.ip ?? req.socket.remoteAddress ?? "unknown",
    });
    res.status(result.status);
    return result.body;
  }

  @Public()
  @Post("redeem")
  @HttpCode(200)
  redeem(@Body() body: unknown, @Req() req: Request): Promise<EndpointResponse<"guestRedeem">> {
    return this.guestService.redeem(body, req.ip ?? req.socket.remoteAddress ?? "unknown");
  }

  @AllowBeforeDisclaimer()
  @Get("session")
  getSession(@CurrentUser() user: AuthenticatedUser): Promise<EndpointResponse<"guestSession">> {
    return this.guestService.getSession(user);
  }

  @AllowBeforeDisclaimer()
  @Post("disclaimer/accept")
  @HttpCode(200)
  acceptDisclaimer(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: unknown,
  ): Promise<EndpointResponse<"acceptGuestDisclaimer">> {
    return this.guestService.acceptDisclaimer(user, body);
  }
}
