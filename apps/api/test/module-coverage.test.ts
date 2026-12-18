import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * specs/016 T048 — every NestJS module of the backend is compiled by `Test.createTestingModule`, `createApp` or
 * `createTestApp` in at least one test (SC-004, FR-002): a module class must appear in a test or be imported by
 * `AppModule`, whose full graph `createApp` compiles in lifecycle.test.ts.
 */

const API = fileURLToPath(new URL("..", import.meta.url));

function filesUnder(dir: string, suffix: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(suffix))
    .map((file) => join(dir, file));
}

describe("SC-004: module coverage", () => {
  it("covers every *.module.ts class", () => {
    const modules = filesUnder(join(API, "src"), ".module.ts").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/export class (\w+Module)\b/g)].map((m) => ({
        name: m[1] ?? "",
        file: relative(API, file),
      })),
    );
    expect(modules.length).toBeGreaterThan(0);
    const appModule = readFileSync(join(API, "src/app.module.ts"), "utf8");
    const testing = readFileSync(join(API, "src/testing/index.ts"), "utf8");
    const tests = filesUnder(join(API, "test"), ".test.ts")
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const appCompiled = /\bcreate(Test)?App\(/.test(tests);
    const uncovered = modules.filter(({ name }) => {
      const inAppGraph = name === "AppModule" || new RegExp(`\\b${name}\\b`).test(appModule);
      const inHarness = new RegExp(`\\b${name}\\b`).test(testing);
      const inTest = new RegExp(`\\b${name}\\b`).test(tests);
      return !(inTest || ((inAppGraph || inHarness) && appCompiled));
    });
    expect(uncovered).toEqual([]);
    const names = new Set(modules.map((m) => m.name));
    expect(names.has("CloudModule")).toBe(true);
    expect(names.has("SourcesModule")).toBe(true);
    expect(names.has("ChatModule")).toBe(true);
    expect(names.has("ConnectionsModule")).toBe(true);
    expect(names.has("MediaModule")).toBe(true);
  });
});
