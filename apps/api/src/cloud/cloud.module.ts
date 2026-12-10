import { Module, type DynamicModule } from "@nestjs/common";
import {
  createObjectStorage,
  createVertexClient,
  VertexEmbedder,
  vertexConfigFromEnv,
  type Embedder,
  type ObjectStorage,
} from "@everlast-lm/cloud";
import { AppError } from "@everlast-lm/contracts";
import { createGroundedModelFromEnv } from "../chat/model.ts";
import { DevStorageController } from "./dev-storage.controller.ts";
import {
  EMBEDDER,
  GROUNDED_MODEL,
  JOB_NOTIFIER,
  OBJECT_STORAGE,
  TURN_OBSERVER,
  type GroundedModel,
  type JobNotifier,
  type TurnObserver,
} from "./tokens.ts";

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
          useValue: overrides.notifyJobs ?? (() => undefined),
        },
        {
          provide: TURN_OBSERVER,
          useValue: overrides.onTurnObserved ?? (() => undefined),
        },
      ],
      exports: [OBJECT_STORAGE, EMBEDDER, GROUNDED_MODEL, JOB_NOTIFIER, TURN_OBSERVER],
    };
  }
}
