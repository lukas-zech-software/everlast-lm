import { expect, test, type Page } from "@playwright/test";
import { createNotebook, signIn, uniqueEmail } from "./helpers.ts";

/**
 * T025/T026 — FR-UI-01 adaptive 3-column workspace (exact breakpoints, collapse, persistence). Ported from
 * v4.0-legacy apps/web/test/layout.spec.ts by specs/016 T084 (DEV-08): the source-count pill, chat draft, notes,
 * Studio tiles and citation journeys (UI-E04/UI-E05) return with 4.5.2 and later packages.
 */

async function openNotebook(page: Page) {
  const email = uniqueEmail("ui");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  await page.goto(`/notebook/${id}`);
  return { email, id };
}

test("UI-E01: 1440x900 shows Sources, Chat and Studio together", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNotebook(page);
  for (const panel of ["panel-sources", "panel-chat", "panel-studio"])
    await expect(page.getByTestId(panel)).toBeVisible();
  await expect(page.getByTestId("workspace-tabs")).toBeHidden();
  await expect(page.getByTestId("notebook-title")).toBeVisible();
  await expect(page.getByTestId("user-profile")).toBeVisible();
});

test("UI-E02: collapsing both side panels widens Chat; preference persists", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNotebook(page);
  const chat = page.getByTestId("panel-chat");
  const before = (await chat.boundingBox())!.width;
  await page.getByTestId("collapse-left").click();
  await page.getByTestId("collapse-right").click();
  await expect.poll(async () => (await chat.boundingBox())!.width).toBeGreaterThan(before + 400);
  await page.reload();
  await expect(page.getByTestId("workspace")).toHaveAttribute("data-left-collapsed", "");
  await expect(page.getByTestId("workspace")).toHaveAttribute("data-right-collapsed", "");
  await page.getByTestId("expand-left").click();
  await expect(page.getByTestId("panel-sources")).toBeVisible();
});

for (const [width, expected] of [
  [800, { tabs: true, right: false, label: "tabbed" }],
  [1023, { tabs: true, right: false, label: "tabbed" }],
  [1024, { tabs: false, right: true, label: "3 columns, Studio collapsed" }],
  [1100, { tabs: false, right: true, label: "3 columns, Studio collapsed" }],
  [1279, { tabs: false, right: true, label: "3 columns, Studio collapsed" }],
  [1280, { tabs: false, right: false, label: "3 columns, both expanded" }],
  [1440, { tabs: false, right: false, label: "3 columns, both expanded" }],
] as const) {
  test(`UI-E03: at ${String(width)}px the default layout is ${expected.label}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openNotebook(page);
    const workspace = page.getByTestId("workspace");
    if (expected.tabs) {
      await expect(page.getByTestId("workspace-tabs")).toBeVisible();
      await expect(page.getByTestId("panel-chat")).toBeVisible();
      await expect(page.getByTestId("panel-sources")).toBeHidden();
      await page.getByTestId("tab-sources").click();
      await expect(page.getByTestId("panel-sources")).toBeVisible();
      await page.getByTestId("tab-chat").click();
      await expect(page.getByTestId("panel-chat")).toBeVisible();
    } else {
      await expect(page.getByTestId("workspace-tabs")).toBeHidden();
      await expect(page.getByTestId("panel-sources")).toBeVisible();
      if (expected.right) await expect(workspace).toHaveAttribute("data-right-collapsed", "");
      else await expect(workspace).not.toHaveAttribute("data-right-collapsed", "");
      await expect(workspace).not.toHaveAttribute("data-left-collapsed", "");
    }
  });
}
