import { Module, type DynamicModule } from "@nestjs/common";
import { API_CONFIG, type ApiConfig } from "./api-config.ts";

/** Provides the validated configuration under `API_CONFIG` to every module (FR-PL-01). */
@Module({})
export class ConfigModule {
  static register(config: ApiConfig): DynamicModule {
    return {
      module: ConfigModule,
      global: true,
      providers: [{ provide: API_CONFIG, useValue: config }],
      exports: [API_CONFIG],
    };
  }
}
