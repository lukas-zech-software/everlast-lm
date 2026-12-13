import { Module, type DynamicModule } from "@nestjs/common";
import {
  createEnterpriseStructuredGenerator,
  createObjectStorage,
  createVertexClient,
  VertexEmbedder,
  vertexConfigFromEnv,
  createVertexStructuredGenerationFromEnv,
  type Embedder,
  type ObjectStorage,
  type StructuredGenerator,
} from "@everlast-lm/cloud";
import { VertexTopicEmojiClient, VertexTopicEmojiSelector } from "@everlast-lm/cloud/topic-emoji";
import {
  createVertexReportModelFromEnv,
  VertexDataTableModel,
  VertexFlashcardsModel,
  VertexInfographicModel,
  VertexLearningOverviewModel,
  VertexMindmapModel,
  VertexQuizModel,
  VertexSlideDeckModel,
} from "@everlast-lm/studio";
import { AppError } from "@everlast-lm/contracts";
import { createGroundedModelFromEnv } from "../chat/model.ts";
import { createSandboxRuntimeFromEnv } from "../chat/execution/provider.ts";
import { DevStorageController } from "./dev-storage.controller.ts";
import {
  CODE_EXECUTION_OPTIONS,
  CODE_EXECUTION_SANDBOX,
  CURATION_LIMITS,
  DATA_TABLE_MODEL,
  DRIVE_OAUTH_CLIENT,
  EMBEDDER,
  GROUNDED_MODEL,
  JOB_NOTIFIER,
  LEARNING_STUDIO_MODELS,
  MINDMAP_MODEL,
  OBJECT_STORAGE,
  QUIZ_GRADER,
  REPORT_MODEL,
  curationLimitsFromEnv,
  resolveCurationLimits,
  STRUCTURED_MODEL,
  TOPIC_EMOJI_SELECTOR,
  TURN_OBSERVER,
  type CodeExecutionOptions,
  type CurationLimits,
  type DataTableModelClient,
  type DriveOAuthClient,
  type GroundedModel,
  type JobNotifier,
  type LearningStudioModels,
  type MindmapModelClient,
  type ReportModelClient,
  type SandboxRuntimePort,
  type StructuredModel,
  type TopicEmojiSelector,
  type TurnObserver,
} from "./tokens.ts";
import { createJobNotifierFromEnv } from "./job-notifier.ts";
import { createGoogleDriveOAuthFromEnv } from "./google-drive-oauth.ts";

/**
 * Cloud & AI port wiring (FR-PL-01, NFR-SEC-01, D3, D23).
 * Default providers bind enterprise Vertex AI / Cloud Storage; test harnesses override via `CloudOverrides`.
 */

export interface CloudOverrides {
  storage?: ObjectStorage | undefined;
  embedder?: Embedder | undefined;
  groundedModel?: GroundedModel | undefined;
  notifyJobs?: JobNotifier | undefined;
  onTurnObserved?: TurnObserver | undefined;
  /** Package 4.5.3 (specs/018 T024): curation ports and limits. */
  structuredModel?: StructuredModel | undefined;
  topicEmoji?: TopicEmojiSelector | undefined;
  reportModel?: ReportModelClient | undefined;
  curationLimits?: Partial<CurationLimits> | undefined;
  /** Package 4.5.4 (specs/019 T008): multimodal Drive OAuth, sandbox & structured Studio models. */
  mindmapModel?: MindmapModelClient | undefined;
  dataTableModel?: DataTableModelClient | undefined;
  /** Package 4.5.5 (specs/020): pedagogy and visual generators, and the semantic quiz grader. */
  learningModels?: Partial<LearningStudioModels> | undefined;
  quizGrader?: StructuredGenerator | null | undefined;
  driveOAuthClient?: DriveOAuthClient | null | undefined;
  codeExecutionSandbox?: SandboxRuntimePort | null | undefined;
  codeExecutionOptions?: CodeExecutionOptions | undefined;
}

const unconfigured = (what: string) => () =>
  Promise.reject(new AppError("RetryableFailure", 503, `${what} is not configured`));

/** Without a Vertex project the structured paths answer `503 RetryableFailure` (FR-GC-04/05, FR-ST-11). */
function defaultStructuredModel(): StructuredModel {
  const model = createVertexStructuredGenerationFromEnv();
  if (model) return model;
  const fail = unconfigured("Structured generation model");
  return {
    generateSourceGuide: fail,
    generateOverview: fail,
    generateFollowUps: fail,
    generateReportSuggestions: fail,
  };
}

/** Report jobs record a `GenerationError` failure when no model is configured (C-03). */
function defaultReportModel(): ReportModelClient {
  const model = createVertexReportModelFromEnv();
  if (model) return model;
  const fail = unconfigured("Report model");
  return { extract: fail, compose: fail };
}

function defaultEnterpriseFlashGenerator() {
  const project = (
    process.env.VERTEX_PROJECT ??
    process.env.GCP_PROJECT_ID ??
    process.env.GOOGLE_CLOUD_PROJECT
  )?.trim();
  if (!project) return null;
  try {
    return createEnterpriseStructuredGenerator("flash", process.env, {
      timeoutMs: 120_000,
      useJsonSchema: true,
    });
  } catch {
    return null;
  }
}

function defaultMindmapModel(): MindmapModelClient {
  const generator = defaultEnterpriseFlashGenerator();
  if (generator) return new VertexMindmapModel(generator);
  const fail = unconfigured("Mindmap model");
  return { extract: fail, compose: fail };
}

