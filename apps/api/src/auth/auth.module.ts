import { Module, type DynamicModule, type Provider } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import type { ApiConfig } from "../config/api-config.ts";
import { AuthController } from "./auth.controller.ts";
import { AuthGuard } from "./auth.guard.ts";
import {
  createIdentityPlatformVerifier,
  TOKEN_VERIFIER,
  type IdentityVerifier,
} from "./identity.ts";
import { LOCAL_IDENTITY_ISSUER, LocalIdentityIssuer } from "./local-identity.ts";

/** Authentication wiring (FR-009, NFR-SEC-02): local issuer in development, Identity Platform otherwise. */
@Module({})
export class AuthModule {
  static register(config: ApiConfig, tokenVerifier?: IdentityVerifier): DynamicModule {
    const providers: Provider[] = [{ provide: APP_GUARD, useClass: AuthGuard }];
    if (config.authMode === "local") {
      const issuer = new LocalIdentityIssuer(process.env);
      providers.push(
        { provide: LOCAL_IDENTITY_ISSUER, useValue: issuer },
        { provide: TOKEN_VERIFIER, useValue: tokenVerifier ?? issuer.verifier },
      );
    } else {
      providers.push({
        provide: TOKEN_VERIFIER,
        useValue:
          tokenVerifier ??
          createIdentityPlatformVerifier({
            projectId: config.projectId,
            tenantId: config.identityPlatform?.tenantId,
            checkRevocation: config.checkRevocation,
          }),
      });
    }
    return {
      module: AuthModule,
      global: true,
      controllers: [AuthController],
      providers,
      exports:
        config.authMode === "local" ? [LOCAL_IDENTITY_ISSUER, TOKEN_VERIFIER] : [TOKEN_VERIFIER],
    };
  }
}
