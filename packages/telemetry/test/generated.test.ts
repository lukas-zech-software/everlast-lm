import { describe, expect, it } from "vitest";
import {
  EVENT_ATTRIBUTES,
  RESOURCE_ATTRIBUTES,
  SPAN_ATTRIBUTES,
} from "../src/generated/allowlist.ts";
import {
  EVERLAST_ACTION_VALUES,
  EVERLAST_FEATURE_VALUES,
  EVERLAST_JOB_KIND_VALUES,
  EVERLAST_OUTCOME_VALUES,
  EVERLAST_TOKEN_KIND_VALUES,
  GCP_CLIENT_SERVICE_VALUES,
} from "../src/generated/enums.ts";
import { METRICS } from "../src/generated/helpers.ts";

/**
 * [021-observability-telemetry] T008 — the Weaver-generated names, enums, metric definitions and attribute allowlist
 * match the data model (NFR-OBS-05, FR-026, FR-027, FR-030). Regenerate with `pnpm telemetry:generate`; never edit
 * `src/generated/` by hand.
 */

describe("generated enums (data-model.md)", () => {
  it("everlast.action", () => {
    expect([...EVERLAST_ACTION_VALUES]).toEqual([
      "notebook.created",
      "notebook.opened",
      "notebook.deleted",
      "source.added",
      "source.removed",
      "chat.turn",
      "note.saved",
      "studio.requested",
      "studio.finished",
    ]);
  });

  it("everlast.outcome", () => {
    expect([...EVERLAST_OUTCOME_VALUES]).toEqual([
      "none",
      "answered",
      "refused",
      "failed",
      "completed",
      "cancelled",
    ]);
  });

  it("everlast.token.kind", () => {
    expect([...EVERLAST_TOKEN_KIND_VALUES]).toEqual([
      "input",
      "output",
      "cache_read_input",
      "reasoning_output",
    ]);
  });

  it("everlast.job.kind", () => {
    expect([...EVERLAST_JOB_KIND_VALUES]).toEqual(["ingest", "sync", "cleanup", "studio"]);
  });

  it("gcp.client.service covers every research R9 service plus other and metadata", () => {
    expect([...GCP_CLIENT_SERVICE_VALUES].sort()).toEqual(
      [
        "aiplatform",
        "cloudsql",
        "cloudtasks",
        "documentai",
        "drive",
        "iamcredentials",
        "identitytoolkit",
        "metadata",
        "modelarmor",
        "oauth2",
        "other",
        "run",
        "secretmanager",
        "securetoken",
        "speech",
        "sqladmin",
        "storage",
      ].sort(),
    );
  });

  it("everlast.feature maps every GenAI call site (T013, T047)", () => {
    expect([...EVERLAST_FEATURE_VALUES]).toEqual([
      "chat",
      "code_execution",
      "source_guide",
      "topic_emoji",
      "overview",
      "follow_ups",
      "report_suggestions",
      "quiz_grading",
      "notes_assistant",
      "ingestion",
      "report",
      "mindmap",
      "data_table",
      "flashcards",
      "quiz",
      "learning_overview",
      "slide_deck",
      "infographic",
    ]);
  });
});

