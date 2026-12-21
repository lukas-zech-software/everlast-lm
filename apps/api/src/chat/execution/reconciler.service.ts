import {
  Inject,
  Injectable,
  Optional,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type { ObjectStorage } from "@everlast-lm/cloud";
import { reconcileExpiredExecutions, type Pool } from "@everlast-lm/db";
import {
  CODE_EXECUTION_SANDBOX,
  OBJECT_STORAGE,
  type SandboxRuntimePort,
} from "../../cloud/tokens.ts";
import { PG_POOL } from "../../database/database.module.ts";
import { DATABASE_LIFECYCLE, type DatabaseLifecycle } from "../../database/database-lifecycle.ts";
import { startCodeExecutionReconciler } from "./reconcile.ts";

/**
 * Restart recovery of code executions (FR-GC-08 FR-006/FR-011, D16): expired leases are released before the
 * backend listens; remote sandbox and chart cleanup then runs periodically. Nothing is ever re-executed.
 */
@Injectable()
export class CodeExecutionReconcilerService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private stop: (() => void) | undefined;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CODE_EXECUTION_SANDBOX) private readonly runtime: SandboxRuntimePort | null,
    @Optional() @Inject(DATABASE_LIFECYCLE) private readonly dbLifecycle?: DatabaseLifecycle,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.dbLifecycle?.isLazy && !this.dbLifecycle.isReady()) {
      this.dbLifecycle.onReady(async (_db, pool) => {
        await reconcileExpiredExecutions(pool);
        if (!this.runtime || this.stop) return;
        this.stop = startCodeExecutionReconciler({
          pool: this.pool,
          runtime: this.runtime,
          storage: this.storage,
        });
      });
      return;
    }
    await reconcileExpiredExecutions(this.pool);
    if (!this.runtime) return;
    this.stop = startCodeExecutionReconciler({
      pool: this.pool,
      runtime: this.runtime,
      storage: this.storage,
    });
  }

  beforeApplicationShutdown(): void {
    this.stop?.();
  }
}
