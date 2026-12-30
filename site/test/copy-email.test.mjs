import assert from "node:assert/strict";
import { test } from "node:test";
import { wireCopyButton } from "../src/lib/copy-email.ts";

function fakeButton(email) {
  const button = new EventTarget();
  return Object.assign(button, { dataset: { copyEmail: email }, textContent: "Copy email" });
}

const click = async (button) => {
  button.dispatchEvent(new Event("click"));
  await new Promise((resolve) => setImmediate(resolve));
};

test("the copy button copies the address, confirms it and resets", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const button = fakeButton("someone@example.com");
  const status = { textContent: "" };
  const copied = [];
  wireCopyButton(button, status, async (text) => {
    copied.push(text);
    return true;
  });
  await click(button);
  assert.deepEqual(copied, ["someone@example.com"]);
  assert.equal(button.textContent, "Copied");
  assert.match(status.textContent, /copied to clipboard/);
  t.mock.timers.tick(2400);
  assert.equal(button.textContent, "Copy email");
  assert.equal(status.textContent, "");
});

test("the copy button shows the address when the browser refuses to copy", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const button = fakeButton("someone@example.com");
  const status = { textContent: "" };
  wireCopyButton(button, status, async () => false);
  await click(button);
  assert.equal(button.textContent, "Select email to copy");
  assert.equal(status.textContent, "someone@example.com");
});
