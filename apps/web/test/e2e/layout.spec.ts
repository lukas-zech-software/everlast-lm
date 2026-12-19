import { expect, test, type Page } from "@playwright/test";
import { addTextSource, createNotebook, signIn, uniqueEmail, waitReady } from "./helpers.ts";

/**
 * specs/017 T038 — FR-UI-01 adaptive 3-column workspace (exact breakpoints, collapse, persistence,
 * draft preservation, and citation reveal across panels/tabs) keeping the Studio placeholder for 4.5.3/4.5.4.
 */

async function openNotebook(page: Page, sources = 3) {
  const email = uniqueEmail("ui");
  await signIn(page, email);
  const id = await createNotebook(page.request, email);
  for (let i = 0; i < sources; i++)
    await addTextSource(page.request, email, id, `Section ${i + 1} explains topic ${i + 1}.`);
  await waitReady(page.request, email, id, sources);
  await page.goto(`/notebook/${id}`);
  return { email, id };
}

test("UI-E01: 1440x900 shows Sources, Chat and Studio together with '3 sources' and Studio placeholder", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNotebook(page, 3);
  for (const panel of ["panel-sources", "panel-chat", "panel-studio"])
    await expect(page.getByTestId(panel)).toBeVisible();
  await expect(page.getByTestId("sources-pill")).toHaveText("3 sources");
  await expect(page.getByRole("region", { name: "Notes" })).toBeVisible();
  await expect(page.getByTestId("workspace-tabs")).toBeHidden();
  await expect(page.getByTestId("notebook-title")).toBeVisible();
  await expect(page.getByTestId("user-profile")).toBeVisible();
});

test("UI-E02: collapsing both side panels widens Chat and keeps the draft; preference persists", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNotebook(page, 1);
  const chat = page.getByTestId("panel-chat");
  const before = (await chat.boundingBox())!.width;
  await page.getByTestId("chat-input").fill("Summarize section 2");
  await page.getByTestId("collapse-left").click();
  await page.getByTestId("collapse-right").click();
  await expect.poll(async () => (await chat.boundingBox())!.width).toBeGreaterThan(before + 400);
  await expect(page.getByTestId("chat-input")).toHaveValue("Summarize section 2");
  await page.reload();
  await expect(page.getByTestId("workspace")).toHaveAttribute("data-left-collapsed", "");
  await expect(page.getByTestId("workspace")).toHaveAttribute("data-right-collapsed", "");
  await page.getByTestId("expand-left").click();
  await expect(page.getByTestId("source-list")).toBeVisible();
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
    await openNotebook(page, 1);
    const workspace = page.getByTestId("workspace");
    if (expected.tabs) {
      await expect(page.getByTestId("workspace-tabs")).toBeVisible();
      await expect(page.getByTestId("panel-chat")).toBeVisible();
      await expect(page.getByTestId("panel-sources")).toBeHidden();
      await page.getByTestId("chat-input").fill("draft kept across tabs");
      await page.getByTestId("tab-sources").click();
      await expect(page.getByTestId("panel-sources")).toBeVisible();
      await page.getByTestId("tab-chat").click();
      await expect(page.getByTestId("chat-input")).toHaveValue("draft kept across tabs");
    } else {
      await expect(page.getByTestId("workspace-tabs")).toBeHidden();
      await expect(page.getByTestId("panel-sources")).toBeVisible();
      if (expected.right) await expect(workspace).toHaveAttribute("data-right-collapsed", "");
      else await expect(workspace).not.toHaveAttribute("data-right-collapsed", "");
      await expect(workspace).not.toHaveAttribute("data-left-collapsed", "");
    }
  });
}

test("UI-E04: a citation click while Sources is collapsed un-collapses it and highlights the passage", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openNotebook(page, 2);
  await page.getByTestId("chat-input").fill("Explain topic 2");
  await page.getByTestId("send").click();
  const badge = page.getByTestId("citation-badge").first();
  await expect(badge).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("collapse-left").click();
  await expect(page.getByTestId("source-list")).toBeHidden();
  await badge.click();
  await expect(page.getByTestId("source-inspector")).toBeVisible();
  await expect(page.locator(".chunk-highlight")).toBeInViewport();
  await expect(page.getByTestId("panel-chat")).toBeVisible();
});

test("UI-E05: on narrow screens a citation click switches to the Sources tab and keeps the chat state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await openNotebook(page, 1);
  await page.getByTestId("chat-input").fill("Explain topic 1");
  await page.getByTestId("send").click();
  const badge = page.getByTestId("citation-badge").first();
  await expect(badge).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("chat-input").fill("follow-up draft");
  await badge.click();
  await expect(page.getByTestId("panel-sources")).toBeVisible();
  await expect(page.locator(".chunk-highlight")).toBeInViewport();
  await page.getByTestId("tab-chat").click();
  await expect(page.getByTestId("chat-input")).toHaveValue("follow-up draft");
  await expect(page.getByTestId("message-assistant")).toHaveCount(1);
});

test("FR-UI-01 / FR-UI-02: the workspace and settings fit a narrow phone in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openNotebook(page, 0);
  const title = page.getByTestId("notebook-title");
  const composer = page.getByTestId("chat-input");
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(composer).toBeInViewport({ ratio: 1 });
  const workspace = page.getByTestId("workspace");
  const chat = page.getByTestId("panel-chat");
  const [workspaceBox, chatBox] = await Promise.all([workspace.boundingBox(), chat.boundingBox()]);
  expect(
    Math.abs(workspaceBox!.y + workspaceBox!.height - chatBox!.y - chatBox!.height),
  ).toBeLessThan(12);

  await page.getByTestId("settings-menu").click();
  const settings = page.getByTestId("settings-panel");
  await expect(settings).toBeInViewport({ ratio: 1 });
  await page.getByTestId("theme-dark").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(settings).toBeInViewport({ ratio: 1 });
  await page.getByTestId("theme-light").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByTestId("settings-menu").click();

  await page.getByTestId("tab-studio").click();
  await expect(page.getByTestId("report-briefing_doc")).toBeDisabled();
  await expect(page.getByTestId("add-note")).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
});
