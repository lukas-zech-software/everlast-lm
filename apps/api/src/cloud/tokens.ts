import type { ReportSuggestionInput } from "@everlast-lm/cloud";
import type { TopicEmojiSelector } from "@everlast-lm/cloud/topic-emoji";
import type {
  FollowUpGenerationSchema,
  OverviewGenerationSchema,
  ReportSuggestionsOutputSchema,
  SourceGuide,
  SourceGuideGenerationSchema,
  UnifiedDocumentChunk,
} from "@everlast-lm/contracts";
import type {
  ReportModelClient,
  MindmapModelClient,
  DataTableModelClient,
  FlashcardsModelClient,
  QuizModelClient,
  LearningOverviewModelClient,
  SlideDeckModelClient,
  InfographicModelClient,
} from "@everlast-lm/studio";

/**
 * Dependency injection tokens and port types for cloud/model adapters (FR-PL-01, NFR-SEC-01, D23).
 * Tests and eval harnesses override these via `AppOverrides` in `@everlast-lm/api/testing`.
 */

export const OBJECT_STORAGE = Symbol("OBJECT_STORAGE");
export const EMBEDDER = Symbol("EMBEDDER");
export const GROUNDED_MODEL = Symbol("GROUNDED_MODEL");
export const JOB_NOTIFIER = Symbol("JOB_NOTIFIER");
export const TURN_OBSERVER = Symbol("TURN_OBSERVER");
/** Flash-Lite structured generation for guides, overviews, follow-ups and report suggestions (FR-SI-02, FR-GC-04/05, FR-ST-11). */
export const STRUCTURED_MODEL = Symbol("STRUCTURED_MODEL");
/** Optional topic emoji for a notebook's first `Ready` source; every failure resolves to `null` (FR-WM-02). */
export const TOPIC_EMOJI_SELECTOR = Symbol("TOPIC_EMOJI_SELECTOR");
/** Report extract/compose model of the Studio runner (FR-ST-10, D12, D13). */
export const REPORT_MODEL = Symbol("REPORT_MODEL");
/** Mindmap extract/compose model of the Studio runner (FR-ST-08, D12, D13). */
export const MINDMAP_MODEL = Symbol("MINDMAP_MODEL");
/** Data table extract/compose model of the Studio runner (FR-ST-18, D12, D13). */
export const DATA_TABLE_MODEL = Symbol("DATA_TABLE_MODEL");
/** Extract/compose models of the pedagogy and visual generators (FR-ST-12..17, D12, D13). */
export const LEARNING_STUDIO_MODELS = Symbol("LEARNING_STUDIO_MODELS");
/** Semantic grader of free-text quiz answers (FR-ST-14); `null` leaves deterministic matching only. */
export const QUIZ_GRADER = Symbol("QUIZ_GRADER");

/** The registry would fall back to deterministic doubles, so production wiring always passes all five. */
export interface LearningStudioModels {
  flashcardsModel: FlashcardsModelClient;
  quizModel: QuizModelClient;
  learningOverviewModel: LearningOverviewModelClient;
  slideDeckModel: SlideDeckModelClient;
  infographicModel: InfographicModelClient;
}
/** Guide admission limits and the `Ready`-transition watcher interval (FR-SI-02, D16). */
export const CURATION_LIMITS = Symbol("CURATION_LIMITS");
/** Delegated Google Drive OAuth & Picker broker (FR-SI-01, D11). */
export const DRIVE_OAUTH_CLIENT = Symbol("DRIVE_OAUTH_CLIENT");
/** Isolated Python code execution sandbox runtime port (FR-GC-08, D18–D20). */
export const CODE_EXECUTION_SANDBOX = Symbol("CODE_EXECUTION_SANDBOX");
/** Tuning of the code-execution/chat pipeline (deadline, lease, retrieval size); tests shorten them (FR-GC-08). */
export const CODE_EXECUTION_OPTIONS = Symbol("CODE_EXECUTION_OPTIONS");

export interface CodeExecutionOptions {
  /** Per-attempt deadline (default 15 s, D18). */
  deadlineMs?: number | undefined;
  /** Execution lease (default from the controller). */
  leaseMs?: number | undefined;
  /** Chunks retrieved per turn (default of C-02 retrieval). */
  retrievalLimit?: number | undefined;
}

