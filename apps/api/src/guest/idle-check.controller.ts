import { Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { Public } from "../common/public.decorator.ts";
import { IdleCheckService, type IdleCheckResponse } from "./idle-check.service.ts";
import { IdleOidcGuard } from "./idle-oidc.guard.ts";

/**
 * Internal delayed Cloud Tasks endpoint for 30-minute Cloud SQL idle auto-pause (FR-GA-04, D31).
 */
@Public()
@UseGuards(IdleOidcGuard)
@Controller("internal")
export class IdleCheckController {
  constructor(private readonly idleCheck: IdleCheckService) {}

  @Post("idle-check")
  @HttpCode(200)
  checkIdle(): Promise<IdleCheckResponse> {
    return this.idleCheck.runIdleCheck();
  }
}
