// generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`.
// [021-observability-telemetry] T014 (NFR-OBS-02, NFR-OBS-04, FR-027): the metrics the SDK itself records.

export interface MetricDefinition {
  readonly name: string;
  readonly instrument: "counter" | "histogram" | "gauge" | "updowncounter";
  readonly unit: string;
  readonly description: string;
  /** Declared attributes; `required` ones must be present on every point. */
  readonly attributes: ReadonlyArray<{ readonly name: string; readonly required: boolean }>;
}

export const METRICS = {
  everlastGenaiTokenUsage: {
    name: "everlast.genai.token.usage",
    instrument: "counter",
    unit: "{token}",
    description:
      "M4: Gemini tokens by model, feature, token kind and (for notebook work) notebook and user (FR-015, FR-023).",
    attributes: [
      { name: "everlast.feature", required: true },
      { name: "everlast.notebook.id", required: false },
      { name: "everlast.token.kind", required: true },
      { name: "gen_ai.operation.name", required: true },
      { name: "gen_ai.provider.name", required: true },
      { name: "gen_ai.request.model", required: true },
      { name: "user.id", required: false },
    ],
  },
  everlastNotebookActions: {
    name: "everlast.notebook.actions",
    instrument: "counter",
    unit: "{action}",
    description: "M5: notebook usage actions per notebook and user (FR-022).",
    attributes: [
      { name: "everlast.action", required: true },
      { name: "everlast.notebook.id", required: true },
      { name: "everlast.outcome", required: true },
      { name: "everlast.source.media_type", required: false },
      { name: "everlast.studio.artifact_type", required: false },
      { name: "user.id", required: true },
    ],
  },
  genAiClientEmbeddingsOperationInputTokens: {
    name: "gen_ai.client.embeddings.operation.input_tokens",
    instrument: "histogram",
    unit: "{token}",
    description: "M3c: input tokens per successful embeddings operation (semconv-genai v0.1.0).",
    attributes: [
      { name: "everlast.feature", required: true },
      { name: "gen_ai.operation.name", required: true },
      { name: "gen_ai.provider.name", required: true },
      { name: "gen_ai.request.model", required: true },
    ],
  },
  genAiClientInferenceOperationInputTokens: {
    name: "gen_ai.client.inference.operation.input_tokens",
    instrument: "histogram",
    unit: "{token}",
    description:
      "M3a: input tokens per successful Gemini inference operation (semconv-genai v0.1.0).",
    attributes: [
      { name: "everlast.feature", required: true },
      { name: "gen_ai.operation.name", required: true },
      { name: "gen_ai.provider.name", required: true },
      { name: "gen_ai.request.model", required: true },
    ],
  },
  genAiClientInferenceOperationOutputTokens: {
    name: "gen_ai.client.inference.operation.output_tokens",
    instrument: "histogram",
    unit: "{token}",
    description:
      "M3b: output tokens per successful Gemini inference operation (semconv-genai v0.1.0).",
    attributes: [
      { name: "everlast.feature", required: true },
      { name: "gen_ai.operation.name", required: true },
      { name: "gen_ai.provider.name", required: true },
      { name: "gen_ai.request.model", required: true },
    ],
  },
} as const satisfies Record<string, MetricDefinition>;
