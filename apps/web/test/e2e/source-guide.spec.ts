import { expect, test } from "@playwright/test";
import { addTextSource, createNotebook, signIn, uniqueEmail, waitReady } from "./helpers.ts";

/**
 * [018-curation-text-studio] T046 — Gate v2.0 #1 journey (FR-SI-02, FR-009): a source reaches `Ready`, the Ready
 * watcher generates its Source Guide (deterministic structured double), the inspector shows the card above the text
 * and a topic chip sends a grounded chat turn about that topic.
 */
test("Ready source → guide card above the text → topic chip sends a grounded turn", async ({
  page,
}) => {
  const email = uniqueEmail("guide");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  await addTextSource(
    page.request,
    email,
    id,
    "Zero Trust networking requires mutual TLS on every internal port. Server Alpha enforces it.",
  );
  await waitReady(page.request, email, id, 1);
  await page.goto(`/notebook/${id}`);

  await page.getByTestId("source-title").click();
  const inspector = page.getByTestId("source-inspector");
  const guide = inspector.getByTestId("source-guide");
  await expect(guide).toBeVisible();
  await expect(guide.getByTestId("source-guide-summary")).toBeVisible({ timeout: 15_000 });
  const guideBox = await guide.boundingBox();
  const textBox = await inspector.getByTestId("inspector-scroll").boundingBox();
  expect(guideBox!.y).toBeLessThan(textBox!.y);

  const chip = guide.getByTestId("topic-chip").nth(1);
  const topic = (await chip.textContent())!.trim();
  await chip.click();
  await expect(page.getByTestId("message-user")).toContainText(topic);
  await expect(
    page.getByTestId("message-assistant").getByTestId("citation-badge").first(),
  ).toBeVisible();
});
