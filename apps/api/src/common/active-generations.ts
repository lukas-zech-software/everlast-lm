import { Injectable, Module } from "@nestjs/common";
import { AppError } from "@everlast-lm/contracts";

/**
 * In-process registry of running chat generations (FR-GC-06, FR-GC-08, D16: one API instance). "Clear chat" and
 * notebook deletion abort them at once; the database fences still decide what may be published.
 */

export interface ActiveGeneration {
  controller: AbortController;
  cleanup: () => void;
}

@Injectable()
export class ActiveGenerations {
  private readonly byThread = new Map<string, Set<AbortController>>();
  private readonly threadsByNotebook = new Map<string, Set<string>>();

  register(notebookId: string, threadId: string, signal?: AbortSignal): ActiveGeneration {
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    const set = this.byThread.get(threadId) ?? new Set<AbortController>();
    set.add(controller);
    this.byThread.set(threadId, set);
    const threads = this.threadsByNotebook.get(notebookId) ?? new Set<string>();
    threads.add(threadId);
    this.threadsByNotebook.set(notebookId, threads);

    return {
      controller,
      cleanup: () => {
        signal?.removeEventListener("abort", onAbort);
        set.delete(controller);
        if (set.size > 0) return;
        this.byThread.delete(threadId);
        threads.delete(threadId);
        if (threads.size === 0) this.threadsByNotebook.delete(notebookId);
      },
    };
  }

  abortThread(threadId: string, message = "Chat cleared"): void {
    for (const controller of this.byThread.get(threadId) ?? []) {
      controller.abort(new AppError("GenerationCancelled", 409, message));
    }
  }

  abortNotebook(notebookId: string): void {
    for (const threadId of this.threadsByNotebook.get(notebookId) ?? []) {
      this.abortThread(threadId, "Notebook deleted");
    }
  }

  hasActive(): boolean {
    return this.byThread.size > 0;
  }
}

@Module({ providers: [ActiveGenerations], exports: [ActiveGenerations] })
export class ActiveGenerationsModule {}
