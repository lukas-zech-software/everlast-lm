import assert from "node:assert/strict";
import { test } from "node:test";
import { sitePath } from "../src/lib/paths.ts";
import { selectPublished } from "../src/lib/publication.ts";
import { resolveMedia } from "../src/lib/media-policy.ts";

test("D30: routes, anchors and assets use the project prefix", () => {
  assert.equal(sitePath("/everlast-lm/", ""), "/everlast-lm/");
  assert.equal(
    sitePath("/everlast-lm/", "engineering/ai/#scope"),
    "/everlast-lm/engineering/ai/#scope",
  );
  assert.equal(sitePath("/everlast-lm", "identity.svg"), "/everlast-lm/identity.svg");
  for (const escape of ["../app/", "%2e%2e/app/", "/app/", "//remote/", "https://remote/"]) {
    assert.throws(() => sitePath("/everlast-lm/", escape), /project-relative/);
  }
});

test("D30: selector requires an explicit publication flag and sorts by date", () => {
  const entry = (id, date, draft) => ({ id, data: { published: new Date(date), draft } });
  const entries = [
    entry("earlier", "2026-01-01", false),
    entry("draft", "2026-02-01", true),
    entry("missing-flag", "2026-03-01", undefined),
    entry("later", "2026-04-01", false),
  ];
  assert.deepEqual(
    selectPublished(entries).map(({ id }) => id),
    ["later", "earlier"],
  );
});

const still = {
  kind: "still",
  state: "pending",
  filename: "fixture.png",
  label: "Fixture",
  alt: "An approved capture",
  caption: "A caption",
};

test("D30: media remains useful when pending and requires a valid capture once ready", () => {
  assert.deepEqual(resolveMedia({ S01: still }, "S01", {}), { ...still, state: "pending" });
  const ready = { ...still, state: "ready", release: "v4.5", approved: true };
  const assets = { "fixture.png": { src: "/image", width: 1920, height: 1080, format: "png" } };
  assert.deepEqual(resolveMedia({ S01: ready }, "S01", assets).image, assets["fixture.png"]);
  assert.throws(() => resolveMedia({ S01: ready }, "S01", {}), /S01.*missing/);
  assert.throws(
    () => resolveMedia({ S01: { ...ready, approved: false } }, "S01", assets),
    /S01.*approval/,
  );
  assert.throws(
    () => resolveMedia({ S01: { ...ready, alt: "" } }, "S01", assets),
    /S01.*description/,
  );
  assert.throws(
    () =>
      resolveMedia({ S01: ready }, "S01", {
        "fixture.png": { src: "/empty", width: 0, height: 0, format: "png" },
      }),
    /S01.*dimensions/,
  );
  assert.throws(() => resolveMedia({ S01: still }, "S99", {}), /Unknown media/);
});
