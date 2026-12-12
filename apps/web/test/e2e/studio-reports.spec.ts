import { expect, test } from "@playwright/test";
import { addTextSource, createNotebook, signIn, uniqueEmail, waitReady } from "./helpers.ts";

/**
 * [018-curation-text-studio] T056 — ported from v4.0-legacy studio-reports.spec.ts (FR-ST-10, C-02, C-03, D16):
 * the four templates generated from the current selection through the inline runner (deterministic report model),
 * the Briefing doc opened in the viewer with a citation that opens the Source Inspector, converted to a source that joins the
 * selection, then deleted after confirmation.
 */

const HISTORY =
  "The Peace of Westphalia was signed in 1648 by Axel Oxenstierna. Sovereignty is the principle that each state " +
  "has exclusive authority over its own territory. The Congress of Vienna met in 1815 under Klemens Metternich. " +
  "The balance of power is a policy in which states form alliances. Otto von Bismarck proclaimed the German " +
  "Empire in 1871.";

test("generate the four templates, cite, convert to source and delete", async ({ page }) => {
  const email = uniqueEmail("studio");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  await addTextSource(page.request, email, id, HISTORY);
  await waitReady(page.request, email, id, 1);
  await page.goto(`/notebook/${id}`);

  const studio = page.getByTestId("studio-panel");
  for (const subtype of ["briefing_doc", "study_guide", "faq", "timeline"]) {
    await studio.getByTestId(`report-${subtype}`).click();
  }
  await expect(studio.getByTestId("studio-artifact-open")).toHaveCount(4);
  await expect(
    studio.getByTestId("artifact-status-badge").filter({ hasText: "Ready" }),
  ).toHaveCount(4);
  await studio.getByTestId("studio-artifact-open").filter({ hasText: "Briefing doc" }).click();
  const viewer = page.getByTestId("report-viewer");
  await expect(viewer.getByRole("heading", { name: "Executive summary" })).toBeVisible();
  await viewer.getByTestId("citation-badge").first().click();
  await expect(page.getByTestId("inspector-title")).toBeVisible();
  await page.getByTestId("inspector-close").click();

  await viewer.getByTestId("report-convert-to-source").click();
  await waitReady(page.request, email, id, 2);
  await expect(page.getByTestId("source-row")).toHaveCount(2);
  await expect(page.getByTestId("sources-pill")).toContainText("2 sources");

  await viewer.getByTestId("report-delete").click();
  await page.getByTestId("confirm-dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("report-viewer")).toHaveCount(0);
  await expect(studio.getByTestId("studio-artifact")).toHaveCount(3);
});

/**
 * [018-curation-text-studio] T075 (FR-ST-11, FR-SI-02): once the Source Guide is Ready the Create-report modal
 * shows 3–4 suggestions; the pencil copies a template into the prompt, the edited prompt generates a dynamic
 * report that completes.
 */
test("edit a suggested format and generate it", async ({ page }) => {
  const email = uniqueEmail("studio-suggest");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  await addTextSource(page.request, email, id, HISTORY);
  await waitReady(page.request, email, id, 1);
  await page.goto(`/notebook/${id}`);

  const studio = page.getByTestId("studio-panel");
  await studio.getByTestId("create-report").click();
  const modal = page.getByTestId("report-modal");
  const suggestions = modal.getByTestId("report-suggestion");
  await expect(suggestions.first()).toBeVisible({ timeout: 15_000 });
  expect(await suggestions.count()).toBeGreaterThanOrEqual(3);
  await suggestions.first().getByTestId("suggestion-edit").click();
  const prompt = modal.getByTestId("custom-report-prompt");
  await expect(prompt).not.toHaveValue("");
  await prompt.press("End");
  await prompt.pressSequentially(" Keep it short.");
  await modal.getByTestId("generate-report").click();
  await expect(modal).toHaveCount(0);
  await expect(studio.getByTestId("studio-artifact")).toHaveCount(1);
  await expect(
    studio.getByTestId("artifact-status-badge").filter({ hasText: "Ready" }),
  ).toHaveCount(1);
});
