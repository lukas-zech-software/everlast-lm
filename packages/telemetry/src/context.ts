import { AsyncLocalStorage } from "node:async_hooks";
import { fileURLToPath } from "node:url";
import { context as otelContext, defaultTextMapSetter } from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import type { EverlastFeature } from "./generated/enums.ts";

/**
 * In-process telemetry context (FR-005, FR-014, FR-023, research R7/R10; [021-observability-telemetry] T016).
 *
 * Carries the feature, notebook and user of the GenAI work in progress plus the code location that started it, so
 * spans and token metrics created deeper down (ADK, the shared Vertex clients) can be attributed without threading
 * parameters through every call. It lives in its own `AsyncLocalStorage`, independent of the OpenTelemetry context:
 * it works with telemetry disabled, and it is never propagated across processes (no baggage).
 */

export interface CodeLocation {
  /** Repository-relative source path (`.ts` under `--enable-source-maps`). */
  readonly filePath: string;
  readonly lineNumber: number;
  readonly functionName?: string;
}

export interface TelemetryContextInput {
  readonly feature: EverlastFeature;
  readonly notebookId?: string;
  readonly userId?: string;
}

export interface TelemetryContext extends TelemetryContextInput {
  /** The first caller outside `packages/telemetry/src`; undefined when no frame can be parsed. */
  readonly codeLocation: CodeLocation | undefined;
}

const storage = new AsyncLocalStorage<TelemetryContext>();
const propagator = new W3CTraceContextPropagator();

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const OWN_SOURCES = fileURLToPath(new URL("./", import.meta.url));
/** `at fn (path:line:col)`, `at path:line:col`, with an optional `async ` prefix. */
const FRAME = /^\s*at (?:async )?(?:(.+?) \()?(.+?):(\d+):\d+\)?$/;

function toPath(location: string): string {
  return location.startsWith("file://") ? fileURLToPath(location) : location;
}

function repoRelative(path: string): string {
  return path.startsWith(ROOT) ? path.slice(ROOT.length) : path;
}

/** The first stack frame outside this package's sources, node internals and dependencies. */
export function captureCodeLocation(
  stack: string | undefined = new Error("telemetry code location").stack,
): CodeLocation | undefined {
  for (const line of (stack ?? "").split("\n").slice(1)) {
    const [, rawName, rawLocation, rawLine] = FRAME.exec(line) ?? [];
    if (rawLocation === undefined) continue;
    const path = toPath(rawLocation);
    if (!path.startsWith("/") || path.startsWith(OWN_SOURCES) || path.includes("/node_modules/")) {
      continue;
    }
    const functionName = rawName
      ?.replace(/^async /, "")
      .replace(/ \[as [^\]]+\]$/, "")
      .replace(/^new /, "");
    return {
      filePath: repoRelative(path),
      lineNumber: Number(rawLine),
      ...(functionName && functionName !== "<anonymous>" ? { functionName } : {}),
    };
  }
  return undefined;
}

/**
 * Run `fn` with the given feature, notebook and user; nested calls override the feature and inherit the notebook and
 * user unless they set their own. Returns what `fn` returns (including its promise).
 */
export function runWithTelemetryContext<T>(input: TelemetryContextInput, fn: () => T): T {
  const outer = storage.getStore();
  const notebookId = input.notebookId ?? outer?.notebookId;
  const userId = input.userId ?? outer?.userId;
  const value: TelemetryContext = {
    feature: input.feature,
    ...(notebookId === undefined ? {} : { notebookId }),
    ...(userId === undefined ? {} : { userId }),
    codeLocation: captureCodeLocation(),
  };
  return storage.run(value, fn);
}

/**
 * Run `fn` attributed to `feature` while keeping the caller's notebook, user and code location (FR-005, FR-014). Shared
 * clients whose method fixes the feature (a Source Guide, a topic emoji) use it; without an outer context the code
 * location is this call's caller.
 */
export function runWithFeature<T>(feature: EverlastFeature, fn: () => T): T {
  const outer = storage.getStore();
  return storage.run(
    { ...outer, feature, codeLocation: outer ? outer.codeLocation : captureCodeLocation() },
    fn,
  );
}

export function getTelemetryContext(): TelemetryContext | undefined {
  return storage.getStore();
}

/** W3C `traceparent` of the active span, or undefined without a valid active span (FR-003, research R10). */
export function currentTraceparent(): string | undefined {
  const carrier: Record<string, string> = {};
  propagator.inject(otelContext.active(), carrier, defaultTextMapSetter);
  return carrier.traceparent;
}
