import { Controller, Get } from "@nestjs/common";
import { AppError, type HealthResponse, type ReadinessResponse } from "@everlast-lm/contracts";
import { Public } from "../common/public.decorator.ts";
import { LifecycleService } from "../lifecycle/lifecycle.service.ts";

/** Liveness and readiness probes (FR-PL-01, FR-014). Readiness is true only between listen and shutdown. */
@Public()
@Controller()
export class HealthController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @Get("healthz")
  health(): HealthResponse {
    return { status: "ok" };
  }

  @Get("readyz")
  readiness(): ReadinessResponse {
    if (!this.lifecycle.isReady()) {
      throw new AppError("ServiceUnavailable", 503, "Service is not ready");
    }
    return { status: "ready" };
  }
}
