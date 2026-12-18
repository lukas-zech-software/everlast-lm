import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { classifyGoogleRequest } from "../src/gcp-services.ts";

/**
 * [021-observability-telemetry] T039 — every Google endpoint the code calls has a classifier row (SC-004, FR-012,
 * edge case "New Google host"). Scans `apps/<app>/src` and `packages/<package>/src` (not `apps/web`, `packages/evals`
 * or tests) for `https://…googleapis.com…` URLs; template parts (`${…}`) are filled with a sample value.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const EXCLUDED = new Set(["apps/web", "packages/evals"]);
const URL_IN_CODE = /https:\/\/([a-z0-9.${}_-]*googleapis\.com)([A-Za-z0-9_./:${}?=&@-]*)/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "node_modules" || name === "generated" ? [] : sourceFiles(path);
    return /\.(?:ts|mjs)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

function scannedRoots(): string[] {
  return ["apps", "packages"].flatMap((group) =>
    readdirSync(join(ROOT, group))
      .map((name) => `${group}/${name}`)
      .filter((root) => !EXCLUDED.has(root))
      .map((root) => join(ROOT, root, "src"))
      .filter((src) => {
        try {
          return statSync(src).isDirectory();
        } catch {
          return false;
        }
      }),
  );
}

const fill = (template: string) => template.replaceAll(/\$\{[^}]*\}/g, "europe-west4");

describe("Google host coverage (SC-004)", () => {
  it("finds the Google endpoints in the code", () => {
    const found = scannedRoots()
      .flatMap(sourceFiles)
      .flatMap((file) => [...readFileSync(file, "utf8").matchAll(URL_IN_CODE)]);
    expect(found.length).toBeGreaterThanOrEqual(10);
  });

  it("classifies every Google endpoint in the code to a known service (never `other`)", () => {
    const unclassified: string[] = [];
    for (const file of scannedRoots().flatMap(sourceFiles)) {
      for (const [, host, path] of readFileSync(file, "utf8").matchAll(URL_IN_CODE)) {
        if ((path ?? "").startsWith("/auth/")) continue; // OAuth scope names, not endpoints
        const result = classifyGoogleRequest({
          host: fill(host!),
          path: fill(path ?? "/"),
          method: "POST",
        });
        if (!result || result.service === "other") {
          unclassified.push(`${relative(ROOT, file)}: https://${host}${path}`);
        }
      }
    }
    expect(unclassified).toEqual([]);
  });
});
