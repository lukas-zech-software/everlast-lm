import { metrics, type Counter, type MeterProvider } from "@opentelemetry/api";
import type {
  EverlastAction,
  EverlastOutcome,
  EverlastStudioArtifactType,
} from "./generated/enums.ts";
import { METRICS } from "./generated/helpers.ts";
import {
  ATTR_EVERLAST_ACTION,
  ATTR_EVERLAST_NOTEBOOK_ID,
  ATTR_EVERLAST_OUTCOME,
  ATTR_EVERLAST_SOURCE_MEDIA_TYPE,
  ATTR_EVERLAST_STUDIO_ARTIFACT_TYPE,
  EVENT_EVERLAST_USAGE,
} from "./generated/names.ts";
import { writeLogEntry } from "./logger.ts";
import { INSTRUMENTATION_SCOPE } from "./scope.ts";

/**
 * Notebook usage (FR-022, FR-024, FR-025, NFR-OBS-04; [021-observability-telemetry] T058). One call adds 1 to M5
 * `everlast.notebook.actions` and writes one `everlast.usage` log event with the same attributes plus the trace fields.
 * The owning service calls it after its transaction committed; rejected or rolled-back actions never reach it.
 * Recording never fails the action: every error is swallowed.
 */

export interface UsageInput {
  readonly action: EverlastAction;
  /** Internal notebook ID (UUID). */
  readonly notebookId: string;
  /** Internal user ID (never an email or subject). */
  readonly userId: string;
  readonly outcome: EverlastOutcome;
  /** `C-01` source media type, for `source.added` and `source.removed`. */
  readonly mediaType?: string | undefined;
  /** For `studio.requested` and `studio.finished`. */
  readonly artifactType?: EverlastStudioArtifactType | undefined;
}

let counter: { provider: MeterProvider; counter: Counter } | undefined;

/** The JS metrics API has no proxy provider: resolve the counter against the provider registered now. */
function actionsCounter(): Counter {
  const provider = metrics.getMeterProvider();
  if (counter?.provider !== provider) {
    const definition = METRICS.everlastNotebookActions;
    counter = {
      provider,
      counter: provider.getMeter(INSTRUMENTATION_SCOPE).createCounter(definition.name, {
        unit: definition.unit,
        description: definition.description,
      }),
    };
  }
  return counter.counter;
}

export function recordUsage(input: UsageInput): void {
  const attributes: Record<string, string> = {
    [ATTR_EVERLAST_ACTION]: input.action,
    [ATTR_EVERLAST_NOTEBOOK_ID]: input.notebookId,
    "user.id": input.userId,
    [ATTR_EVERLAST_OUTCOME]: input.outcome,
  };
  if (input.mediaType !== undefined) attributes[ATTR_EVERLAST_SOURCE_MEDIA_TYPE] = input.mediaType;
  if (input.artifactType !== undefined) {
    attributes[ATTR_EVERLAST_STUDIO_ARTIFACT_TYPE] = input.artifactType;
  }
  try {
    actionsCounter().add(1, attributes);
  } catch {
    // FR-025: usage recording never fails the action.
  }
  // `writeLogEntry` never throws.
  writeLogEntry(
    "INFO",
    "notebook usage",
    { event_name: EVENT_EVERLAST_USAGE, ...attributes },
    { boundary: recordUsage },
  );
}
