import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const site = fileURLToPath(new URL("../", import.meta.url));

function build(cwd) {
  return spawnSync(process.execPath, [join(site, "node_modules/astro/bin/astro.mjs"), "build"], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
    timeout: 45_000,
  });
}

test("D30: a fixture build renders approved media and published entries and excludes all drafts", async () => {
  const root = await mkdtemp(join(tmpdir(), "everlast-portfolio-"));
  await using _cleanup = {
    [Symbol.asyncDispose]: async () => {
      const { rm } = await import("node:fs/promises");
      await rm(root, { recursive: true, force: true });
    },
  };
  await Promise.all(
    ["src", "public", "astro.config.mjs", "tsconfig.json", "package.json"].map((path) =>
      cp(join(site, path), join(root, path), { recursive: true }),
    ),
  );
  await symlink(join(site, "node_modules"), join(root, "node_modules"), "dir");
  await cp(join(site, "test/fixtures"), join(root, "src/content/journal"), { recursive: true });

  const registry = join(root, "src/data/media.ts");
  const source = await readFile(registry, "utf8");
  await writeFile(
    registry,
    source.replace(
      'state: "pending",',
      'state: filename === "workspace.png" ? "ready" : "pending", approved: true, release: "FIXTURE",',
    ),
  );
  const empty = build(root);
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr + empty.stdout, /S01: missing ready asset workspace\.png/);

  await sharp({ create: { width: 720, height: 405, channels: 3, background: "#395633" } })
    .png()
    .toFile(join(root, "src/assets/tour/workspace.png"));
  const result = build(root);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const dist = join(root, "dist");
  const html = await readFile(join(dist, "journal/published-note/index.html"), "utf8");
  assert.match(html, /\/everlast-lm\/journal\/published-note\//);
  assert.match(html, /article:published_time/);
  assert.match(html, /Added a publication fixture/);

  const index = await readFile(join(dist, "journal/index.html"), "utf8");
  assert.match(index, /Published fixture/);
  const files = await readdir(dist, { recursive: true });
  assert(!files.some((path) => path.startsWith("journal/draft-only")));
  for (const file of files.filter((path) => path.endsWith(".html"))) {
    assert.doesNotMatch(await readFile(join(dist, file), "utf8"), /marker x6pg4/);
  }

  const home = await readFile(join(dist, "index.html"), "utf8");
  assert.match(home, /Enlarge notebook workspace/);
  assert.match(home, /<img[^>]+alt="The library notebook/);
  assert.match(home, /srcset="[^"]+\.webp/);
});
