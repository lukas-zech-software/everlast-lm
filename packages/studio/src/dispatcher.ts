/**
 * Non-blocking in-process dispatcher (D16: reports run inline in the API process). The durable outbox adapter
 * (`DurableStudioDispatcher`, `createStudioOutboxHandler`) stays in `apps/worker/src/studio/handler.ts` ([018] T010).
 */
/** Hands a `Queued` artifact to its runner without awaiting generation (C-03; contracts/studio-package.md). */
export interface StudioDispatcher {
  enqueue: (artifactId: string, ownerId: string) => Promise<void>;
}

export class InlineStudioDispatcher implements StudioDispatcher {
  private readonly pending = new Set<Promise<void>>();

  private readonly runner: { run: (id: string) => Promise<unknown> };
  constructor(runner: { run: (id: string) => Promise<unknown> }) {
    this.runner = runner;
  }

  enqueue(artifactId: string, _ownerId: string): Promise<void> {
    const task = Promise.resolve()
      .then(() => this.runner.run(artifactId))
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => this.pending.delete(task));
    this.pending.add(task);
    return Promise.resolve();
  }

  async idle(): Promise<void> {
    await Promise.all(this.pending);
  }
}
