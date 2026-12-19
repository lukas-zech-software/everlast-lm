import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const origin = "https://lukas-zech-software.github.io";
const base = "/everlast-lm/";
const attributes = ["href", "src", "poster"];

function* elements(node) {
  if (node.tagName) {
    yield [node.tagName, Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]))];
  }
  for (const child of node.childNodes ?? []) {
    yield* elements(child);
  }
}

function inspect(node) {
  const anchors = new Set();
  const links = [];
  let canonical;
  for (const [tag, attrs] of elements(node)) {
    if (attrs.id) {
      assert(!anchors.has(attrs.id), `Duplicate id ${attrs.id}`);
      anchors.add(attrs.id);
    }
    for (const name of attributes) {
      if (attrs[name]) {
        links.push(attrs[name]);
      }
    }
    if (tag === "img") {
      assert(Object.hasOwn(attrs, "alt"), "Image is missing an alt attribute");
    }
    for (const candidate of attrs.srcset?.split(",") ?? []) {
      links.push(candidate.trim().split(/\s+/, 1)[0]);
    }
    if (tag === "link" && attrs.rel === "canonical") {
      canonical = attrs.href;
    }
    if (attrs.property === "og:image" || attrs.property === "og:url") {
      links.push(attrs.content);
    }
  }
  return { anchors, links, canonical };
}

async function verifyLink(href, from, pages) {
  const url = new URL(href, origin + from);
  if (url.origin !== origin) {
    assert(["https:", "mailto:"].includes(url.protocol), `${from}: unexpected scheme in ${href}`);
    return;
  }
  assert(url.pathname.startsWith(base), `${from}: URL escapes ${base}: ${href}`);
  const target = decodeURIComponent(url.pathname.slice(base.length));
  assert(!target.split(/[\\/]/).includes(".."), `${from}: invalid target ${href}`);
  const path = target.endsWith("/") || target === "" ? `${target}index.html` : target;
  assert(
    (await stat(join(root, path)).catch(() => undefined))?.isFile(),
    `${from}: missing ${href}`,
  );
  const page = pages.get(url.pathname);
  if (url.hash && page) {
    assert(
      page.anchors.has(decodeURIComponent(url.hash.slice(1))),
      `${from}: missing anchor in ${href}`,
    );
  }
}

test("D30: rendered links, assets, anchors and canonicals resolve inside the Pages site", async () => {
  const files = await readdir(root, { recursive: true });
  const pages = new Map();
  for (const file of files.filter((name) => name.endsWith(".html"))) {
    const path = base + relative(root, join(root, file)).replace(/index\.html$/, "");
    pages.set(path, inspect(parse(await readFile(join(root, file), "utf8"))));
  }
  assert(pages.has(base));
  assert(pages.has(`${base}404.html`));
  for (const [path, { canonical, links }] of pages) {
    assert.equal(canonical, path.endsWith("404.html") ? undefined : origin + path);
    await Promise.all(links.map((href) => verifyLink(href, path, pages)));
  }
});