/** One authorized `Ready` source revision as the structured model sees it (C-02 scope, chunk text only). */
export interface StructuredSourceMaterial {
  source_id: string;
  revision: number;
  title: string;
  word_count: number;
  chunks: Array<{ chunk_id: string; text: string; source_id: string; revision: number }>;
}

type Parsed<S extends { parse: (value: unknown) => unknown }> = ReturnType<S["parse"]>;

/** Structured-generation port; `VertexStructuredGenerationClient` (D23, ADC) implements it in production. */
export interface StructuredModel {
  generateSourceGuide: (input: {
    source: StructuredSourceMaterial;
    output_language: string;
  }) => Promise<Parsed<typeof SourceGuideGenerationSchema>>;
  generateOverview: (input: {
    sources: StructuredSourceMaterial[];
    output_language: string;
  }) => Promise<Parsed<typeof OverviewGenerationSchema>>;
  generateFollowUps: (input: {
    answer: string;
    sources: StructuredSourceMaterial[];
    output_language: string;
  }) => Promise<Parsed<typeof FollowUpGenerationSchema>>;
  generateReportSuggestions: (
    input: ReportSuggestionInput,
  ) => Promise<Parsed<typeof ReportSuggestionsOutputSchema>>;
}

export type {
  DataTableModelClient,
  FlashcardsModelClient,
  InfographicModelClient,
  LearningOverviewModelClient,
  MindmapModelClient,
  QuizModelClient,
  ReportModelClient,
  SlideDeckModelClient,
  TopicEmojiSelector,
};

export interface DrivePickerConfig {
  developerKey: string;
  appId: string;
  clientId: string;
}

export interface DriveOAuthClient {
  authorizationUrl: (state: string, codeChallenge: string) => string;
  exchangeAndStore: (
    userId: string,
    code: string,
    codeVerifier: string,
  ) => Promise<{ secretRef: string; scopes: string[]; accountLabel: string | null }>;
  pickerConfig?: DrivePickerConfig | null | undefined;
}

export interface SandboxHandle {
  name: string;
  profileObservation?: {
    runtime_config_sha256: string;
    observed_at: string;
    machine_config: "default";
  };
}

export interface SandboxFile {
  name: string;
  content: Buffer;
  mimeType: string;
}

export interface RawSandboxExecution {
  stdout: string;
  stderr: string;
  files: SandboxFile[];
}

export interface SandboxRuntimePort {
  readonly id: string;
  create: (attemptId: string, signal?: AbortSignal) => Promise<SandboxHandle>;
  execute: (
    handle: SandboxHandle,
    input: { code: string; files: SandboxFile[] },
    signal: AbortSignal,
  ) => Promise<RawSandboxExecution>;
  destroy: (handle: SandboxHandle) => Promise<void>;
}

export interface CodeCorrectionInput {
  question: string;
  intent: string;
  values: Array<{ label: string; value: string; unit: string | null; chunk_id: string }>;
  failedCode: string;
  stderr: string;
  signal?: AbortSignal | undefined;
  /** Optional per-call output token ceiling (FR-GA-05). */
  maxOutputTokens?: number | undefined;
}

/** Configurable positive integers (hobby-tier defaults, D24/DEV-07). */
export interface CurationLimits {
  /** On-demand guide generations running at once per notebook. */
  guideAdmissionConcurrent: number;
  /** On-demand guide starts per notebook in a rolling hour. */
  guideAdmissionPerHour: number;
  /** Poll interval of the `Ready`-transition watcher (D16: one API instance). */
  readyWatcherIntervalMs: number;
  /** Keyset page size of one watcher poll; later pages follow in the same tick. */
  readyWatcherBatchSize: number;
}

export const DEFAULT_CURATION_LIMITS: Readonly<CurationLimits> = Object.freeze({
  guideAdmissionConcurrent: 2,
  guideAdmissionPerHour: 20,
  readyWatcherIntervalMs: 2_000,
  readyWatcherBatchSize: 500,
});

/**
 * Limits from the environment: `GUIDE_MAX_CONCURRENT` and `GUIDE_MAX_STARTS_PER_HOUR` (v4.0 names kept) and
 * `READY_WATCH_INTERVAL_MS` (v4.0: `V2_READY_WATCH_MS`). Unset variables keep the defaults; set ones are validated
 * by {@link resolveCurationLimits}. Explicit composition-root overrides win over the environment.
 */