function defaultDataTableModel(): DataTableModelClient {
  const generator = defaultEnterpriseFlashGenerator();
  if (generator) return new VertexDataTableModel(generator);
  const fail = unconfigured("Data table model");
  return { extract: fail, compose: fail };
}

function defaultLearningModels(): LearningStudioModels {
  const generator = defaultEnterpriseFlashGenerator();
  if (generator) {
    return {
      flashcardsModel: new VertexFlashcardsModel(generator),
      quizModel: new VertexQuizModel(generator),
      learningOverviewModel: new VertexLearningOverviewModel(generator),
      slideDeckModel: new VertexSlideDeckModel(generator),
      infographicModel: new VertexInfographicModel(generator),
    };
  }
  const model = (what: string) => ({ extract: unconfigured(what), compose: unconfigured(what) });
  return {
    flashcardsModel: model("Flashcards model"),
    quizModel: model("Quiz model"),
    learningOverviewModel: model("Learning overview model"),
    slideDeckModel: model("Slide deck model"),
    infographicModel: model("Infographic model"),
  };
}

/** Topic emoji enrichment is optional: any failure keeps the default icon (FR-WM-02). */
function defaultTopicEmoji(): TopicEmojiSelector {
  return new VertexTopicEmojiSelector(new VertexTopicEmojiClient({ env: process.env }));
}

function defaultEmbedder(): Embedder {
  try {
    const cfg = vertexConfigFromEnv();
    return new VertexEmbedder({ client: createVertexClient(cfg) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Embedding model is not configured";
    return {
      model: "unconfigured",
      embed: () => Promise.reject(new AppError("RetryableFailure", 503, message)),
    };
  }
}

function defaultGroundedModel(): GroundedModel {
  try {
    return createGroundedModelFromEnv();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Chat model is not configured";
    return {
      id: "unconfigured",
      generate: () => Promise.reject(new AppError("RetryableFailure", 503, message)),
    };
  }
}

@Module({})
export class CloudModule {
  static register(overrides: CloudOverrides = {}): DynamicModule {
    return {
      module: CloudModule,
      global: true,
      controllers: [DevStorageController],
      providers: [
        {
          provide: OBJECT_STORAGE,
          useFactory: () => overrides.storage ?? createObjectStorage(),
        },
        {
          provide: EMBEDDER,
          useFactory: () => overrides.embedder ?? defaultEmbedder(),
        },
        {
          provide: GROUNDED_MODEL,
          useFactory: () => overrides.groundedModel ?? defaultGroundedModel(),
        },
        {
          provide: JOB_NOTIFIER,
          useFactory: () => overrides.notifyJobs ?? createJobNotifierFromEnv(),
        },
        {
          provide: TURN_OBSERVER,
          useValue: overrides.onTurnObserved ?? (() => undefined),
        },
        {
          provide: STRUCTURED_MODEL,
          useFactory: () => overrides.structuredModel ?? defaultStructuredModel(),
        },
        {
          provide: TOPIC_EMOJI_SELECTOR,
          useFactory: () => overrides.topicEmoji ?? defaultTopicEmoji(),
        },
        {
          provide: REPORT_MODEL,
          useFactory: () => overrides.reportModel ?? defaultReportModel(),
        },
        {
          provide: MINDMAP_MODEL,
          useFactory: () => overrides.mindmapModel ?? defaultMindmapModel(),
        },
        {
          provide: DATA_TABLE_MODEL,
          useFactory: () => overrides.dataTableModel ?? defaultDataTableModel(),
        },
        {
          provide: LEARNING_STUDIO_MODELS,
          useFactory: (): LearningStudioModels => ({
            ...defaultLearningModels(),
            ...overrides.learningModels,
          }),
        },
        {
          provide: QUIZ_GRADER,
          useFactory: () =>
            overrides.quizGrader === undefined
              ? defaultEnterpriseFlashGenerator()
              : overrides.quizGrader,
        },
        {
          provide: DRIVE_OAUTH_CLIENT,
          useFactory: () =>
            overrides.driveOAuthClient === undefined
              ? createGoogleDriveOAuthFromEnv(process.env)
              : overrides.driveOAuthClient,
        },
        {
          provide: CODE_EXECUTION_SANDBOX,
          useFactory: () =>
            overrides.codeExecutionSandbox === undefined
              ? createSandboxRuntimeFromEnv(process.env)
              : overrides.codeExecutionSandbox,
        },
        {
          provide: CODE_EXECUTION_OPTIONS,
          useValue: overrides.codeExecutionOptions ?? {},
        },
        {
          provide: CURATION_LIMITS,
          useFactory: () =>
            resolveCurationLimits({
              ...curationLimitsFromEnv(process.env),
              ...overrides.curationLimits,
            }),
        },
      ],
      exports: [
        OBJECT_STORAGE,
        EMBEDDER,
        GROUNDED_MODEL,
        JOB_NOTIFIER,
        TURN_OBSERVER,
        STRUCTURED_MODEL,
        TOPIC_EMOJI_SELECTOR,
        REPORT_MODEL,
        MINDMAP_MODEL,
        DATA_TABLE_MODEL,
        LEARNING_STUDIO_MODELS,
        QUIZ_GRADER,
        DRIVE_OAUTH_CLIENT,
        CODE_EXECUTION_SANDBOX,
        CODE_EXECUTION_OPTIONS,
        CURATION_LIMITS,
      ],
    };
  }
}
