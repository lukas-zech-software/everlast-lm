import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const html = (path) => readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");

test("D30/NFR-SEC-01: the tour stays readable with pending or approved media", async () => {
  const home = await html("");
  const product = await html("product/");
  assert.match(home, /Private application · No public live demo/);
  assert.match(home, /data-media="S01"/);
  assert.match(product, /id="walkthrough"/);
  assert.match(product, /Thursday from 18:00 to 21:00/);
  assert.match(product, /data-media="S07"/);
  assert.doesNotMatch(product, /<iframe\b|>Log in<|>Sign in</i);
  if (/<video\b/.test(product)) {
    assert.match(product, /<track[^>]+kind="captions"[^>]+srclang="en"/);
    assert.match(product, /Read the transcript/);
    assert.doesNotMatch(product, /<video[^>]+autoplay/);
  } else {
    assert.match(product, /Recording pending/);
    assert.match(product, /Read the tour below/);
  }
});
