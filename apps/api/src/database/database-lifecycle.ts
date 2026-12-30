import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { AppError } from "@everlast-lm/contracts";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  createDatabase,
  createPool,
  databaseConfigFromEnv,
  isDatabaseSettled,
  isDatabaseUnavailable,
  runMigrations,
  type Database,
  type Pool,
  type PoolConfig,
} from "@everlast-lm/db";

/**
 * Lazy/suspendable database lifecycle (FR-GA-04, D16, D31).
 *
 * When `lazy === false` (default / guest access disabled or always-on DB), `ensureReady()` runs
 * during NestJS DI bootstrap identically to v4.5. When `lazy === true`, the API boots and serves
 * `/healthz`, `/guest/config`, `/guest/wake`, and `/internal/idle-check` with zero DB connections,
 * connects/migrates/sweeps on demand via `ensureReady()`, and cleanly closes the pool on `suspend()`.
 */

export const DATABASE_LIFECYCLE = Symbol("DATABASE_LIFECYCLE");

export type DatabaseLifecycleState = "paused" | "starting" | "ready";

export interface DatabaseLifecycleOptions {
  databaseUrl?: string | undefined;
  lazy?: boolean | undefined;
  /** How long the server must have been up before `tryReady()` accepts it. */
  minUptimeSeconds?: number | undefined;
}

/**
 * Cloud SQL restarts PostgreSQL once while it starts an instance. On dev this happened 8, 15 and 18 seconds after the
 * first "ready to accept connections" (T055).
 */
const DEFAULT_MIN_UPTIME_SECONDS = 30;

type ReadyHook = (database: Database, pool: Pool) => Promise<void>;

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  readonly isLazy: boolean;
  private readonly databaseUrl: string | undefined;
  private readonly minUptimeSeconds: number;
  private stateValue: DatabaseLifecycleState;
  private poolInstance: Pool | null = null;
  private databaseInstance: Database | null = null;
  private startingPromise: Promise<void> | null = null;
  private readonly readyHooks: ReadyHook[] = [];

  constructor(options: DatabaseLifecycleOptions = {}) {
    this.databaseUrl = options.databaseUrl;
    this.isLazy = options.lazy === true;
    this.minUptimeSeconds = options.minUptimeSeconds ?? DEFAULT_MIN_UPTIME_SECONDS;
    this.stateValue = this.isLazy ? "paused" : "starting";
  }

  get state(): DatabaseLifecycleState {
    return this.stateValue;
  }

  isReady(): boolean {
    return (
      this.stateValue === "ready" && this.poolInstance !== null && this.databaseInstance !== null
    );
  }

  onReady(hook: ReadyHook): void {
    this.readyHooks.push(hook);
  }

  requirePool(): Pool {
    if (this.stateValue !== "ready" || !this.poolInstance) {
      throw new AppError("ServiceUnavailable", 503, "Demo environment is paused or starting", {
        details: { environment_state: this.stateValue },
      });
    }
    return this.poolInstance;
  }

  requireDatabase(): Database {
    if (this.stateValue !== "ready" || !this.databaseInstance) {
      throw new AppError("ServiceUnavailable", 503, "Demo environment is paused or starting", {
        details: { environment_state: this.stateValue },
      });
    }
    return this.databaseInstance;
  }

  private poolConfig(): PoolConfig {
    return this.databaseUrl === undefined
      ? databaseConfigFromEnv()
      : { connectionString: this.databaseUrl, max: 10 };
  }

  /**
   * Connects if the database can be used. False means "still starting": Cloud SQL reports a running instance minutes
   * before PostgreSQL accepts connections (T055). Every other failure is thrown.
   */
  async tryReady(): Promise<boolean> {
    if (this.isLazy && !(await isDatabaseSettled(this.poolConfig(), this.minUptimeSeconds))) {
      return false;
    }
    try {
      await this.ensureReady();
      return true;
    } catch (err) {
      if (isDatabaseUnavailable(err)) return false;
      throw err;
    }
  }

  async ensureReady(): Promise<void> {
    if (this.isReady()) return;
    if (this.startingPromise) return this.startingPromise;

    this.stateValue = "starting";
    const start = (async () => {
      const pool = createPool(this.poolConfig());
      pool.on("error", (err) => {
        logFailure("db.pool", {}, err, "WARNING", { messages: "none" });
      });
      try {
        await runMigrations(pool);
        const database = createDatabase(pool);
        for (const hook of this.readyHooks) {
          await hook(database, pool);
        }
        this.poolInstance = pool;
        this.databaseInstance = database;
        this.stateValue = "ready";
      } catch (err) {
        this.poolInstance = null;
        this.databaseInstance = null;
        this.stateValue = "paused";
        await pool.end().catch(() => undefined);
        throw err;
      } finally {
        this.startingPromise = null;
      }
    })();

    this.startingPromise = start;
    return start;
  }

  async suspend(): Promise<void> {
    if (this.startingPromise) {
      await this.startingPromise.catch(() => undefined);
    }
    const pool = this.poolInstance;
    this.poolInstance = null;
    this.databaseInstance = null;
    this.stateValue = "paused";
    if (pool && !pool.ended) {
      await pool.end().catch(() => undefined);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.suspend();
  }
}

const PROXY_PASSTHROUGH_KEYS = new Set<string | symbol>([
  "then",
  "catch",
  "finally",
  "onModuleInit",
  "onApplicationBootstrap",
  "onModuleDestroy",
  "beforeApplicationShutdown",
  "onApplicationShutdown",
  Symbol.toStringTag,
  Symbol.iterator,
  Symbol.asyncIterator,
]);

export function createLazyPoolProxy(lifecycle: DatabaseLifecycle): Pool {
  return new Proxy({} as Pool, {
    get(target, prop, receiver) {
      if (prop === "constructor") return target.constructor;
      if (typeof prop === "symbol" || PROXY_PASSTHROUGH_KEYS.has(prop)) {
        return undefined;
      }
      if (prop === "ended") {
        return !lifecycle.isReady();
      }
      if (prop === "end") {
        return () => lifecycle.suspend();
      }
      const pool = lifecycle.requirePool();
      const value = Reflect.get(pool, prop, receiver) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(pool)
        : value;
    },
  });
}

export function createLazyDatabaseProxy(lifecycle: DatabaseLifecycle): Database {
  return new Proxy({} as Database, {
    get(target, prop, receiver) {
      if (prop === "constructor") return target.constructor;
      if (typeof prop === "symbol" || PROXY_PASSTHROUGH_KEYS.has(prop)) {
        return undefined;
      }
      const db = lifecycle.requireDatabase();
      const value = Reflect.get(db, prop, receiver) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(db)
        : value;
    },
  });
}
