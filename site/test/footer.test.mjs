import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../dist/", import.meta.url);
const targets = ["", "#workflow", "about/", "product/", "engineering/", "journal/", "#contact"];

test("D30: every page has the footer menu with all sections and the contact options", async () => {
  const pages = (await readdir(root, { recursive: true })).filter((name) => name.endsWith(".html"));
  assert(pages.length > 0);
  for (const page of pages) {
    const html = await readFile(new URL(page, root), "utf8");
    const menus = html.match(/<nav class="footer-nav"[\s\S]*?<\/nav>/g) ?? [];
    assert.equal(menus.length, 1, `${page}: expected one footer menu`);
    for (const target of targets) {
      assert(menus[0].includes(`href="/everlast-lm/${target}"`), `${page}: missing ${target}`);
    }
    assert.match(menus[0], /href="https:\/\/calendar\.app\.google\//, page);
    assert.match(menus[0], /href="https:\/\/www\.linkedin\.com\//, page);
  }
});
