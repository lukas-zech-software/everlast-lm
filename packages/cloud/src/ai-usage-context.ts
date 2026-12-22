import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-call guest AI usage & `maxOutputTokens` async context (FR-GA-05, CC-09).
 *
 * Lets every nested Vertex AI / ADK / embedding adapter inside a single guarded operation
 * automatically enforce the guest `maxOutputTokens` ceiling and report exact input/output
 * tokens for atomic ledger settlement without widening every intermediate method signature.
 */

export interface GuestAiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface GuestAiContextOptions {
  maxOutputTokens?: number | undefined;
}

interface GuestAiContextState {
  maxOutputTokens: number | undefined;
  inputTokens: number;
  outputTokens: number;
}

const storage = new AsyncLocalStorage<GuestAiContextState>();

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

export function getGuestMaxOutputTokens(): number | undefined {
  return storage.getStore()?.maxOutputTokens;
}

/** Returns the stricter of `requested` and the active guest `maxOutputTokens` ceiling, if any. */
export function capMaxOutputTokens(requested?: number): number | undefined {
  const cap = storage.getStore()?.maxOutputTokens;
  if (cap === undefined) return requested;
  if (requested === undefined) return cap;
  return Math.min(requested, cap);
}

/** Records input/output token counts on the active guest AI context (no-op outside a context). */
export function reportTokenUsage(
  usage: { inputTokens?: number | undefined; outputTokens?: number | undefined } | undefined,
): void {
  if (!usage) return;
  const store = storage.getStore();
  if (!store) return;
  store.inputTokens += nonNegativeInt(usage.inputTokens);
  store.outputTokens += nonNegativeInt(usage.outputTokens);
}

/**
 * Runs `fn` inside a guest AI tracking scope and returns both its result and the accumulated
 * token usage. Nested scopes inherit the stricter `maxOutputTokens` cap and propagate their
 * accumulated usage up to the enclosing scope on exit.
 */
export async function runWithGuestAiContext<T>(
  options: GuestAiContextOptions,
  fn: () => Promise<T>,
): Promise<{ result: T; usage: GuestAiUsage }> {
  const parent = storage.getStore();
  const maxOutputTokens =
    parent?.maxOutputTokens === undefined || options.maxOutputTokens === undefined
      ? (options.maxOutputTokens ?? parent?.maxOutputTokens)
      : Math.min(parent.maxOutputTokens, options.maxOutputTokens);
  const state: GuestAiContextState = {
    maxOutputTokens,
    inputTokens: 0,
    outputTokens: 0,
  };
  try {
    const result = await storage.run(state, fn);
    return {
      result,
      usage: { inputTokens: state.inputTokens, outputTokens: state.outputTokens },
    };
  } finally {
    if (parent) {
      parent.inputTokens += state.inputTokens;
      parent.outputTokens += state.outputTokens;
    }
  }
}
