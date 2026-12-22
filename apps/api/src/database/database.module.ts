import { Module, type DynamicModule } from "@nestjs/common";
import type { Database, Pool } from "@everlast-lm/db";
import {
  createLazyDatabaseProxy,
  createLazyPoolProxy,
  DATABASE_LIFECYCLE,
  DatabaseLifecycle,
} from "./database-lifecycle.ts";

/**
 * Database wiring (FR-014, FR-PL-03, FR-GA-04, D31):
 * - Standard mode (`lazy !== true`): opens pool and runs migrations eagerly inside the async provider factory.
 * - Lazy guest-gate mode (`lazy === true`): boots with 0 DB connections and exposes proxy-backed `PG_POOL`/`DATABASE`
 *   that activate on demand via `DatabaseLifecycle.ensureReady()` and close cleanly on idle auto-pause `suspend()`.
 */

export const PG_POOL = Symbol("PG_POOL");
export const DATABASE = Symbol("DATABASE");
export const DATABASE_CONNECTION = Symbol("DATABASE_CONNECTION");

/** A single database connection with both public query interfaces used by the repositories. */
export interface DatabaseConnection {
  pool: Pool;
  database: Database;
  lifecycle: DatabaseLifecycle;
}

export interface DatabaseModuleOptions {
  /** Explicit database (tests and harnesses); otherwise `DATABASE_URL`/`PG*`/Cloud SQL from the environment. */
  databaseUrl?: string | undefined;
  /** When true, defer connecting and migrating until `DatabaseLifecycle.ensureReady()` is called. */
  lazy?: boolean | undefined;
}

@Module({})
export class DatabaseModule {
  static register(options: DatabaseModuleOptions = {}): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      providers: [
        {
          provide: DATABASE_LIFECYCLE,
          useFactory: async (): Promise<DatabaseLifecycle> => {
            const lifecycle = new DatabaseLifecycle(options);
            if (!lifecycle.isLazy) {
              await lifecycle.ensureReady();
            }
            return lifecycle;
          },
        },
        {
          provide: PG_POOL,
          inject: [DATABASE_LIFECYCLE],
          useFactory: (lifecycle: DatabaseLifecycle): Pool =>
            lifecycle.isLazy ? createLazyPoolProxy(lifecycle) : lifecycle.requirePool(),
        },
        {
          provide: DATABASE,
          inject: [DATABASE_LIFECYCLE],
          useFactory: (lifecycle: DatabaseLifecycle): Database =>
            lifecycle.isLazy ? createLazyDatabaseProxy(lifecycle) : lifecycle.requireDatabase(),
        },
        {
          provide: DATABASE_CONNECTION,
          useFactory: (
            pool: Pool,
            database: Database,
            lifecycle: DatabaseLifecycle,
          ): DatabaseConnection => ({ pool, database, lifecycle }),
          inject: [PG_POOL, DATABASE, DATABASE_LIFECYCLE],
        },
      ],
      exports: [DATABASE_LIFECYCLE, PG_POOL, DATABASE, DATABASE_CONNECTION],
    };
  }
}
