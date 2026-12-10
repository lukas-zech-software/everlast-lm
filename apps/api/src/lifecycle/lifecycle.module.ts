import { Module, type DynamicModule } from "@nestjs/common";
import { LifecycleService, RESTART_SWEEPS, type RestartSweep } from "./lifecycle.service.ts";

@Module({})
export class LifecycleModule {
  static register(restartSweeps: readonly RestartSweep[] = []): DynamicModule {
    return {
      module: LifecycleModule,
      global: true,
      providers: [{ provide: RESTART_SWEEPS, useValue: restartSweeps }, LifecycleService],
      exports: [LifecycleService],
    };
  }
}
