import { AsyncLocalStorage } from "node:async_hooks";
import {
  AppError,
  GUEST_CALL_TOO_LARGE_MESSAGE,
  type GuestAttempt,
  type GuestQuotaGate,
} from "@everlast-lm/contracts";
import { writeLogEntry } from "@everlast-lm/telemetry";
import { logFailure } from "./log.ts";

/**
 * Metering of guest AI calls (FR-GA-05, FR-GA-07, D36, CC-09; specs/027 research R1, R2).
 *
 * A service opens an attempt and runs its AI work inside it. Every AI adapter sends its calls through
 * `meterGuestCall`, which reserves the largest possible token use first and counts the reported use afterwards. Outside
 * an attempt, and for owner accounts, nothing is reserved or counted.
 */

interface AttemptState {
  gate: GuestQuotaGate;
  attempt: GuestAttempt;
  /** Kept here because libraries such as ADK replace errors that a model call throws. */
  denied: AppError | undefined;
}

const storage = new AsyncLocalStorage<AttemptState>();

export interface GuestAttemptScope {
  /** Output limit per call; undefined for owner accounts. */
  readonly maxOutputTokens: number | undefined;
  /** Runs AI work of this attempt. Throws `GuestQuotaExceeded` when a call did not fit and the work failed. */
  run: <T>(fn: () => Promise<T>) => Promise<T>;
  /** The refused call of this attempt, for callers whose AI work reports failures as a result. */
  readonly denied: AppError | undefined;
  /** Counts the held request or gives it back. Only the first call has an effect; it never throws. */
  end: (result: { counted: boolean }) => Promise<void>;
}

const UNMETERED: GuestAttemptScope = {
  maxOutputTokens: undefined,
  run: (fn) => fn(),
  denied: undefined,
  end: () => Promise.resolve(),
};

/** Starts one question, Studio item, import or own call of the app. Throws when the allowance is used up. */
export async function openGuestAttempt(
  gate: GuestQuotaGate | undefined,
  input: { userId: string; feature: string; holdsRequest: boolean },
): Promise<GuestAttemptScope> {
  const attempt = await gate?.beginAttempt(input);
  if (!gate || !attempt) return UNMETERED;
  const state: AttemptState = { gate, attempt, denied: undefined };
  let ended = false;
  return {
    maxOutputTokens: attempt.maxOutputTokens,
    get denied() {
      return state.denied;
    },
    async run(fn) {
      try {
        return await storage.run(state, fn);
      } catch (err) {
        throw state.denied ?? err;
      }
    },
    async end({ counted }) {
      if (ended) return;
      ended = true;
      try {
        await gate.endAttempt({ attemptId: attempt.attemptId, counted });
      } catch (err) {
        // The result is published already; the held request is freed at the next restart (D16).
        logFailure("guest.end_attempt", { feature: input.feature }, err);
      }
    },
  };
}

/** One uncounted attempt around a single piece of AI work: imports and the app's own calls (FR-GA-07). */
export async function runUncounted<T>(
  gate: GuestQuotaGate | undefined,
  input: { userId: string; feature: string },
  fn: () => Promise<T>,
): Promise<T> {
  const attempt = await openGuestAttempt(gate, { ...input, holdsRequest: false });
  try {
    return await attempt.run(fn);
  } finally {
    await attempt.end({ counted: false });
  }
}

/** The guest cannot use AI any more: work that the app started itself is skipped quietly (FR-GA-07). */
export function isGuestLimit(err: unknown): boolean {
  return (
    err instanceof AppError &&
    (err.code === "GuestQuotaExceeded" || err.code === "GuestSessionExpired")
  );
}

export function getGuestMaxOutputTokens(): number | undefined {
  return storage.getStore()?.attempt.maxOutputTokens;
}

/** Returns the stricter of `requested` and the guest's output limit per call, if any. */
export function capMaxOutputTokens(requested?: number): number | undefined {
  const cap = getGuestMaxOutputTokens();
  if (cap === undefined) return requested;
  return requested === undefined ? cap : Math.min(requested, cap);
}

interface TokenUsage {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
}

export interface MeteredCall<T> {
  /** Everything the model reads. A token covers at least one byte, so its size is an upper bound. */
  request: unknown;
  /** Output limit of the call including thinking tokens; 0 or missing for embeddings. */
  maxOutputTokens?: number | undefined;
  /** Google's exact input count. Used for large requests and close to the limit; free of charge. */
  countInput?: (() => Promise<number>) | undefined;
  usage: (result: T) => TokenUsage | undefined;
}

/** From this size on, the exact count is worth a request: the byte bound is about four times too high. */
const COUNT_FROM_BYTES = 32_000;
const BYTES_PER_TOKEN = 4;

const count = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? Math.ceil(value) : 0;

/** Google does not charge for requests that it answers with an error status. */
function rejectedByProvider(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400;
}

/** Only this call does not fit. Smaller ones may, so the limit is not reported as reached (FR-GA-07). */
function deny(state: AttemptState): never {
  state.denied ??= new AppError("GuestQuotaExceeded", 429, GUEST_CALL_TOO_LARGE_MESSAGE, {
    details: { limit: "tokens", limit_reached: false },
  });
  throw state.denied;
}

async function reserve(state: AttemptState, call: MeteredCall<never>, bytes: number) {
  const output = call.maxOutputTokens ?? 0;
  const { attemptId } = state.attempt;
  const attempt = async (input: number, exactInput?: number) =>
    (await state.gate.reserveTokens({ attemptId, tokens: input + output }))
      ? { tokens: input + output, exactInput }
      : undefined;

  let exact: number | undefined;
  if (call.countInput && bytes >= COUNT_FROM_BYTES) {
    // Without an answer the byte bound still protects the limit.
    exact = await call.countInput().catch(() => undefined);
  }
  const reserved = await attempt(exact ?? bytes, exact);
  if (reserved !== undefined) return reserved;
  if (exact !== undefined || !call.countInput) return deny(state);
  exact = await call.countInput();
  return (await attempt(exact, exact)) ?? deny(state);
}

/** Sends one AI call. Inside a guest attempt it starts only when its largest possible use fits (FR-GA-05). */
export async function meterGuestCall<T>(call: MeteredCall<T>, send: () => Promise<T>): Promise<T> {
  const state = storage.getStore();
  if (!state) return send();
  const bytes = Buffer.byteLength(
    typeof call.request === "string" ? call.request : JSON.stringify(call.request),
  );
  const { tokens: reserved, exactInput } = await reserve(state, call, bytes);
  const finish = async (used: TokenUsage | undefined) => {
    const inputTokens = count(used?.inputTokens);
    const outputTokens = count(used?.outputTokens);
    if (inputTokens + outputTokens > reserved) {
      writeLogEntry("WARNING", "Guest AI call used more tokens than reserved", {
        reserved,
        used: inputTokens + outputTokens,
      });
    }
    await state.gate.finishTokens({
      attemptId: state.attempt.attemptId,
      reserved,
      inputTokens,
      outputTokens,
    });
  };
  // An aborted or timed-out call may still be billed, so an unknown use counts as if the output limit was reached.
  const unknown = {
    inputTokens: exactInput ?? bytes / BYTES_PER_TOKEN,
    outputTokens: call.maxOutputTokens ?? 0,
  };
  let result: T;
  try {
    result = await send();
  } catch (err) {
    await finish(rejectedByProvider(err) ? undefined : unknown);
    throw err;
  }
  const reported = call.usage(result);
  const known = count(reported?.inputTokens) + count(reported?.outputTokens) > 0;
  await finish(known ? reported : unknown);
  return result;
}
