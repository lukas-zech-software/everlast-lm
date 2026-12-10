import { Controller, Get } from "@nestjs/common";
import { AppError, type EndpointResponse } from "@everlast-lm/contracts";
import { Public } from "../common/public.decorator.ts";
import { LifecycleService } from "../lifecycle/lifecycle.service.ts";

/** Liveness and readiness probes (FR-PL-01, FR-014). Readiness is true only between listen and shutdown. */
@Public()
@Controller()
export class HealthController {
  constructor(private readonly lifecycle: LifecycleService) {}

  @Get("healthz")
  health(): EndpointResponse<"health"> {
    return { status: "ok" };
  }

  @Get("readyz")
  readiness(): EndpointResponse<"readiness"> {
    if (!this.lifecycle.isReady()) {
      throw new AppError("ServiceUnavailable", 503, "Service is not ready");
    }
    return { status: "ready" };
  }
}
