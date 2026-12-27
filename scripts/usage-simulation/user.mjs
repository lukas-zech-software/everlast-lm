/**
 * One simulated user (Gate v4.6 #3, FR-034): does only what a person can do, through the public API or the website.
 */
import { ApiError, createClient } from "../cloud-dev/api.mjs";
import { addTextSource, createArtifact, createNotebook } from "../cloud-dev/stages.mjs";

const ANSWER_TIMEOUT_MS = 180_000;
const FOLLOW_UPS_TIMEOUT_MS = 30_000;

/** The telemetry counts everything except a refusal as answered, also a question that Chat asks back. */
const outcomeOf = (messages) =>
  messages.findLast(({ role }) => role === "assistant").kind === "refusal" ? "refused" : "answered";

/** The data of one server-sent event of the finished response, or `undefined`. */
function eventData(text, name) {
  const block = text
    .split(/\r?\n\r?\n/)
    .find((part) => new RegExp(`^event:\\s*${name}$`, "m").test(part));
  const data = block && /^data:\s*(.*)$/m.exec(block)?.[1];
  return data && JSON.parse(data);
}

async function askThroughApi(client, { notebook, sources, text }) {
  let messages;
  try {
    ({ messages } = await client.chatTurn(notebook, sources, text));
  } catch (error) {
    // The stream reported the failure itself. After any other error, nobody knows whether the attempt counted.
    if (error instanceof ApiError && error.status === 200) return { outcome: "failed" };
    throw error;
  }
  const outcome = outcomeOf(messages);
  if (outcome === "answered") {
    // The website asks for suggestions after each answer. They are optional, so an error changes nothing.
    const { id } = messages.findLast(({ role }) => role === "assistant");
    const path = `/api/notebooks/${notebook}/chat/messages/${id}/follow-ups`;
    await client.call("POST", path, { active_source_ids: sources }).catch(() => {});
  }
  return { outcome };
}

async function openWebsite(browser, { webUrl, credentials }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(webUrl);
  await page.getByTestId("signin-email").fill(credentials.email);
  if (credentials.password) await page.getByTestId("signin-password").fill(credentials.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByTestId("notebook-grid").waitFor({ timeout: 60_000 });
  return page;
}

async function askOnWebsite(page, { webUrl, notebook, text }) {
  const address = `${webUrl}/notebook/${notebook}`;
  if (page.url() !== address) await page.goto(address);
  const isPost = (path) => (response) =>
    response.url().endsWith(path) && response.request().method() === "POST";
  const turn = page.waitForResponse(isPost("/chat/turns"), { timeout: ANSWER_TIMEOUT_MS });
  turn.catch(() => {}); // If typing or sending fails, nobody waits for it any more.
  const followUps = page
    .waitForResponse(isPost("/follow-ups"), { timeout: ANSWER_TIMEOUT_MS + FOLLOW_UPS_TIMEOUT_MS })
    .catch(() => {});
  await page.getByTestId("chat-input").fill(text);
  await page.getByTestId("send").click();
  const stream = await (await turn).text();
  if (eventData(stream, "error")) return { outcome: "failed" };
  const outcome = outcomeOf(eventData(stream, "final").messages);
  if (outcome === "answered") {
    await Promise.race([followUps, page.waitForTimeout(FOLLOW_UPS_TIMEOUT_MS)]);
  }
  return { outcome };
}

/** Signs in through the API at once, and on the website when the first question needs it. */
export async function connectUser({ apiUrl, webUrl, credentials, openBrowser }) {
  const client = createClient({ baseUrl: apiUrl, timeoutMs: ANSWER_TIMEOUT_MS });
  await client.signIn(credentials.email, credentials.password);
  await client.call("GET", "/api/notebooks");
  let page;
  return {
    createNotebook: (title) => createNotebook(client, title),
    addDocument: (notebook, text, attemptId) => addTextSource(client, notebook, text, attemptId),
    createReport: (notebook, sources) =>
      createArtifact(client, notebook, sources, { plugin_type: "report", subtype: "briefing_doc" }),
    async ask({ via, ...question }) {
      if (via === "api") return askThroughApi(client, question);
      page ??= await openWebsite(await openBrowser(), { webUrl, credentials });
      return askOnWebsite(page, { webUrl, ...question });
    },
    async close() {
      await page?.context().close();
    },
  };
}
