import "reflect-metadata";
import {
  StandardSchemaValidationPipe,
  type INestApplication,
  type LoggerService,
} from "@nestjs/common";
import type { Application, Request, Response, NextFunction } from "express";
import { NestFactory } from "@nestjs/core";
import { AppModule, type AppModuleOptions } from "./app.module.ts";
import { RequestValidationError, toValidationIssues } from "./common/error-envelope.ts";
import { ErrorEnvelopeFilter } from "./common/error-envelope.filter.ts";
import { jsonBodyMiddleware } from "./common/json-body.ts";
import { REQUEST_ID_HEADER, requestIdMiddleware } from "./common/request-context.ts";
import type { ApiConfig } from "./config/api-config.ts";
import { LifecycleService } from "./lifecycle/lifecycle.service.ts";
import { TelemetryNestLogger } from "./telemetry/nest-logger.ts";

/**
 * Application factory (FR-001, FR-002, FR-005, FR-014): Express platform, request IDs, 100 KB JSON bodies, CORS for
 * the configured frontend origin, one validation pipe and one error filter. `main.ts` and the test harness share it.
 */

export interface HttpOptions {
  corsOrigin?: string | readonly string[] | undefined;
}

/** Transport concerns shared by the real app and focused tests; call before `init`/`listen`. */
export function configureHttpApp(app: INestApplication, options: HttpOptions): void {
  const express = app.getHttpAdapter().getInstance() as Application;
  express.disable("x-powered-by");
  express.disable("etag");
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    next();
  });
  app.use(requestIdMiddleware);
  let corsOrigins: string[] = [];
  if (typeof options.corsOrigin === "string") {
    corsOrigins = [options.corsOrigin];
  } else if (options.corsOrigin !== undefined) {
    corsOrigins = [...options.corsOrigin];
  }
  if (corsOrigins.length > 0) {
    app.enableCors({
      // A list (not a string) so only the configured origins ever get Access-Control-Allow-Origin.
      origin: corsOrigins,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Authorization", "Content-Type", "Idempotency-Key"],
      exposedHeaders: [REQUEST_ID_HEADER],
      maxAge: 600,
    });
  }
  app.use(jsonBodyMiddleware());
  app.useGlobalPipes(
    new StandardSchemaValidationPipe({
      exceptionFactory: (issues) => new RequestValidationError(toValidationIssues(issues)),
    }),
  );
  app.useGlobalFilters(new ErrorEnvelopeFilter());
}

export interface CreateAppOptions extends AppModuleOptions {
  logger?: false | LoggerService | undefined;
}

/** Builds and initialises the app: migrations and restart sweeps have finished when this resolves. */
export async function createApp(
  config: ApiConfig,
  options: CreateAppOptions = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.register(config, options), {
    bodyParser: false,
    abortOnError: false,
    // FR-006/FR-007: one Cloud Logging JSON object per line, with trace fields inside a span.
    logger: options.logger ?? new TelemetryNestLogger(),
  });
  configureHttpApp(app, { corsOrigin: config.corsOrigins ?? config.corsOrigin });
  app.enableShutdownHooks();
  await app.init();
  return app;
}

/** Listens, then reports ready (FR-014): `/readyz` is never 200 before the server accepts connections. */
export async function startListening(
  app: INestApplication,
  port: number,
  host?: string,
): Promise<void> {
  await (host === undefined ? app.listen(port) : app.listen(port, host));
  app.get(LifecycleService).markReady();
}
