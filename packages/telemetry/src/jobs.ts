import {
  context as otelContext,
  defaultTextMapGetter,
  isSpanContextValid,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
} from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  ATTR_ERROR_TYPE,
  ATTR_EVERLAST_JOB_ATTEMPT,
  ATTR_EVERLAST_JOB_KIND,
  ATTR_EVERLAST_NOTEBOOK_ID,
} from "./generated/names.ts";
import type { EverlastJobKind } from "./generated/enums.ts";
import { recordFullException } from "./content-mode.ts";
import { INSTRUMENTATION_SCOPE } from "./scope.ts";

/**
 * Job spans across the outbox (FR-003, research R10; [021-observability-telemetry] T035). The enqueuing request stores
 * its `traceparent` in the job payload; the worker continues that trace in a `job {kind}` CONSUMER span. An absent
 * or invalid value starts a new root trace: the job runs either way.
 */

const propagator = new W3CTraceContextPropagator();

/** The parent context of a stored `traceparent`; the root context when it is absent or invalid. */
export function contextFromTraceparent(traceparent: string | undefined): Context {
  if (!traceparent) return ROOT_CONTEXT;
  const extracted = propagator.extract(ROOT_CONTEXT, { traceparent }, defaultTextMapGetter);
  const parent = trace.getSpanContext(extracted);
  return parent && isSpanContextValid(parent) ? extracted : ROOT_CONTEXT;
}

export interface JobSpanInput {
  readonly kind: EverlastJobKind;
  readonly attempt: number;
  readonly traceparent?: string | undefined;
  readonly notebookId?: string | undefined;
}

/**
 * Runs `fn` inside a `job {kind}` CONSUMER span parented on the job's stored trace. A thrown error marks the span
 * ERROR with the error's class name only (never its message, NFR-SEC-01) and is rethrown.
 */
export function withJobSpan<T>(input: JobSpanInput, fn: () => Promise<T>): Promise<T> {
  const tracer = trace.getTracer(INSTRUMENTATION_SCOPE);
  return tracer.startActiveSpan(
    `job ${input.kind}`,
    {
      kind: SpanKind.CONSUMER,
      attributes: {
        [ATTR_EVERLAST_JOB_KIND]: input.kind,
        [ATTR_EVERLAST_JOB_ATTEMPT]: input.attempt,
        ...(input.notebookId ? { [ATTR_EVERLAST_NOTEBOOK_ID]: input.notebookId } : {}),
      },
    },
    contextFromTraceparent(input.traceparent),
    async (span) => {
      try {
        return await fn();
      } catch (err) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute(ATTR_ERROR_TYPE, err instanceof Error ? err.name : "NonError");
        // DEV-10 R4: exception event and status message in the development content mode (D29).
        recordFullException(span, err);
        throw err;
      } finally {
        span.end();
      }
    },
  );
}

/** Adds the notebook to the active span once a job has resolved it (ingest jobs carry only the source ID). */
export function setActiveNotebook(notebookId: string): void {
  trace.getSpan(otelContext.active())?.setAttribute(ATTR_EVERLAST_NOTEBOOK_ID, notebookId);
}
