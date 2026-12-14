import type { Attributes } from "@opentelemetry/api";
import type { ExportResult } from "@opentelemetry/core";
import { resourceFromAttributes, type Resource } from "@opentelemetry/resources";
import type { ReadableSpan, SpanExporter, TimedEvent } from "@opentelemetry/sdk-trace-base";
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
    this.#inner.export(
      this.#enabled ? spans.map((span) => this.#filter(span)) : spans,
      resultCallback,
    );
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
