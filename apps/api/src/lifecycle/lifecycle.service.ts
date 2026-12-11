import {
  Inject,
  Injectable,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import type { Database } from "@everlast-lm/db";
import { DATABASE } from "../database/database.module.ts";

/**
 * Start-up and shutdown order (FR-014, D16): migrations (database provider) → every restart sweep → listen →
 * ready → draining. One backend instance; sweeps recover work interrupted by a restart before traffic arrives.
 */

export interface RestartSweep {
  readonly name: string;
  readonly run: (database: Database) => Promise<void>;
}

/** All restart sweeps; built-in curation sweeps (4.5.3) run first, then any registered by the composition root. */
export const RESTART_SWEEPS = Symbol("RESTART_SWEEPS");

type LifecycleState = "starting" | "ready" | "draining";

@Injectable()
export class LifecycleService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private state: LifecycleState = "starting";
  private markSwept!: () => void;
  /** Resolves once every restart sweep finished; background pollers (Ready watcher) wait for it (D16). */
  readonly swept: Promise<void> = new Promise<void>((resolve) => {
    this.markSwept = resolve;
  });

  constructor(
    @Inject(RESTART_SWEEPS) private readonly sweeps: readonly RestartSweep[],
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    for (const sweep of this.sweeps) {
      await sweep.run(this.database);
    }
    this.markSwept();
  }

  /** Called once the HTTP server listens. */
  markReady(): void {
    if (this.state === "starting") this.state = "ready";
  }

  beforeApplicationShutdown(): void {
    this.state = "draining";
  }

  isReady(): boolean {
    return this.state === "ready";
  }
}
