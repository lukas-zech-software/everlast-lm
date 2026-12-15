import type { Attributes } from "@opentelemetry/api";
import type { ExportResult } from "@opentelemetry/core";
import { resourceFromAttributes, type Resource } from "@opentelemetry/resources";
import type { ReadableSpan, SpanExporter, TimedEvent } from "@opentelemetry/sdk-trace-base";
import { capText, FULL_TELEMETRY_CONTENT, maskCredentialText } from "./content-mode.ts";
import { EVENT_ATTRIBUTES, RESOURCE_ATTRIBUTES, SPAN_ATTRIBUTES } from "./generated/allowlist.ts";

/**
 * Export-time attribute allowlist (NFR-SEC-01, FR-018, FR-030, research R8; [021-observability-telemetry] T015).
 *
 * Wraps the real span exporter. Every exported span keeps only the span, event and resource attributes the Weaver
 * registry declares (`generated/allowlist.ts`); `exception.message` and the status message are dropped, the
 * stacktrace keeps frame lines only, and `server.address` survives only for `*.googleapis.com`. The filter is the
 * last line of defence: instrumentations are configured not to record content in the first place.
 *
 * `TELEMETRY_ATTRIBUTE_FILTER=off` disables the filter. Only the live-check CI job sets it, so Weaver can report
 * undeclared attributes instead of never seeing them.
 */

const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)+googleapis\.com$/i;
const FRAME_LINE = /^\s*at\s/;

export interface AllowlistOptions {
  readonly env?: NodeJS.ProcessEnv;
}

/** Keep only `at …` frame lines of a stack; the header carries the error message (FR-030). */
export function frameOnlyStack(stack: string): string {
  return stack
    .split("\n")
    .filter((line) => FRAME_LINE.test(line))
    .join("\n");
}

function filterAttributes(attributes: Attributes, allowed: ReadonlySet<string>): Attributes {
  const kept: Attributes = {};
  for (const [name, value] of Object.entries(attributes)) {
    if (!allowed.has(name)) continue;
    if (name === "server.address" && !(typeof value === "string" && GOOGLE_HOST.test(value)))
      continue;
    if (name === "exception.stacktrace" && typeof value === "string") {
      kept[name] = frameOnlyStack(value);
      continue;
    }
    kept[name] = value;
  }
  return kept;
}

const maskText = (text: string): string => capText(maskCredentialText(text));

function maskAttributeValue(value: Attributes[string]): Attributes[string] {
  if (typeof value === "string") return maskText(value);
  if (!Array.isArray(value) || !value.some((item) => typeof item === "string")) return value;
  // Attribute arrays are homogeneous: one string item makes it a string array.
  const strings: ReadonlyArray<string | null | undefined> = value as ReadonlyArray<
    string | null | undefined
  >;
  return strings.map((item) => (typeof item === "string" ? maskText(item) : item));
}

/** DEV-10 R1 (mode `full`): every attribute, credentials masked, strings cut at 16 KiB (FR-036, FR-038, FR-039). */
function maskAttributes(attributes: Attributes): Attributes {
  const masked: Attributes = {};
  for (const [name, value] of Object.entries(attributes)) masked[name] = maskAttributeValue(value);
  return masked;
}

function filterEvent(event: TimedEvent): TimedEvent {
  const { attributes, ...rest } = event;
  return { ...rest, attributes: filterAttributes(attributes ?? {}, EVENT_ATTRIBUTES) };
}

export class AllowlistSpanExporter implements SpanExporter {
  readonly #inner: SpanExporter;
  readonly #enabled: boolean;
  readonly #resources = new WeakMap<Resource, Resource>();

  constructor(inner: SpanExporter, options: AllowlistOptions = {}) {
    this.#inner = inner;
    this.#enabled = (options.env ?? process.env).TELEMETRY_ATTRIBUTE_FILTER !== "off";
  }

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    let exported = spans;
    if (this.#enabled) {
      // DEV-10 R1: the development content mode exports everything, masked (D29); remove with the deviation.
      exported = spans.map((span) =>
        FULL_TELEMETRY_CONTENT ? this.#full(span) : this.#filter(span),
      );
    }
    this.#inner.export(exported, resultCallback);
  }

  shutdown(): Promise<void> {
    return this.#inner.shutdown();
  }

  forceFlush(): Promise<void> {
    return this.#inner.forceFlush?.() ?? Promise.resolve();
  }

  #resource(resource: Resource): Resource {
    let filtered = this.#resources.get(resource);
    if (!filtered) {
      const options = resource.schemaUrl === undefined ? {} : { schemaUrl: resource.schemaUrl };
      filtered = resourceFromAttributes(
        filterAttributes(resource.attributes, RESOURCE_ATTRIBUTES),
        options,
      );
      this.#resources.set(resource, filtered);
    }
    return filtered;
  }

  /** DEV-10 R1: mode `full` keeps every attribute, the status message and link attributes, masked and capped. */
  #full(span: ReadableSpan): ReadableSpan {
    const copy: ReadableSpan = {
      name: span.name,
      kind: span.kind,
      spanContext: () => span.spanContext(),
      startTime: span.startTime,
      endTime: span.endTime,
      status:
        span.status.message === undefined
          ? { code: span.status.code }
          : { code: span.status.code, message: capText(maskCredentialText(span.status.message)) },
      attributes: maskAttributes(span.attributes),
      links: span.links.map((link) => ({
        context: link.context,
        attributes: maskAttributes(link.attributes ?? {}),
      })),
      events: span.events.map((event) => ({
        ...event,
        attributes: maskAttributes(event.attributes ?? {}),
      })),
      duration: span.duration,
      ended: span.ended,
      resource: span.resource,
      instrumentationScope: span.instrumentationScope,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
    };
    return span.parentSpanContext === undefined
      ? copy
      : { ...copy, parentSpanContext: span.parentSpanContext };
  }

  #filter(span: ReadableSpan): ReadableSpan {
    const filtered: ReadableSpan = {
      name: span.name,
      kind: span.kind,
      spanContext: () => span.spanContext(),
      startTime: span.startTime,
      endTime: span.endTime,
      // The status message may carry error text (FR-030); keep the code only.
      status: { code: span.status.code },
      attributes: filterAttributes(span.attributes, SPAN_ATTRIBUTES),
      links: span.links.map((link) => ({ context: link.context, attributes: {} })),
      events: span.events.map(filterEvent),
      duration: span.duration,
      ended: span.ended,
      resource: this.#resource(span.resource),
      instrumentationScope: span.instrumentationScope,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
    };
    return span.parentSpanContext === undefined
      ? filtered
      : { ...filtered, parentSpanContext: span.parentSpanContext };
  }
}
