import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import type { AppOverrides } from "../app.module.ts";
import { LOCAL_IDENTITY_ISSUER, type LocalIdentityIssuer } from "../auth/local-identity.ts";
import { createApp, startListening } from "../bootstrap.ts";
import { loadApiConfig } from "../config/api-config.ts";
import { TestOnlyModule } from "./test-only.module.ts";

/**
 * Harness entry `@everlast-lm/api/testing` (FR-012, FR-050, CC-09): the real backend on an ephemeral port with local
 * sign-in, explicit port overrides and optional test-only routes. It never creates databases: harnesses pass one.
 */

export { testOnlyProbe } from "./test-only.module.ts";
export type { AppOverrides } from "../app.module.ts";
export type { RestartSweep } from "../lifecycle/lifecycle.service.ts";
export { stripBadges, verifyDraft } from "../chat/verifier.ts";
// The judged eval CLI drives the production chat model against the real provider (NFR-EVAL-01/03).
export { AdkGroundedModel } from "../chat/model.ts";
export { DeterministicStructuredModel } from "./deterministic-structured-model.ts";
export {
  DeterministicDataTableModel,
  DeterministicFlashcardsModel,
  DeterministicInfographicModel,
  DeterministicLearningOverviewModel,
  DeterministicMindmapModel,
  DeterministicQuizModel,
  DeterministicReportModel,
  DeterministicSlideDeckModel,
} from "@everlast-lm/studio/testing";
export {
  UnverifiableDraftError,
  type CodeCorrectionInput,
  type DataTableModelClient,
  type DraftSentence,
  type DriveOAuthClient,
  type DrivePickerConfig,
  type GroundedDraft,
  type GroundedModel,
  type GroundedModelInput,
  type HistoryTurn,
  type CurationLimits,
  type FlashcardsModelClient,
  type InfographicModelClient,
  type JobNotifier,
  type LearningOverviewModelClient,
  type LearningStudioModels,
  type MindmapModelClient,
  type QuizModelClient,
  type SlideDeckModelClient,
  type RawSandboxExecution,
  type ReportModelClient,
  type SandboxFile,
  type SandboxHandle,
  type SandboxRuntimePort,
  type StructuredModel,
  type StructuredSourceMaterial,
  type TopicEmojiSelector,
  type TurnObservation,
  type TurnObserver,
} from "../cloud/tokens.ts";

export interface TestAppOptions {
  databaseUrl: string;
  /** Optional bind port; defaults to `0` (ephemeral). */
  port?: number | undefined;
  /** Environment for `loadApiConfig`; defaults to `AUTH_MODE=local`. */
  env?: NodeJS.ProcessEnv | undefined;
  overrides?: AppOverrides | undefined;
  testRoutes?: boolean | undefined;
}

export interface TestApp {
  app: INestApplication;
  baseUrl: string;
  /** Signs a local token (local mode only). */
  token: (subject: string, options?: { email?: string; ttlSeconds?: number }) => string;
  close: () => Promise<void>;
}

export async function createTestApp(options: TestAppOptions): Promise<TestApp> {
  const port = options.port ?? 0;
  const config = loadApiConfig({ AUTH_MODE: "local", ...options.env, PORT: String(port) });
  const app = await createApp(config, {
    databaseUrl: options.databaseUrl,
    overrides: options.overrides,
    extraModules: options.testRoutes === true ? [TestOnlyModule] : [],
    logger: false,
  });
  await startListening(app, port, "127.0.0.1");
  const baseUrl = (await app.getUrl()).replace("[::1]", "127.0.0.1");
  const issuer =
    config.authMode === "local" ? app.get<LocalIdentityIssuer>(LOCAL_IDENTITY_ISSUER) : undefined;
  return {
    app,
    baseUrl,
    token(subject, tokenOptions = {}) {
      if (issuer === undefined) throw new Error("token() needs AUTH_MODE=local");
      return issuer.issue(subject, tokenOptions);
    },
    close: () => app.close(),
  };
}
