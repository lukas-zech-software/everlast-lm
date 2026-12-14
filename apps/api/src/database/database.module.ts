import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  createDatabase,
  createPool,
  databaseConfigFromEnv,
  runMigrations,
  type Database,
  type Pool,
} from "@everlast-lm/db";

/**
 * Database wiring (FR-014, FR-PL-03): the pool is created and the migration chain applied inside the async provider
 * factory, so no provider can use the database before migrations finish. The pool closes on shutdown.
 */

export const PG_POOL = Symbol("PG_POOL");
export const DATABASE = Symbol("DATABASE");
export const DATABASE_CONNECTION = Symbol("DATABASE_CONNECTION");

/** A single database connection with both public query interfaces used by the repositories. */
export interface DatabaseConnection {
  pool: Pool;
  database: Database;
}

export interface DatabaseModuleOptions {
  /** Explicit database (tests and harnesses); otherwise `DATABASE_URL`/`PG*`/Cloud SQL from the environment. */
  databaseUrl?: string | undefined;
}

@Injectable()
class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.pool.ended) await this.pool.end();
  }
}

async function openMigratedPool(options: DatabaseModuleOptions): Promise<Pool> {
  const pool = createPool(
    options.databaseUrl === undefined
      ? databaseConfigFromEnv()
      : { connectionString: options.databaseUrl, max: 10 },
  );
  pool.on("error", (err) => {
    logFailure("db.pool", {}, err, "WARNING", { messages: "none" });
  });
  try {
    await runMigrations(pool);
  } catch (err) {
    await pool.end();
    throw err;
  }
  return pool;
}

@Module({})
export class DatabaseModule {
  static register(options: DatabaseModuleOptions = {}): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      providers: [
        { provide: PG_POOL, useFactory: () => openMigratedPool(options) },
        { provide: DATABASE, useFactory: createDatabase, inject: [PG_POOL] },
        {
          provide: DATABASE_CONNECTION,
          useFactory: (pool: Pool, database: Database): DatabaseConnection => ({ pool, database }),
          inject: [PG_POOL, DATABASE],
        },
        PoolCloser,
      ],
      exports: [PG_POOL, DATABASE, DATABASE_CONNECTION],
    };
  }
}
