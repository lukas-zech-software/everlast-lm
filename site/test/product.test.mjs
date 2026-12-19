import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const html = (path) => readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");

test("D30/NFR-SEC-01: pending media leaves a readable tour without a player or login", async () => {
  const home = await html("");
  const product = await html("product/");
  assert.match(home, /Private application · No public live demo/);
  assert.match(home, /data-media="S01"/);
  assert.match(product, /id="walkthrough"/);
  assert.match(product, /Recording pending/);
  assert.match(product, /Thursday from 18:00 to 21:00/);
  assert.match(product, /data-media="S07"/);
  assert.doesNotMatch(product, /<video\b|<iframe\b|>Log in<|>Sign in</i);
});
