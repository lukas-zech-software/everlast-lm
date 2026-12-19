import "reflect-metadata";
import { Controller, Get, Module } from "@nestjs/common";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureHttpApp } from "../src/bootstrap.ts";

/**
 * FR-005 / FR-PL-02: CORS allows every explicitly configured frontend origin and rejects unconfigured origins.
 */

@Controller("auth")
class ProbeAuthController {
  @Get("config")
  config(): { method: { kind: "local" } } {
    return { method: { kind: "local" } };
  }
}

@Module({ controllers: [ProbeAuthController] })
class ProbeCorsModule {}

let app: INestApplication;
let base: string;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [ProbeCorsModule] }).compile();
  app = moduleRef.createNestApplication({ bodyParser: false, logger: false });
  configureHttpApp(app, {
    corsOrigin: ["https://default.example.test", "https://custom.example.test"],
  });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});

afterAll(async () => {
  await app.close();
});

describe("FR-005 / FR-PL-02: multiple CORS origins", () => {
  it("echoes Access-Control-Allow-Origin for each configured origin and omits it otherwise", async () => {
    for (const origin of ["https://default.example.test", "https://custom.example.test"]) {
      const res = await fetch(`${base}/auth/config`, { headers: { origin } });
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
    }
    const denied = await fetch(`${base}/auth/config`, {
      headers: { origin: "https://unlisted.example.test" },
    });
    expect(denied.status).toBe(200);
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });
});
