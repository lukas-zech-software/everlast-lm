import {
  Inject,
  Injectable,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  claimPendingPublicationEvents,
  completePublicationEvent,
  createDatabase,
  type Database,
  type Pool,
} from "@everlast-lm/db";
import { CURATION_LIMITS, type CurationLimits } from "../cloud/tokens.ts";
import { PG_POOL } from "../database/database.module.ts";
import { LifecycleService } from "../lifecycle/lifecycle.service.ts";
import { SourceGuidesService, type ReadySourceEvent } from "./source-guides.service.ts";
import { TopicIconService } from "./topic-icon.service.ts";

/**
 * `Ready`-transition watcher (FR-SI-02, Gate v2.0 #1, D16; [018-curation-text-studio] T043, research R3), ported
 * from the v4.0 API runtime. Ingestion runs in the worker, so the API polls PostgreSQL at a bounded interval:
 * (1) Ready sources whose `(updated_at, id)` passed the keyset cursor (30 s lookback for late commits) and
 * (2) the durable `source_publication_events` written with every Ready publication (survive restarts). Each new
 * `(source_id, revision)` runs the Ready hooks once (Source Guide in the primary language; topic emoji joins in
 * US7). Ticks start only after the restart sweeps, never overlap, and dispatch in the background; shutdown stops
 * the timer and waits for running guides before the pool closes.
 */

const READY_LOOKBACK_MS = 30_000;

@Injectable()
export class ReadyWatcherService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private timer: ReturnType<typeof setInterval> | null = null;
  private current: Promise<number> | null = null;
  /** `(source_id, revision)` pairs already dispatched by this process. */
  private readonly watched = new Set<string>();
  private readonly hooks = new Set<Promise<void>>();
  private highWater: Date | null = null;
  private stopped = false;

  private readonly database: Database;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CURATION_LIMITS) private readonly limits: CurationLimits,
    private readonly lifecycle: LifecycleService,
    private readonly guides: SourceGuidesService,
    private readonly topicIcons: TopicIconService,
  ) {
    this.database = createDatabase(pool);
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.tick().catch((err: unknown) => {
        logFailure("ready_watcher.tick", {}, err, "WARNING", { messages: "none" });
      });
    }, this.limits.readyWatcherIntervalMs);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    await this.idle();
  }

  /** One watcher pass (also driven directly by tests); returns the number of dispatched identities. */
  tick(): Promise<number> {
    if (this.stopped) return Promise.resolve(0);
    if (this.current) return this.current;
    const run = (async () => {
      await this.lifecycle.swept;
      return (await this.pollReadySources()) + (await this.drainPublicationEvents());
    })().finally(() => {
      this.current = null;
    });
    this.current = run;
    return run;
  }

  /** Waits for a running tick, every Ready hook it dispatched and every guide those started. */
  async idle(): Promise<void> {
    await this.current?.catch(() => 0);
    while (this.hooks.size > 0) await Promise.allSettled(this.hooks);
    await this.guides.idle();
  }

  private dispatch(event: ReadySourceEvent): boolean {
    const key = `${event.sourceId}:${event.revision}`;
    if (this.watched.has(key)) return false;
    this.watched.add(key);
    const hook: Promise<void> = this.guides
      .onSourceReady(event)
      .catch((err: unknown) => {
        // A thrown hook (not a stored GuideFailed) is retried by the durable publication event or the next poll.
        this.watched.delete(key);
        logFailure(
          "ready_hook.source_guide",
          { notebook_id: event.notebookId, source_id: event.sourceId, revision: event.revision },
          err,
          "WARNING",
          { messages: "none" },
        );
      })
      .finally(() => this.hooks.delete(hook));
    this.hooks.add(hook);
    // FR-WM-02, D23: optional enrichment; a failure is logged and never retried or surfaced.
    const topic: Promise<void> = this.topicIcons
      .onSourceReady(event)
      .catch((err: unknown) => {
        logFailure("ready_hook.topic_emoji", { notebook_id: event.notebookId }, err, "WARNING", {
          messages: "none",
        });
      })
      .finally(() => this.hooks.delete(topic));
    this.hooks.add(topic);
    return true;
  }

  private async pollReadySources(): Promise<number> {
    this.highWater ??=
      (await this.pool.query<{ now: Date }>("SELECT now() AS now")).rows[0]?.now ?? new Date();
    // The cursor keeps PostgreSQL's microsecond text form: a JS Date would truncate it and re-read rows.
    let cursor = {
      at: new Date(this.highWater.getTime() - READY_LOOKBACK_MS).toISOString(),
      id: "00000000-0000-0000-0000-000000000000",
    };
    let dispatched = 0;
    for (;;) {
      const { rows } = await this.pool.query<{
        id: string;
        notebook_id: string;
        active_revision: number;
        updated_at: Date;
        cursor_at: string;
      }>(
        `SELECT s.id, s.notebook_id, s.active_revision, s.updated_at, s.updated_at::text AS cursor_at
           FROM sources s
          WHERE s.status = 'Ready' AND s.active_revision IS NOT NULL
            AND (s.updated_at, s.id) > ($1::timestamptz, $2::uuid)
          ORDER BY s.updated_at, s.id
          LIMIT $3`,
        [cursor.at, cursor.id, this.limits.readyWatcherBatchSize],
      );
      for (const row of rows) {
        cursor = { at: row.cursor_at, id: row.id };
        if (row.updated_at > this.highWater) this.highWater = row.updated_at;
        const event = {
          notebookId: row.notebook_id,
          sourceId: row.id,
          revision: row.active_revision,
          readyAt: row.updated_at.toISOString(),
        };
        if (this.dispatch(event)) dispatched += 1;
      }
      if (rows.length < this.limits.readyWatcherBatchSize) break;
    }
    return dispatched;
  }

  /**
   * Durable trigger (restart-safe): an event closes once its primary-language guide settled (Ready or Failed) or
   * the source left that Ready revision. Dispatch is non-blocking; an in-flight guide keeps its event open.
   */
  private async drainPublicationEvents(): Promise<number> {
    let dispatched = 0;
    for (const claimed of await claimPendingPublicationEvents(this.pool, 50)) {
      const source = await this.database
        .selectFrom("sources")
        .select(["status", "active_revision", "updated_at"])
        .where("id", "=", claimed.source_id)
        .where("notebook_id", "=", claimed.notebook_id)
        .executeTakeFirst();
      if (source?.status !== "Ready" || source.active_revision !== claimed.revision) {
        await completePublicationEvent(this.pool, claimed.id);
        continue;
      }
      const event = {
        notebookId: claimed.notebook_id,
        sourceId: claimed.source_id,
        revision: claimed.revision,
        readyAt: source.updated_at.toISOString(),
      };
      if (this.dispatch(event)) dispatched += 1;
      if (await this.guides.primaryGuideSettled(event)) {
        await completePublicationEvent(this.pool, claimed.id);
      }
    }
    return dispatched;
  }
}
