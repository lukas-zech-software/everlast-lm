import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const html = (path) => readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");

test("D30: the hero links to the about page", async () => {
  const hero = /<section class="pf-hero"[\s\S]*?<\/section>/.exec(await html(""))?.[0] ?? "";
  assert.match(hero, /href="\/everlast-lm\/about\/"/);
});

test("D30/NFR-SEC-01: the about page is a summary without dates or private contact details", async () => {
  const about = await html("about/");
  const main = /<main[\s\S]*<\/main>/.exec(about)?.[0] ?? "";
  assert.equal(main.match(/class="pf-station"/g)?.length, 7);
  assert.doesNotMatch(main.replace(/<[^>]+>/g, " "), /\b(?:19|20)\d{2}\b/, "Contains a year");
  const body = about.slice(about.indexOf("<body"));
  assert.doesNotMatch(body, /tel:|\+49|@gmail\.com/, "Contains private contact details");
});
