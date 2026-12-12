import { expect, test } from "@playwright/test";
import { addTextSource, createNotebook, signIn, uniqueEmail, waitReady } from "./helpers.ts";
/** Ported v4.0-legacy notes-roundtrip.spec.ts: Gate v2.0 #2, FR-NM-02/03, NFR-EVAL-02/04, T036. */
test("save → clear chat → convert → cite only the note-source", async ({ page }) => {
  const email = uniqueEmail("notes");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  const raw = await addTextSource(page.request, email, id, "Project codename is TITAN-77.");
  await waitReady(page.request, email, id, 1);
  await page.goto(`/notebook/${id}`);
  await page.getByTestId("chat-input").fill("What is the project codename?");
  await page.getByTestId("send").click();
  await expect(page.getByTestId("message-assistant")).toContainText("TITAN-77");
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/note") && r.request().method() === "POST",
  );
  await page.getByTestId("save-to-note").click();
  await saved;
  const started = Date.now();
  await expect(page.getByTestId("saved-response-note")).toBeVisible();
  expect(Date.now() - started).toBeLessThan(300);
  await page.getByTestId("saved-response-note").getByTestId("citation-badge").click();
  await expect(page.getByTestId("inspector-title")).toBeVisible();
  await page.getByTestId("clear-chat").click();
  await page
    .getByTestId("confirm-dialog")
    .getByRole("button", { name: "Clear chat", exact: true })
    .click();
  await expect(page.getByTestId("message-assistant")).toHaveCount(0);
  await expect(page.getByTestId("saved-response-note")).toBeVisible();
  await page.getByTestId("convert-to-source").click();
  await waitReady(page.request, email, id, 2);
  await page.getByTestId("inspector-close").click();
  await expect(page.getByTestId("source-row")).toHaveCount(2);
  await page.locator(`[data-source-id="${raw}"]`).getByTestId("source-checkbox").uncheck();
  await expect(page.getByTestId("sources-pill")).toContainText("1 source");
  await page.getByTestId("chat-input").fill("What is the project codename?");
  await page.getByTestId("send").click();
  await expect(page.getByTestId("message-assistant")).toContainText("TITAN-77");
  await page.getByTestId("message-assistant").getByTestId("citation-badge").click();
  await expect(page.getByTestId("inspector-title")).toHaveText("What is the project codename?");
});
