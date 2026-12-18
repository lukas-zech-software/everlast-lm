import { expect, test } from "@playwright/test";
import { addTextSource, createNotebook, signIn, uniqueEmail, waitReady } from "./helpers.ts";

/**
 * [018-curation-text-studio] T070 — chat control journey (FR-GC-04, FR-GC-05, FR-GC-07, FR-GC-09): overview →
 * starter prompt → follow-up chip → configure Custom (5,000 accepted / 5,001 rejected) → copy with citations →
 * thumbs-down "Incorrect citation", kept after a reload.
 */

const TEXT =
  "The key points of the harbour plan are a new breakwater, a ferry terminal and a fish market. " +
  "The source says the breakwater protects the harbour from winter storms. " +
  "The ferry terminal opens in 2028 and the fish market moves next to it.";

test("overview, follow-ups, configuration, copy and feedback", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const email = uniqueEmail("chat-control");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  await addTextSource(page.request, email, id, TEXT);
  await waitReady(page.request, email, id, 1);
  await page.goto(`/notebook/${id}`);

  const overview = page.getByTestId("notebook-overview");
  await expect(overview.getByTestId("starter-prompt")).toHaveCount(3, { timeout: 6000 });
  await overview.getByTestId("starter-prompt").filter({ hasText: "key points" }).click();
  await expect(page.getByTestId("message-assistant")).toHaveCount(1);
  await expect(
    page.getByTestId("message-assistant").getByTestId("citation-badge").first(),
  ).toBeVisible();

  const chip = page.getByTestId("follow-up-chip").first();
  await expect(chip).toBeVisible({ timeout: 1000 });
  await chip.click();
  await expect(page.getByTestId("message-user")).toHaveCount(2);
  await expect(page.getByTestId("chat-status")).toHaveCount(0);

  await page.getByTestId("configure-chat").click();
  const dialog = page.getByTestId("chat-config-dialog");
  await dialog.getByTestId("style-custom").check();
  await dialog.getByTestId("custom-instructions").fill("x".repeat(5001));
  await expect(dialog.getByTestId("custom-instructions-counter")).toHaveText("5001 / 5000");
  await expect(dialog.getByTestId("chat-config-save")).toBeDisabled();
  await dialog.getByTestId("custom-instructions").fill("x".repeat(5000));
  await dialog.getByTestId("chat-config-save").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("chat-config-indicator")).toHaveText("Custom · Default");

  const answer = page.getByTestId("message-assistant").first();
  await answer.getByTestId("copy-with-citations").click();
  await expect(page.getByTestId("toast")).toHaveText("Copied to clipboard");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("[1]");
  expect(copied).toContain("Sources:");

  await answer.getByTestId("rate-down").click();
  const popover = answer.getByTestId("feedback-popover");
  await popover.getByLabel("Incorrect citation").check();
  await popover.getByTestId("feedback-submit").click();
  await expect(answer.getByTestId("rate-down")).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(
    page.getByTestId("message-assistant").first().getByTestId("rate-down"),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("chat-config-indicator")).toHaveText("Custom · Default");
});
