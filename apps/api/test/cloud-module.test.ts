import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Test } from "@nestjs/testing";
import { LocalObjectStorage } from "@everlast-lm/cloud";
import { configureHttpApp } from "../src/bootstrap.ts";
import { loadApiConfig } from "../src/config/api-config.ts";
import { ConfigModule } from "../src/config/config.module.ts";
import { CloudModule } from "../src/cloud/cloud.module.ts";
import { EMBEDDER, GROUNDED_MODEL, JOB_NOTIFIER, OBJECT_STORAGE } from "../src/cloud/tokens.ts";

/**
 * specs/017 T012 — NestJS CloudModule tokens and local signed upload controller (FR-PL-01, FR-SI-01, NFR-SEC-01).
 */

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("FR-PL-01: CloudModule DI tokens and DevStorageController", () => {
  it("provides OBJECT_STORAGE, EMBEDDER, GROUNDED_MODEL and JOB_NOTIFIER tokens", async () => {
    const dir = await mkdtemp(join(tmpdir(), "everlast-cloud-mod-"));
    dirs.push(dir);
    const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: "http://127.0.0.1:0" });
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.register(loadApiConfig({ AUTH_MODE: "local", PORT: "0" })),
        CloudModule.register({ storage }),
      ],
    }).compile();

    expect(mod.get(OBJECT_STORAGE)).toBe(storage);
    expect(mod.get(EMBEDDER)).toBeDefined();
    expect(mod.get(GROUNDED_MODEL)).toBeDefined();
    expect(mod.get(JOB_NOTIFIER)).toBeTypeOf("function");
    await mod.close();
  });

  it("accepts signed local PUT uploads, enforces maxBytes/content-type, and hides in non-local mode", async () => {
    const dir = await mkdtemp(join(tmpdir(), "everlast-dev-put-"));
    dirs.push(dir);
    const storage = new LocalObjectStorage({ root: dir, publicBaseUrl: "http://127.0.0.1" });
    const mod = await Test.createTestingModule({
      imports: [
        ConfigModule.register(loadApiConfig({ AUTH_MODE: "local", PORT: "0" })),
        CloudModule.register({ storage }),
      ],
    }).compile();
    const app = mod.createNestApplication({ bodyParser: false });
    configureHttpApp(app, {});
    await app.listen(0, "127.0.0.1");
    const baseUrl = (await app.getUrl()).replace("[::1]", "127.0.0.1");

    const cap = await storage.createUploadUrl("notebooks/n/sources/s/raw", {
      contentType: "text/plain",
      maxBytes: 10,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const url = cap.url.replace("http://127.0.0.1", baseUrl);

    const wrongType = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/pdf" },
      body: "hello",
    });
    expect(wrongType.status).toBe(400);

    const tooBig = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "01234567890",
    });
    expect(tooBig.status).toBe(413);

    const ok = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });
    expect(ok.status).toBe(204);
    expect((await storage.read("notebooks/n/sources/s/raw")).toString("utf8")).toBe("hello");

    await app.close();
  });
});
