import { Controller, Get, Inject, Optional } from "@nestjs/common";
import { AppError, type EndpointResponse } from "@everlast-lm/contracts";
import { probeDatabase, type Pool } from "@everlast-lm/db";
import { PG_POOL } from "../database/database.module.ts";
import { DATABASE_LIFECYCLE, type DatabaseLifecycle } from "../database/database-lifecycle.ts";
import { Public } from "../common/public.decorator.ts";
import { LifecycleService } from "../lifecycle/lifecycle.service.ts";

/** Liveness and readiness probes (FR-PL-01, FR-014). Readiness is true only between listen and shutdown. */
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly lifecycle: LifecycleService,
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() @Inject(DATABASE_LIFECYCLE) private readonly dbLifecycle?: DatabaseLifecycle,
  ) {}

  @Get("healthz")
  health(): EndpointResponse<"health"> {
    return { status: "ok" };
  }

  @Get("readyz")
  async readiness(): Promise<EndpointResponse<"readiness">> {
    if (
      !this.lifecycle.isReady() ||
      (this.dbLifecycle && !this.dbLifecycle.isReady()) ||
      !(await probeDatabase(this.pool)) ||
      !this.lifecycle.isReady()
    ) {
      throw new AppError("ServiceUnavailable", 503, "Service is not ready");
    }
    return { status: "ready" };
  }
}
