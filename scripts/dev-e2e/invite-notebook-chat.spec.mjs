import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const SOURCE_FILES = ["lantern-field-station.pdf", "lantern-supplies.pdf"];

function invitationUrl() {
  const originValue = process.env.EVERLAST_DEV_WEB_ORIGIN;
  if (!originValue || !URL.canParse(originValue)) {
    throw new Error("Set EVERLAST_DEV_WEB_ORIGIN to the dev web origin.");
  }
  const webOrigin = new URL(originValue);
  if (webOrigin.protocol !== "https:" || webOrigin.href !== `${webOrigin.origin}/`) {
    throw new Error("EVERLAST_DEV_WEB_ORIGIN must be an HTTPS origin without a path.");
  }

  const value = process.env.EVERLAST_DEV_INVITE_URL;
  if (!value) {
    throw new Error("Set EVERLAST_DEV_INVITE_URL to a fresh dev guest invitation URL.");
  }
  if (!URL.canParse(value)) {
    throw new Error("EVERLAST_DEV_INVITE_URL is not a valid URL.");
  }
  const url = new URL(value);
  if (
    url.origin !== webOrigin.origin ||
    !/^\/invite\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error("EVERLAST_DEV_INVITE_URL must be a guest invitation on the dev web origin.");
  }
  return url.href;
}

async function enterGuestWorkspace(page) {
  const url = invitationUrl();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  } catch {
    // A Playwright navigation error can contain the single-use invitation code.
    throw new Error("Could not open the dev invitation page.");
  }

  const disclaimer = page.getByTestId("guest-disclaimer-screen");
  const grid = page.getByTestId("notebook-grid");
  const invalid = page.getByTestId("guest-invalid-screen");
  const expired = page.getByTestId("guest-expired-screen");
  const signIn = page.getByTestId("signin-email");

  // Dev can wake its paused database on demand (FR-GA-04).
  await expect(disclaimer.or(grid).or(invalid).or(expired).or(signIn).first()).toBeVisible({
    timeout: 6 * 60_000,
  });
  await expect(invalid, "Use a valid, unused dev invitation").toBeHidden();
  await expect(expired, "The guest session must be active").toBeHidden();
  await expect(signIn, "The invitation must authenticate without a sign-in form").toBeHidden();

  if (await disclaimer.isVisible()) {
    await page.getByTestId("guest-disclaimer-checkbox").check();
    await page.getByTestId("guest-disclaimer-accept").click();
  }
  await expect(grid).toBeVisible();
  await expect(page.getByTestId("guest-countdown")).toBeVisible();
  await expect(page.getByTestId("guest-requests-left")).toBeVisible();
  await expect(signIn).toHaveCount(0);
}

async function createNotebookAndUploadPdfs(page) {
  await page.getByTestId("create-notebook").click();
  await expect(page).toHaveURL(/\/notebook\/[^/]+$/);
  await expect(page.getByTestId("notebook-title")).toBeVisible();
  await expect(page.getByTestId("guest-countdown")).toBeVisible();
  await expect(page.getByTestId("add-sources-modal")).toBeVisible();
  await page
    .getByTestId("file-input")
    .setInputFiles(
      SOURCE_FILES.map((file) => fileURLToPath(new URL(`./fixtures/${file}`, import.meta.url))),
    );

  const rows = page.getByTestId("source-row");
  await expect(rows).toHaveCount(SOURCE_FILES.length);
  for (const file of SOURCE_FILES) {
    const row = rows.filter({ has: page.getByRole("button", { name: file, exact: true }) });
    await expect(row).toHaveAttribute("data-status", "Ready", { timeout: 120_000 });
    await expect(row.getByTestId("source-checkbox")).toBeChecked();
  }
  await expect(page.getByTestId("sources-pill")).toHaveText("2 sources");
}

async function ask(page, turn, question, expectedFacts) {
  const input = page.getByTestId("chat-input");
  const send = page.getByTestId("send");
  await input.fill(question);
  await expect(send).toBeEnabled();
  await send.click();

  const userMessages = page.getByTestId("message-user");
  const answers = page.getByTestId("message-assistant");
  // The dev app publishes the user message and verified answer together after generation.
  await expect(answers).toHaveCount(turn, { timeout: 120_000 });
  await expect(userMessages).toHaveCount(turn);
  await expect(userMessages.nth(turn - 1)).toContainText(question);
  await expect(page.getByTestId("chat-status")).toBeHidden({ timeout: 120_000 });
  const answer = answers.nth(turn - 1);
  for (const fact of expectedFacts) {
    await expect(answer).toContainText(fact);
  }
  await expect(answer.getByTestId("citation-badge").first()).toBeVisible();
}

// Live browser coverage: FR-GA-01/03/04, FR-WM-01, FR-SI-01/03, FR-GC-01/02/06.
// CC-09: the test interacts only through the browser; it has no application or database imports.
test("dev guest creates a notebook, uploads two PDFs and asks grounded follow-up questions", async ({
  page,
}) => {
  await test.step("Verify invitation-based guest authentication", async () => {
    await enterGuestWorkspace(page);
  });
  await test.step("Create a notebook and wait for both PDFs to be ready", async () => {
    await createNotebookAndUploadPdfs(page);
  });
  await test.step("Ask a question spanning both PDFs", async () => {
    await ask(
      page,
      1,
      "Which country is the Lantern field station in, and what color is its spare battery crate?",
      [/\bNorway\b/i, /\byellow\b/i],
    );
  });
  await test.step("Ask a contextual follow-up in the same chat", async () => {
    await ask(page, 2, "What is its emergency radio channel?", [/\b17\b/]);
  });
});
