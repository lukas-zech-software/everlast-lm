export const question = "When can students use the evening study room?";

export async function assertDemo(page) {
  const title = await page.getByRole("textbox", { name: "Notebook title" }).inputValue();
  if (title !== "Harbour Library pilot")
    throw new Error("Open the dedicated Harbour Library pilot notebook.");
  for (const filename of ["Pilot brief.pdf", "Opening hours.pdf"]) {
    await page.getByRole("button", { name: filename, exact: true }).waitFor();
  }
}

function handles(page) {
  return {
    chat: page.getByRole("region", { name: "Chat" }),
    opening: page.getByRole("checkbox", { name: "Select Opening hours.pdf" }),
    composer: page.getByRole("textbox", { name: "Ask a question about selected sources" }),
    send: page.getByRole("button", { name: "Send", exact: true }),
  };
}

async function ask({ click, wait }, composer, send) {
  await click(composer);
  await composer.pressSequentially(question, { delay: 50 });
  await wait(850);
  await click(send);
}

export async function firstAnswer({ page, take, still }) {
  await assertDemo(page);
  const { chat, composer, send } = handles(page);
  if (await chat.getByRole("article").count())
    throw new Error("Use a fresh conversation in the dedicated demo.");
  if (!(await page.getByRole("checkbox", { name: "Select all sources" }).isChecked())) {
    throw new Error("Select both demo sources before recording.");
  }
  await take("grounded-chat", async (action) => {
    await action.wait(850);
    await ask(action, composer, send);
    await chat
      .getByRole("button", { name: /Citation 1: Opening hours/ })
      .first()
      .waitFor({ timeout: 45000 });
    await action.wait(4200);
  });
  return still("answer");
}

export async function showCitation({ page, take, still }) {
  await assertDemo(page);
  const { chat } = handles(page);
  await take("citation-open", async ({ click, wait }) => {
    await wait(650);
    await click(chat.getByRole("button", { name: /Citation 1: Opening hours/ }).first());
    const guide = page.getByRole("button", { name: "Source guide", exact: true });
    await guide.waitFor();
    await wait(2200);
    if ((await guide.getAttribute("aria-expanded")) === "true") await click(guide);
    await wait(5300);
  });
  return still("citation");
}

export async function changedScope({ page, take, still }) {
  await assertDemo(page);
  const { chat, opening, composer, send } = handles(page);
  if ((await chat.getByRole("article").count()) !== 2 || !(await opening.isChecked())) {
    throw new Error("The first cited exchange and both selected sources must be visible.");
  }
  await take("source-scope", async (action) => {
    await action.wait(850);
    await action.click(opening);
    await action.wait(1400);
    await ask(action, composer, send);
    await chat
      .getByRole("article")
      .nth(3)
      .getByRole("button", { name: "Save to note" })
      .waitFor({ timeout: 45000 });
    await action.wait(6200);
  });
  const result = await chat.getByRole("article").nth(3).innerText();
  return { image: await still("scope"), result };
}