describe("generated SDK metric definitions (contracts/telemetry-signals.md)", () => {
  // M3 follows the pinned semconv-genai v0.1.0, which replaced `gen_ai.client.token.usage` (and `gen_ai.token.type`)
  // with per-operation token histograms (research R7, R13).
  it("M3 GenAI token histograms in {token} (semconv-genai v0.1.0)", () => {
    for (const metric of [
      METRICS.genAiClientInferenceOperationInputTokens,
      METRICS.genAiClientInferenceOperationOutputTokens,
      METRICS.genAiClientEmbeddingsOperationInputTokens,
    ]) {
      expect(metric).toMatchObject({ instrument: "histogram", unit: "{token}" });
    }
    expect(METRICS.genAiClientInferenceOperationInputTokens.name).toBe(
      "gen_ai.client.inference.operation.input_tokens",
    );
    expect(METRICS.genAiClientInferenceOperationOutputTokens.name).toBe(
      "gen_ai.client.inference.operation.output_tokens",
    );
    expect(METRICS.genAiClientEmbeddingsOperationInputTokens.name).toBe(
      "gen_ai.client.embeddings.operation.input_tokens",
    );
  });

  it("M4 everlast.genai.token.usage is a Counter in {token}", () => {
    expect(METRICS.everlastGenaiTokenUsage).toMatchObject({
      name: "everlast.genai.token.usage",
      instrument: "counter",
      unit: "{token}",
    });
  });

  it("M5 everlast.notebook.actions is a Counter in {action}", () => {
    expect(METRICS.everlastNotebookActions).toMatchObject({
      name: "everlast.notebook.actions",
      instrument: "counter",
      unit: "{action}",
    });
  });

  it("lists only SDK-recorded metrics, never collector-derived or library ones", () => {
    const names = Object.values(METRICS).map((metric) => metric.name);
    expect(names).not.toContain("traces.span.metrics.calls");
    expect(names).not.toContain("gen_ai.invoke_agent.duration");
    expect(names).toHaveLength(5);
  });

  it("every metric has a description", () => {
    for (const metric of Object.values(METRICS))
      expect(metric.description.length).toBeGreaterThan(10);
  });
});

/** data-model.md "Span" table: every allowlisted span attribute. */
const SPAN_ALLOWED = [
  "http.request.method",
  "http.route",
  "http.response.status_code",
  "error.type",
  "server.port",
  "server.address",
  "gcp.client.service",
  "everlast.gcp.operation",
  "db.system.name",
  "db.operation.name",
  "gen_ai.provider.name",
  "gen_ai.operation.name",
  "gen_ai.request.model",
  "gen_ai.response.model",
  "gen_ai.response.finish_reasons",
  "gen_ai.usage.input_tokens",
  "gen_ai.usage.output_tokens",
  "gen_ai.usage.cache_read.input_tokens",
  "gen_ai.usage.reasoning.output_tokens",
  "gen_ai.agent.name",
  "gen_ai.tool.name",
  "gen_ai.tool.call.id",
  "gen_ai.conversation.id",
  "everlast.feature",
  "code.file.path",
  "code.line.number",
  "code.function.name",
  "everlast.job.kind",
  "everlast.job.attempt",
  "everlast.notebook.id",
];

/** contracts/telemetry-signals.md "Forbidden content" (FR-030). */
const FORBIDDEN = [
  "url.full",
  "url.path",
  "url.query",
  "db.query.text",
  "gen_ai.input.messages",
  "gen_ai.output.messages",
  "gen_ai.system_instructions",
  "gen_ai.tool.call.arguments",
  "gen_ai.tool.call.result",
  "exception.message",
  "user.email",
  "user.name",
  "user.full_name",
  "user_agent.original",
];

describe("generated attribute allowlist (R8, FR-030)", () => {
  it("contains every span attribute of the data model", () => {
    for (const name of SPAN_ALLOWED) expect(SPAN_ATTRIBUTES.has(name), name).toBe(true);
  });

  it("contains no forbidden content attribute on spans, events or resources", () => {
    for (const set of [SPAN_ATTRIBUTES, EVENT_ATTRIBUTES, RESOURCE_ATTRIBUTES]) {
      for (const name of FORBIDDEN) expect(set.has(name), name).toBe(false);
      for (const name of set) {
        expect(name, name).not.toMatch(
          /^(http\.(request|response)\.header\.|db\.query\.parameter\.|enduser\.)/,
        );
      }
    }
  });

  it("exception events keep only the type and the frame-only stacktrace", () => {
    expect(EVENT_ATTRIBUTES.has("exception.type")).toBe(true);
    expect(EVENT_ATTRIBUTES.has("exception.stacktrace")).toBe(true);
  });

  it("resources keep the service identity", () => {
    for (const name of ["service.name", "service.version", "deployment.environment.name"]) {
      expect(RESOURCE_ATTRIBUTES.has(name), name).toBe(true);
    }
  });
});
