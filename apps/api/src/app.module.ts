import { Module, type DynamicModule, type Type } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module.ts";
import type { IdentityVerifier } from "./auth/identity.ts";
import { CloudModule, type CloudOverrides } from "./cloud/cloud.module.ts";
import type { ApiConfig } from "./config/api-config.ts";
import { ConfigModule } from "./config/config.module.ts";
import { DatabaseModule } from "./database/database.module.ts";
import { HealthModule } from "./health/health.module.ts";
import { LifecycleModule } from "./lifecycle/lifecycle.module.ts";
import { NotebooksModule } from "./notebooks/notebooks.module.ts";
import { SourcesModule } from "./sources/sources.module.ts";
import { ChatModule } from "./chat/chat.module.ts";
import type { RestartSweep } from "./lifecycle/lifecycle.service.ts";

/**
 * Composition root of the backend (FR-PL-01, FR-002, CC-09): wires configuration, database, lifecycle and the
 * feature modules. Ports are replaced only through the explicit `AppOverrides` (tests and harnesses).
 */

export interface AppOverrides extends CloudOverrides {
  restartSweeps?: readonly RestartSweep[] | undefined;
  /** Replaces the token verifier (e.g. identity-platform mode in tests without Google keys). */
  tokenVerifier?: IdentityVerifier | undefined;
}

export interface AppModuleOptions {
  databaseUrl?: string | undefined;
  overrides?: AppOverrides | undefined;
  /** Harness-only modules (`src/testing`); production never passes any. */
  extraModules?: readonly Type[] | undefined;
}

@Module({})
export class AppModule {
  static register(config: ApiConfig, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.register(config),
        DatabaseModule.register({ databaseUrl: options.databaseUrl }),
        CloudModule.register(options.overrides),
        LifecycleModule.register(options.overrides?.restartSweeps),
        HealthModule,
        AuthModule.register(config, options.overrides?.tokenVerifier),
        NotebooksModule,
        SourcesModule,
        ChatModule,
        ...(options.extraModules ?? []),
      ],
    };
  }
}
