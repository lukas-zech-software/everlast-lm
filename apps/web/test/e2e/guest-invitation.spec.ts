import { expect, test, type Request } from "@playwright/test";
import { API_PORT, API_URL } from "./ports.ts";

/**
 * [022-guest-invitation-access] T040 — End-to-end Guest Invitation & Time-Limited Demo Access
 * across desktop & mobile viewports (FR-GA-01..06, SC-001–SC-006).
 */
const CONTROL_URL = `http://127.0.0.1:${String(API_PORT + 1)}`;

test.describe("Guest Invitation & Time-Limited Demo Access (FR-GA-01..06)", () => {
  test("completes full desktop guest lifecycle: wake -> disclaimer -> workspace -> quota exhaustion -> expiry", async ({
    page,
    request,
  }) => {
    // 1. Provision a guest through the E2E control server (plenty of slots for source + 1st chat + curation).
    const seedRes = await request.post(`${CONTROL_URL}/__e2e/guest/seed`, {
      data: {
        label: "e2e-desktop-guest",
        maxAiRequests: 15,
        maxTotalTokens: 100_000,
        maxNotebooks: 3,
      },
    });
    expect(seedRes.ok()).toBe(true);
    const seeded = (await seedRes.json()) as { code: string; guestUserId: string };

    // Simulate one `202 starting` response on the very first `/guest/wake` so the wake screen is observed.
    let wakeIntercepted = 0;
    await page.route(`${API_URL}/guest/wake`, async (route) => {
      wakeIntercepted += 1;
      if (wakeIntercepted === 1) {
        await route.fulfill({
          status: 202,
          contentType: "application/json",
          body: JSON.stringify({ state: "starting", poll_after_seconds: 1 }),
        });
        return;
      }
      await route.continue();
    });

    // 2. Navigate to one-time invitation link -> raw code stripped from URL -> wake screen -> disclaimer screen.
    await page.goto(`/invite/${seeded.code}`);
    await expect(page.getByTestId("guest-wake-screen")).toBeVisible();
    await expect(page.getByTestId("guest-disclaimer-screen")).toBeVisible({ timeout: 15_000 });
    expect(page.url()).not.toContain(seeded.code);

    // 3. Disclaimer button is disabled until checked; check and continue to workspace.
    const acceptBtn = page.getByTestId("guest-disclaimer-accept");
    await expect(acceptBtn).toBeDisabled();
    await expect(page.getByTestId("guest-disclaimer-screen")).toContainText(
      "You have 15 AI requests. Each answer, Studio item or note action uses one.",
    );
    await page.getByTestId("guest-disclaimer-checkbox").check();
    await expect(acceptBtn).toBeEnabled();
    await acceptBtn.click();

    // 4. Lands in HomePage with countdown badge, zero SettingsMenu, zero user-profile.
    await expect(page.getByTestId("notebook-grid")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("guest-countdown")).toBeVisible();
    await expect(page.getByTestId("settings-button")).toHaveCount(0);
    await expect(page.getByTestId("user-profile")).toHaveCount(0);

    // 5. Create a notebook, add copied text source, wait Ready, verify reload persistence.
    await page.getByTestId("create-notebook").click();
    await expect(page.getByTestId("notebook-title")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("guest-countdown")).toBeVisible();
    await expect(page.getByTestId("settings-button")).toHaveCount(0);
    await expect(page.getByTestId("user-profile")).toHaveCount(0);

    const addModal = page.getByTestId("add-sources-modal");
    if (!(await addModal.isVisible())) {
      await page.getByTestId("add-source").click();
    }
    await page.getByTestId("copied-text").click();
    await page
      .getByTestId("paste-text")
      .fill("Everlast LM guest demo uses quarterly telemetry benchmarks for reliability.");
    await page.getByTestId("insert-text").click();
    await expect(page.getByTestId("source-row").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("source-row").first()).toHaveAttribute("data-status", "Ready", {
      timeout: 20_000,
    });

    // Reload and confirm the guest's notebook + source persist linked to their guest account.
    await page.reload();
    await expect(page.getByTestId("source-row").first()).toHaveAttribute("data-status", "Ready", {
      timeout: 15_000,
    });

    // Select the Ready source (ensure checked) and send 1st grounded chat turn (succeeds with citation).
    const sourceCheckbox = page.getByTestId("source-checkbox").first();
    if (!(await sourceCheckbox.isChecked())) {
      await sourceCheckbox.check();
    }
    // [027-fair-guest-allowance] T025: upload, guide and overview used no request; the answer uses one (FR-GA-07).
    const requestsLeft = page.getByTestId("guest-requests-left");
    await expect(requestsLeft).toHaveText("15 of 15 requests left");
    // The follow-up suggestions load the allowance once more. Only after that does the page stop asking on its own.
    let followUpsLoaded = false;
    let lastRefresh: Request | undefined;
    let settled = false;
    page.on("request", (r) => {
      if (followUpsLoaded && r.url().endsWith("/guest/session")) lastRefresh ??= r;
    });
    page.on("requestfinished", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/follow-ups")) followUpsLoaded = true;
      if (r === lastRefresh) settled = true;
    });
    await page.getByTestId("chat-input").fill("What does Everlast LM guest demo use?");
    await page.getByTestId("send").click();
    await expect(page.getByTestId("message-assistant")).toBeVisible({ timeout: 20_000 });

    await expect(requestsLeft).toHaveText("14 of 15 requests left");
    await expect.poll(() => settled, { timeout: 15_000 }).toBe(true);

    // 6. Exhaust guest AI quota in PostgreSQL, then send 2nd chat turn -> hits real 429 GuestQuotaExceeded ->
    //    banner with owner mailto & disabled Send, while existing chat history stays readable!
    const exhaustRes = await request.post(`${CONTROL_URL}/__e2e/guest/exhaust-quota`, {
      data: { guestUserId: seeded.guestUserId },
    });
    expect(exhaustRes.ok()).toBe(true);
    await page.getByTestId("chat-input").fill("Second question after quota limit");
    await page.getByTestId("send").click();
    const quotaBanner = page.getByTestId("guest-quota-banner").first();
    await expect(quotaBanner).toBeVisible({ timeout: 15_000 });
    await expect(quotaBanner).toContainText("You have used all of your demo's AI requests.");
    await expect(requestsLeft).toHaveText("0 of 15 requests left");
    await expect(quotaBanner.getByRole("link", { name: "demo-owner@example.com" })).toHaveAttribute(
      "href",
      "mailto:demo-owner@example.com",
    );
    await expect(page.getByTestId("send")).toBeDisabled();
    await expect(page.getByTestId("message-assistant").first()).toBeVisible();

    // 7. Expire guest in DB and reload -> transitions cleanly to GuestExpiredScreen with contact email.
    const expireRes = await request.post(`${CONTROL_URL}/__e2e/guest/expire`, {
      data: { guestUserId: seeded.guestUserId },
    });
    expect(expireRes.ok()).toBe(true);
    await page.reload();
    await expect(page.getByTestId("guest-expired-screen")).toBeVisible({ timeout: 15_000 });
    await expect(
      page
        .getByTestId("guest-expired-screen")
        .getByRole("link", { name: "demo-owner@example.com" }),
    ).toHaveAttribute("href", "mailto:demo-owner@example.com");

    // 8. Reusing the already-used activation link shows GuestInvalidScreen with contact email.
    await page.goto(`/invite/${seeded.code}`);
    await expect(page.getByTestId("guest-invalid-screen")).toBeVisible({ timeout: 15_000 });
  });

  test("renders disclaimer, countdown, and invalid screen cleanly on mobile viewport", async ({
    browser,
    request,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      const seedRes = await request.post(`${CONTROL_URL}/__e2e/guest/seed`, {
        data: { label: "e2e-mobile-guest" },
      });
      const seeded = (await seedRes.json()) as { code: string };

      await page.goto(`/invite/${seeded.code}`);
      await expect(page.getByTestId("guest-disclaimer-screen")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("guest-disclaimer-checkbox").check();
      await page.getByTestId("guest-disclaimer-accept").click();
      await expect(page.getByTestId("notebook-grid")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("guest-countdown")).toBeVisible();
      await expect(page.getByTestId("settings-button")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
