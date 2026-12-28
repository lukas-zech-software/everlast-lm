import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
    [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
  };
  await Promise.all(
    ["src", "public", "spec", "astro.config.mjs", "tsconfig.json", "package.json"].map((path) =>
      cp(join(site, path), join(root, path), { recursive: true }),
    ),
  );
  await symlink(join(site, "node_modules"), join(root, "node_modules"), "dir");
  const journal = join(root, "src/content/journal");
  const tour = join(root, "src/assets/tour");
  await Promise.all([journal, tour].map((path) => rm(path, { recursive: true, force: true })));
  await cp(join(site, "test/fixtures"), journal, { recursive: true });
  await mkdir(tour, { recursive: true });

  await writeFile(
    join(root, "src/data/media.ts"),
    `
const fixture = {
  kind: "still",
  state: "pending",
  filename: "fixture.png",
  label: "Fixture capture",
  aspect: "16 / 9",
  caption: "Temporary media for build verification.",
  alt: "Solid green test image",
};
export const media = {
  ...Object.fromEntries(["S01", "S03", "S04", "S05", "S06", "S07", "S08"].map((id) => [id, fixture])),
  S02: { ...fixture, state: "ready", approved: true, release: "FIXTURE" },
  V01: { kind: "video", state: "pending", poster: "S02", caption: "Fixture walkthrough" },
};
  `,
  );
  const empty = build(root);
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr + empty.stdout, /S02: missing ready asset fixture\.png/);

  await sharp({ create: { width: 720, height: 405, channels: 3, background: "#395633" } })
    .png()
    .toFile(join(tour, "fixture.png"));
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

  const product = await readFile(join(dist, "product/index.html"), "utf8");
  assert.match(product, /Enlarge fixture capture/);
  assert.match(product, /<img[^>]+alt="Solid green test image/);
  assert.match(product, /srcset="[^"]+\.webp/);
});