export function curationLimitsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Partial<CurationLimits> {
  const limits: Partial<CurationLimits> = {};
  const read = (name: string) => (env[name] === undefined ? undefined : Number(env[name]));
  const concurrent = read("GUIDE_MAX_CONCURRENT");
  const perHour = read("GUIDE_MAX_STARTS_PER_HOUR");
  const interval = read("READY_WATCH_INTERVAL_MS");
  if (concurrent !== undefined) limits.guideAdmissionConcurrent = concurrent;
  if (perHour !== undefined) limits.guideAdmissionPerHour = perHour;
  if (interval !== undefined) limits.readyWatcherIntervalMs = interval;
  return limits;
}

/** Merges overrides into the defaults; every limit must be a positive integer. */
export function resolveCurationLimits(overrides: Partial<CurationLimits> = {}): CurationLimits {
  const limits = { ...DEFAULT_CURATION_LIMITS, ...overrides };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new Error(`Curation limit ${name} must be a positive integer`);
    }
  }
  return limits;
}

export interface DraftSentence {
  text: string;
  citations: string[];
  kind: "claim" | "meta";
}

/** FR-GC-08: source values the model relies on plus Python that computes over exactly those values. */
export interface DraftComputation {
  intent: string;
  dataset: Array<{
    label: string;
    value: string;
    unit?: string | null | undefined;
    chunk_id: string;
  }>;
  code: string;
}
export interface GroundedDraft {
  status: "answered" | "not_in_sources" | "compute" | "clarify";
  missing_topic?: string | undefined;
  /** FR-GC-08 FR-014: one focused question when the statistical intent is ambiguous (status `clarify`). */
  clarification_question?: string | undefined;
  /** FR-GC-08 FR-001: values + code for the sandbox (status `compute`). */
  computation?: DraftComputation | undefined;
  sentences: DraftSentence[];
}

export interface HistoryTurn {
  question: string;
  answer: string;
}

export interface GroundedModelInput {
  question: string;
  chunks: UnifiedDocumentChunk[];
  history: HistoryTurn[];
  signal?: AbortSignal | undefined;
  guides?: SourceGuide[] | undefined;
  /** Trusted, application-chosen task instruction (Note Assistant actions, FR-NM-04); never user text. */
  task?: string | undefined;
  /** Stored chat configuration and effective output language (FR-GC-07, FR-UI-02); form only, never rules. */
  preferences?: ResponsePreferences | undefined;
  /** Optional per-call output token ceiling (FR-GA-05). */
  maxOutputTokens?: number | undefined;
}

/** Response form for one turn (FR-GC-07): only `response_length` may change trusted system instructions. */
export interface ResponsePreferences {
  style?: "default" | "learning_guide" | "analyst" | "custom" | undefined;
  custom_instructions?: string | undefined;
  response_length: "default" | "longer" | "shorter";
  /** Effective output language (BCP-47, FR-UI-02). */
  output_language?: string | undefined;
}

export interface GroundedModel {
  readonly id: string;
  generate: (input: GroundedModelInput) => Promise<GroundedDraft>;
  correctCode?: (input: CodeCorrectionInput) => Promise<string>;
}

/** The model returned output that failed structured draft parsing (treated as unverifiable). */
export class UnverifiableDraftError extends Error {
  constructor(message = "Model returned an unverifiable draft") {
    super(message);
    this.name = "UnverifiableDraftError";
  }
}

export type JobNotifier = () => void;

export interface TurnObservation {
  requestId: string;
  notebookId: string;
  snapshot: Array<{ source_id: string; revision: number }>;
  retrieved: Array<{ chunk_id: string; source_id: string; revision: number; text: string }>;
  modelInput: GroundedModelInput | null;
  draft: GroundedDraft | null;
  result:
    | {
        kind: "answer";
        content: string;
        citations: Array<{
          badge_number: number;
          source_id: string;
          chunk_id: string;
          revision: number;
        }>;
      }
    | {
        kind: "refusal";
        content: string;
        reason:
          | "not_in_sources"
          | "invalid_citation"
          | "uncited_claim"
          | "unverifiable"
          | "insufficient_evidence";
      }
    | { kind: "clarification"; content: string }
    | {
        kind: "compute";
        preamble: Array<{ text: string; chunkIds: string[] }>;
        computation: DraftComputation;
      };
}

export type TurnObserver = (observation: TurnObservation) => void;
