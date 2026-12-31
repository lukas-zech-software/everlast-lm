import { defineConfig, devices } from "@playwright/test";

// Live invitations consume real dev resources and are intended only for on-demand testing.
if (process.env.CI) {
  throw new Error("Dev guest E2E is on-demand only and cannot run in CI.");
}

// Deliberately separate from the local two-server/deterministic-model E2E suite.
export default defineConfig({
  testDir: "./scripts/dev-e2e",
  testMatch: "**/*.spec.mjs",
  workers: 1,
  retries: 0, // A guest invitation can only be redeemed once.
  timeout: 12 * 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    // Playwright's full Chrome for Testing browser, including in headless mode.
    channel: "chromium",
    viewport: { width: 1440, height: 900 },
    // The invite URL and guest session credentials must stay out of artifacts.
    trace: "off",
    video: "off",
    screenshot: "off",
  },
});
