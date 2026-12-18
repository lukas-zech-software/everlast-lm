import { expect, it } from "vitest";
import { curationLimitsFromEnv, resolveCurationLimits } from "../../src/cloud/tokens.ts";

/**
 * [018-curation-text-studio] T038 — configurable on-demand guide admission (FR-SI-02, D24/DEV-07), ported from
 * v4.0-legacy `apps/api/test/guide-admission-config.test.ts` (env names kept).
 */
it("reads positive-integer guide admission limits from the environment and rejects invalid bounds", () => {
  expect(resolveCurationLimits(curationLimitsFromEnv({}))).toMatchObject({
    guideAdmissionConcurrent: 2,
    guideAdmissionPerHour: 20,
  });
  expect(
    resolveCurationLimits(
      curationLimitsFromEnv({ GUIDE_MAX_CONCURRENT: "3", GUIDE_MAX_STARTS_PER_HOUR: "25" }),
    ),
  ).toMatchObject({ guideAdmissionConcurrent: 3, guideAdmissionPerHour: 25 });
  expect(
    resolveCurationLimits(curationLimitsFromEnv({ READY_WATCH_INTERVAL_MS: "500" })),
  ).toMatchObject({ readyWatcherIntervalMs: 500, readyWatcherBatchSize: 500 });
  for (const value of ["0", "-1", "NaN", "1.5", ""]) {
    expect(() =>
      resolveCurationLimits(curationLimitsFromEnv({ GUIDE_MAX_CONCURRENT: value })),
    ).toThrow();
  }
});
