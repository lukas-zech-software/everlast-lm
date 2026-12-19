import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const html = (path) => readFile(new URL(`../dist/${path}index.html`, import.meta.url), "utf8");

test("D30/NFR-SEC-01: the published tour includes the approved media and accessible walkthrough", async () => {
  const home = await html("");
  const product = await html("product/");
  assert.match(home, /Private application · No public live demo/);
  assert.match(home, /data-media="S01"/);
  assert.match(product, /id="walkthrough"/);
  assert.match(product, /Thursday from 18:00 to 21:00/);
  assert.match(home, /Enlarge notebook workspace/);
  assert.match(home, /href="\/everlast-lm\/product\/#walkthrough"/);
  for (const id of ["S02", "S03", "S04", "S05", "S06", "S07"]) {
    assert.match(product, new RegExp(`data-media="${id}"[^>]*>\\s*<a[^>]*data-enlarge`));
  }
  assert.doesNotMatch(product, /<iframe\b|>Log in<|>Sign in</i);
  assert.match(product, /<video[^>]+controls[^>]+poster="\/everlast-lm\/[^"]+"/);
  assert.match(product, /<source[^>]+type="video\/mp4"/);
  assert.match(product, /<track[^>]+kind="captions"[^>]+srclang="en"/);
  assert.match(product, /<track[^>]+kind="descriptions"[^>]+srclang="en"/);
  assert.match(product, /Read the transcript/);
  assert.doesNotMatch(product, /<video[^>]+autoplay|Recording pending/);
});
