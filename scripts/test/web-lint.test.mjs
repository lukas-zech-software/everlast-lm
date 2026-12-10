// FR-020 / FR-030 (specs/016 T011): only the typed API client may call fetch in the frontend, and .tsx views get
// the type-aware rule set (switch-exhaustiveness-check). The effective configuration is computed per path.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: new URL("../..", import.meta.url).pathname });

const severity = (entry) => (Array.isArray(entry) ? entry[0] : entry);
const isOn = (entry) => entry !== undefined && ![0, "off"].includes(severity(entry));

test("FR-020: fetch is a restricted global in frontend views", async () => {
  const config = await eslint.calculateConfigForFile("apps/web/src/features/home/home-page.tsx");
  const rule = config.rules["no-restricted-globals"];
  assert.ok(isOn(rule), "no-restricted-globals must be enabled for apps/web/src/features");
  const names = rule.slice(1).map((r) => (typeof r === "string" ? r : r.name));
  assert.ok(names.includes("fetch"), "fetch must be restricted");
});

test("FR-020: the typed API client may call fetch", async () => {
  const config = await eslint.calculateConfigForFile("apps/web/src/lib/api/client.ts");
  assert.ok(
    !isOn(config.rules["no-restricted-globals"]),
    "src/lib/api/** is the only fetch caller",
  );
});

test("FR-030: .tsx files get the type-aware rules incl. switch-exhaustiveness-check", async () => {
  const config = await eslint.calculateConfigForFile(
    "apps/web/src/features/sign-in/sign-in-screen.tsx",
  );
  assert.ok(isOn(config.rules["@typescript-eslint/switch-exhaustiveness-check"]));
  assert.ok(isOn(config.rules["@typescript-eslint/no-floating-promises"]));
});

test("FR-PL-03: generated table types are not linted (formatted at generation time)", async () => {
  assert.equal(await eslint.isPathIgnored("packages/db/src/generated/db.ts"), true);
});
