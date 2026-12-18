import { expect, test } from "@playwright/test";
import {
  addTextSource,
  apiCall,
  createNotebook,
  signIn,
  uniqueEmail,
  waitReady,
} from "./helpers.ts";

/**
 * [018-curation-text-studio] T083 — workspace comfort journey (FR-WM-02, FR-WM-03, FR-UI-02, SC-004): the first
 * Ready source sets the topic icon, the source count shows on the card, a custom icon wins, pin + sort + list view
 * survive a reload, the dark theme applies at once and before the first paint after a reload, and a German output
 * language keeps citations on the English source text.
 */

test("topic icon, custom icon, pin, sort, view and theme", async ({ page }) => {
  const email = uniqueEmail("comfort");
  await signIn(page, email);
  await expect(page.getByTestId("home-empty")).toContainText("Create your first notebook");

  const zeta = await createNotebook(page.request, email, "Zeta research");
  await createNotebook(page.request, email, "Alpha notes");
  await addTextSource(
    page.request,
    email,
    zeta,
    "Tides follow the moon. Spring tides are stronger.",
  );
  await waitReady(page.request, email, zeta, 1);
  await expect
    .poll(
      async () =>
        (
          await apiCall<{ notebook: { icon_emoji: string } }>(
            page.request,
            email,
            "GET",
            `/api/notebooks/${zeta}`,
          )
        ).notebook.icon_emoji,
    )
    .toBe("🧭");

  await page.reload();
  const card = (title: string) => page.getByRole("listitem").filter({ hasText: title });
  await expect(card("Zeta research").getByTestId("card-sources")).toHaveText("1 source");
  await expect(card("Zeta research").getByTestId("notebook-icon")).toHaveText("🧭");

  await card("Alpha notes").getByTestId("notebook-icon").click();
  await page.getByTestId("emoji-picker").getByRole("button", { name: "🧪" }).click();
  await expect(card("Alpha notes").getByTestId("notebook-icon")).toHaveText("🧪");

  await page.getByTestId("home-sort").selectOption("title_asc");
  await expect(page.getByTestId("card-title").first()).toHaveText("Alpha notes");
  await card("Zeta research").getByTestId("notebook-pin").click();
  await expect(page.getByTestId("card-title").first()).toHaveText("Zeta research");
  await page.getByTestId("view-list").click();
  await expect(page.getByTestId("notebook-row")).toHaveCount(2);

  await page.getByTestId("settings-menu").click();
  await page.getByTestId("theme-dark").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  // The nonce-carrying inline script sets the theme while parsing, before the API answers (no light flash).
  const cspErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && msg.text().includes("Content Security Policy"))
      cspErrors.push(msg.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      (window as unknown as { themeAtParse?: string | undefined }).themeAtParse =
        document.documentElement.dataset.theme;
    });
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(
      () => (window as unknown as { themeAtParse?: string | undefined }).themeAtParse,
    ),
  ).toBe("dark");
  expect(cspErrors).toEqual([]);
  await expect(page.getByTestId("notebook-row")).toHaveCount(2);
  await expect(page.getByTestId("card-title").first()).toHaveText("Zeta research");
  await expect(page.getByTestId("home-sort")).toHaveValue("title_asc");

  await page.getByTestId("notebook-row").filter({ hasText: "Alpha notes" }).click();
  await expect(page.getByTestId("notebook-title")).toHaveValue("Alpha notes");
  await expect(page.getByRole("button", { name: "Change notebook icon" })).toHaveText("🧪");
  await page.getByTestId("home-link").click();
  await page.getByTestId("home-sort").selectOption("recent");
  // Pinned first; then the notebook opened last.
  await expect(page.getByTestId("card-title")).toHaveText(["Zeta research", "Alpha notes"]);

  // German output language: stored for the user, effective in the notebook; citations keep the source text.
  await page.getByTestId("settings-menu").click();
  await page.getByTestId("output-language").selectOption("de-DE");
  await expect
    .poll(
      async () =>
        (
          await apiCall<{ preferences: { effective_output_language: string } }>(
            page.request,
            email,
            "GET",
            `/api/notebooks/${zeta}/preferences`,
          )
        ).preferences.effective_output_language,
    )
    .toBe("de-DE");
  await page.goto(`/notebook/${zeta}`);
  await page.getByTestId("chat-input").fill("Why are spring tides stronger?");
  await page.getByTestId("chat-input").press("Enter");
  const answer = page.getByTestId("message-assistant");
  await expect(answer.getByTestId("citation-badge").first()).toBeVisible();
  await expect(answer).toContainText("Tides follow the moon.");
  // FR-UI-02 (T090): the dark theme reaches the workspace panels (answer card), not only the page background.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await answer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    "rgb(28, 32, 41)",
  );
});
