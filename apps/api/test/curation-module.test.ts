import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Test } from "@nestjs/testing";
import {
  createDatabase,
  createNotebook,
  patchNotebookPreferences,
  patchUserPreferences,
} from "@everlast-lm/db";
import { createTestDatabase, createTestUser, type TestDatabase } from "@everlast-lm/db/testing";
import { loadApiConfig } from "../src/config/api-config.ts";
import { ConfigModule } from "../src/config/config.module.ts";
import { CloudModule } from "../src/cloud/cloud.module.ts";
import {
  CURATION_LIMITS,
  DEFAULT_CURATION_LIMITS,
  REPORT_MODEL,
  STRUCTURED_MODEL,
  TOPIC_EMOJI_SELECTOR,
  type CurationLimits,
} from "../src/cloud/tokens.ts";
import { DatabaseModule } from "../src/database/database.module.ts";
import { EffectiveLanguageService } from "../src/preferences/effective-language.service.ts";
import { PreferencesModule } from "../src/preferences/preferences.module.ts";
import { DeterministicReportModel, DeterministicStructuredModel } from "../src/testing/index.ts";

/**
 * [018-curation-text-studio] T023 — curation DI tokens, `AppOverrides` and the effective output language
 * (FR-PL-01, FR-UI-02, NFR-EVAL-02). Guides, overviews, follow-ups and suggestions share one structured-model port
 * (`STRUCTURED_MODEL`); the guide pipeline needs no separate generator token.
 */

const config = loadApiConfig({ AUTH_MODE: "local", PORT: "0" });

async function cloudModule(overrides: Parameters<typeof CloudModule.register>[0] = {}) {
  return Test.createTestingModule({
    imports: [ConfigModule.register(config), CloudModule.register(overrides)],
  }).compile();
}

describe("[018] T023 curation tokens (FR-PL-01)", () => {
  it("provides the structured model, topic emoji selector, report model and limits", async () => {
    const mod = await cloudModule();
    expect(mod.get(STRUCTURED_MODEL)).toBeDefined();
    expect(mod.get(TOPIC_EMOJI_SELECTOR)).toBeDefined();
    expect(mod.get(REPORT_MODEL)).toBeDefined();
    expect(mod.get<CurationLimits>(CURATION_LIMITS)).toEqual(DEFAULT_CURATION_LIMITS);
    expect(DEFAULT_CURATION_LIMITS).toMatchObject({
      guideAdmissionConcurrent: 2,
      guideAdmissionPerHour: 20,
    });
    await mod.close();
  });

  it("uses explicit overrides for every curation port", async () => {
    const structuredModel = new DeterministicStructuredModel();
    const reportModel = new DeterministicReportModel();
    const topicEmoji = { suggest: () => Promise.resolve("🧪") };
    const mod = await cloudModule({
      structuredModel,
      reportModel,
      topicEmoji,
      curationLimits: {
        guideAdmissionConcurrent: 1,
        guideAdmissionPerHour: 3,
        readyWatcherIntervalMs: 50,
        readyWatcherBatchSize: 7,
      },
    });
    expect(mod.get(STRUCTURED_MODEL)).toBe(structuredModel);
    expect(mod.get(REPORT_MODEL)).toBe(reportModel);
    expect(mod.get(TOPIC_EMOJI_SELECTOR)).toBe(topicEmoji);
    expect(mod.get<CurationLimits>(CURATION_LIMITS)).toEqual({
      guideAdmissionConcurrent: 1,
      guideAdmissionPerHour: 3,
      readyWatcherIntervalMs: 50,
      readyWatcherBatchSize: 7,
    });
    await mod.close();
  });

  it("rejects limits that are not positive integers", async () => {
    await expect(cloudModule({ curationLimits: { guideAdmissionConcurrent: 0 } })).rejects.toThrow(
      /positive integer/,
    );
    await expect(cloudModule({ curationLimits: { guideAdmissionPerHour: 1.5 } })).rejects.toThrow(
      /positive integer/,
    );
  });

  it("ships a deterministic structured-generation double within the contract limits (NFR-EVAL-02)", async () => {
    const model = new DeterministicStructuredModel();
    const source = {
      source_id: "00000000-0000-4000-8000-000000000001",
      revision: 1,
      title: "Brief",
      word_count: 30,
      chunks: [
        {
          chunk_id: "018f6b40-0001-7000-8000-000000000001",
          text: "Kubernetes schedules pods onto nodes.",
          source_id: "00000000-0000-4000-8000-000000000001",
          revision: 1,
        },
      ],
    };
    const guide = await model.generateSourceGuide({ source, output_language: "en-US" });
    expect(guide.key_topics.length).toBeGreaterThanOrEqual(1);
    expect(guide.key_topics.length).toBeLessThanOrEqual(3);
    expect(guide.supporting_chunk_ids).toEqual([source.chunks[0]!.chunk_id]);
    const overview = await model.generateOverview({ sources: [source], output_language: "en-US" });
    expect(overview.starter_prompts.length).toBeGreaterThanOrEqual(3);
    const followUps = await model.generateFollowUps({
      answer: "A",
      sources: [source],
      output_language: "en-US",
    });
    expect(followUps.suggested_followups.length).toBeLessThanOrEqual(3);
  });
});

describe("[018] T023 EffectiveLanguageService (FR-UI-02)", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db.drop());

  it("resolves explicit job > notebook > user default > Accept-Language > en-US from stored preferences", async () => {
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.register(config),
        CloudModule.register({ notifyJobs: () => undefined }),
        DatabaseModule.register({ databaseUrl: db.url }),
        PreferencesModule,
      ],
    }).compile();
    const languages = mod.get(EffectiveLanguageService);
    const owner = await createTestUser(db.pool);
    const kysely = createDatabase(db.pool);
    const notebook = (await createNotebook(kysely, owner, { title: "Lang" })).notebook.id;
    const resolve = (jobLanguage?: string) =>
      languages.resolve({
        userId: owner,
        notebookId: notebook,
        jobLanguage,
        acceptLanguage: "fr;q=0.9",
      });

    expect(await languages.resolve({ userId: owner })).toBe("en-US");
    expect(await resolve()).toBe("fr-FR");
    await patchUserPreferences(kysely, owner, { output_language: "de-DE" });
    expect(await resolve()).toBe("de-DE");
    await patchNotebookPreferences(kysely, owner, notebook, { output_language: "ja-JP" });
    expect(await resolve()).toBe("ja-JP");
    expect(await resolve("it-IT")).toBe("it-IT");
    await mod.close();
  });
});
