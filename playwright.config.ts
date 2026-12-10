import { defineConfig, devices } from "@playwright/test";
import { API_PORT, API_URL, WEB_PORT, WEB_URL } from "./apps/web/test/e2e/ports.ts";

/**
 * Two-server Playwright E2E (FR-PL-01, FR-PL-02, SC-005; specs/016 T071): the built backend (`apps/api/dist`,
 * AUTH_MODE=local, a fresh database from TEST_DATABASE_URL) and the built standalone frontend (API_BASE_URL) on
 * different origins. Requires TEST_DATABASE_URL (else UNAVAILABLE). `E2E_SKIP_BUILD=1` reuses existing builds.
 */
const build = (filter: string) =>
  process.env.E2E_SKIP_BUILD === "1" ? "" : `pnpm --filter ${filter} build && `;

export default defineConfig({
  testDir: "./apps/web/test/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `${build("@everlast-lm/api")}node scripts/serve-api.mjs`,
      url: `${API_URL}/readyz`,
      reuseExistingServer: false,
      timeout: 180_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
      env: {
        E2E_API_PORT: String(API_PORT),
        E2E_WEB_PORT: String(WEB_PORT),
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      },
    },
    {
      command: `${build("@everlast-lm/web")}node scripts/serve-web.mjs`,
      url: `${WEB_URL}/healthz`,
      reuseExistingServer: false,
      timeout: 300_000,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
      env: {
        E2E_API_PORT: String(API_PORT),
        E2E_WEB_PORT: String(WEB_PORT),
        API_BASE_URL: API_URL,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
});
