import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DOCX_MEDIA_TYPE,
  PPTX_MEDIA_TYPE,
  SourceDtoSchema,
  SourceImportAcceptedSchema,
  UNSUPPORTED_UPLOAD_MESSAGE,
} from "@everlast-lm/contracts";
import { HashingTestEmbedder, LocalObjectStorage } from "@everlast-lm/cloud";
import { createDelegatedConnection, revokeDelegatedConnection } from "@everlast-lm/db";
import { createWorkerHandler } from "@everlast-lm/worker";
import { createOfficeAdapter } from "@everlast-lm/worker/ingestion/office";
import { createDriveAdapter, type DriveApi } from "@everlast-lm/worker/ingestion/drive";
import { buildDocx } from "@everlast-lm/testkit/ooxml-builder";
import {
  docxFixture,
  driveSlidesExportFixture,
  pptxFixture,
} from "@everlast-lm/testkit/multimodal-fixtures";
import type { DriveOAuthClient } from "../src/testing/index.ts";
import { startTestApi, readJson, type TestApi } from "./support.ts";

/**
 * [019-multimodal-analytics] T010 — Ported from v4.0-legacy `apps/api/test/office-import.test.ts` (FR-SI-01/04/05,
 * FR-WM-07, C-01, D11, FR-PL-01, DEV-08). Uses the NestJS `createTestApp` harness and rebuilt first-party
 * start-ticket Drive OAuth flow (`authorize` → `start` → `callback`).
 */

interface OfficeSourceView {
  id: string;
  status: string;
  media_type: string;
  link_kind: string | null;
  title: string;
  error?: { message: string } | null;
}

interface UploadItemView {
  admitted: boolean;
  source: OfficeSourceView;
  upload: { url: string; headers: Record<string, string> };
  error?: { code: string; message: string };
}

interface ConnectionView {
  id: string;
  provider: string;
  account_label: string | null;
}

class LateBoundLocalStorage extends LocalObjectStorage {
  resolvedBaseUrl = "";

  override async createUploadUrl(
    name: string,
    options: { contentType: string; maxBytes: number; expiresAt: Date },
  ) {
    const cap = await super.createUploadUrl(name, options);
    return {
      ...cap,
      url: cap.url.replace("http://placeholder.local", this.resolvedBaseUrl),
    };
  }
}

let api: TestApi;
let dir: string;
let storage: LateBoundLocalStorage;
let drain: () => Promise<unknown>;
const drive: DriveApi = {
  getMetadata: (_t, id) =>
    Promise.resolve({
      id,
      name: "Steering deck",
      mimeType: "application/vnd.google-apps.presentation",
      version: "1",
      canDownload: true,
    }),
  exportFile: () => Promise.resolve(driveSlidesExportFixture()),
  downloadLongRunning: () => Promise.resolve(driveSlidesExportFixture()),
  downloadContent: () => Promise.resolve(driveSlidesExportFixture()),
};
let lastVerifier: string | null = null;
const broker: DriveOAuthClient = {
  authorizationUrl: (state, challenge) =>
    `https://accounts.example.test/o/oauth2/auth?state=${encodeURIComponent(state)}&code_challenge=${challenge}&code_challenge_method=S256`,
  exchangeAndStore: (_userId, code, verifier) => {
    if (code !== "good-code") return Promise.reject(new Error("bad code"));
    lastVerifier = verifier;
    return Promise.resolve({
      secretRef: `secret-for-${code}`,
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
      accountLabel: "owner@example.test",
    });
  },
  pickerConfig: null,
};

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "everlast-office-"));
  const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
  storage = new LateBoundLocalStorage({ root: dir, publicBaseUrl: "http://placeholder.local" });
  let pending: Promise<unknown> = Promise.resolve();
  api = await startTestApi({
    env: {
      CORS_ORIGIN: "https://app.example.test,https://custom.example.test",
      DRIVE_OAUTH_STATE_SECRET: "test-drive-oauth-secret-key-0123456789",
    },
    overrides: {
      storage,
      embedder,
      driveOAuthClient: broker,
      notifyJobs: () => void (pending = pending.then(() => drain())),
    },
  });
  storage.resolvedBaseUrl = api.baseUrl;
  const worker = createWorkerHandler(
    {
      pool: api.db.pool,
      storage,
      embedder,
      ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
      adapters: {
        office: createOfficeAdapter({}),
        drive: createDriveAdapter({
          api: drive,
          tokens: { accessToken: () => Promise.resolve("user-token") },
          office: {},
        }),
      },
      screener: { name: "clean", screen: () => Promise.resolve({ verdict: "clean" }) },
    },
    { NODE_ENV: "test" },
  );
  drain = () => worker.drain();
});

afterAll(async () => {
  await api.close();
  await rm(dir, { recursive: true, force: true });
});

async function notebook(as: string): Promise<string> {
  const res = await api.fetch("/api/notebooks", { method: "POST", as, json: {} });
  return (await readJson<{ notebook: { id: string } }>(res)).notebook.id;
}

async function userId(as: string): Promise<string> {
  const { rows } = await api.db.pool.query<{ id: string }>(
    "SELECT id FROM users WHERE subject = $1",
    [`local:${as}`],
  );
  return rows[0]!.id;
}

async function settle(as: string, nb: string, sourceId: string): Promise<OfficeSourceView> {
  for (let i = 0; i < 200; i++) {
    await drain();
    const { source } = await readJson<{ source: OfficeSourceView }>(
      await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}`, { as }),
    );
    if (source.status === "Ready" || source.status === "Failed") return source;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("source did not settle");
}

async function upload(as: string, nb: string, fileName: string, bytes: Buffer) {
  const attempt = randomUUID();
  const res = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
    method: "POST",
    as,
    json: { files: [{ attempt_id: attempt, file_name: fileName, declared_bytes: bytes.length }] },
  });
  expect(res.status).toBe(200);
  const item = (await readJson<{ items: UploadItemView[] }>(res)).items[0]!;
  expect(item.admitted, JSON.stringify(item)).toBe(true);
  expect(item.upload.headers["content-type"]).toBe(item.source.media_type);
  const put = await fetch(item.upload.url, {
    method: "PUT",
    headers: item.upload.headers,
    body: new Uint8Array(bytes),
  });
  expect(put.status).toBe(204);
  const done = await api.fetch(`/api/notebooks/${nb}/sources/${item.source.id}/complete`, {
    method: "POST",
    as,
    json: { attempt_id: attempt },
  });
  expect(done.status).toBe(200);
  return (await readJson<{ source: OfficeSourceView }>(done)).source;
}

describe("Office uploads (FR-SI-01, C-01)", () => {
  it("OFFICE-API-01: DOCX and PPTX keep the 200 {items}/{source} envelopes and become Ready with their media types", async () => {
    const as = "office-1";
    const nb = await notebook(as);
    const docx = await upload(as, nb, "Falcon.docx", docxFixture());
    const pptx = await upload(as, nb, "Falcon.pptx", pptxFixture());
    expect(SourceDtoSchema.parse(docx).status).toBe("Processing");
    const [d, p] = [await settle(as, nb, docx.id), await settle(as, nb, pptx.id)];
    expect(d).toMatchObject({ status: "Ready", media_type: DOCX_MEDIA_TYPE, link_kind: null });
    expect(p).toMatchObject({ status: "Ready", media_type: PPTX_MEDIA_TYPE });
    const content = await readJson<{ pages: Array<{ text: string }> }>(
      await api.fetch(`/api/notebooks/${nb}/sources/${pptx.id}/content`, { as }),
    );
    expect(content.pages.map((page) => page.text).join("\n")).toContain("Speaker notes:");
  });

  it("OFFICE-API-02: unsupported, macro-enabled and trusted-only types are rejected before any slot is reserved", async () => {
    const as = "office-2";
    const nb = await notebook(as);
    const res = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
      method: "POST",
      as,
      json: {
        files: ["deck.ppt", "macro.docm", "run.exe", "n.note_markdown"].map((file_name) => ({
          attempt_id: randomUUID(),
          file_name,
          declared_bytes: 5,
        })),
      },
    });
    const { items } = await readJson<{ items: UploadItemView[] }>(res);
    for (const item of items) {
      expect(item.error).toEqual({
        code: "UnsupportedMediaType",
        message: UNSUPPORTED_UPLOAD_MESSAGE,
      });
    }
    const quota = await readJson<{ sources_used: number }>(
      await api.fetch(`/api/notebooks/${nb}/quota`, { as }),
    );
    expect(quota.sources_used).toBe(0);
  });

  it("OFFICE-API-03: declared 200,000,000 bytes is admitted, 200,000,001 is rejected without a slot", async () => {
    const as = "office-3";
    const nb = await notebook(as);
    const res = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
      method: "POST",
      as,
      json: {
        files: [
          { attempt_id: randomUUID(), file_name: "max.pptx", declared_bytes: 200_000_000 },
          { attempt_id: randomUUID(), file_name: "over.pptx", declared_bytes: 200_000_001 },
        ],
      },
    });
    const [max, over] = (await readJson<{ items: UploadItemView[] }>(res)).items;
    expect(max!.admitted).toBe(true);
    expect(over).toMatchObject({ admitted: false, error: { code: "SourceOversized" } });
  });

  it("OFFICE-API-04: extracted words above 500,000 fail with the exact message and release the slot", async () => {
    const as = "office-4";
    const nb = await notebook(as);
    const words = Array.from({ length: 500_001 }, (_, i) => `w${i % 97}`).join(" ");
    const source = await upload(
      as,
      nb,
      "Huge.docx",
      buildDocx([{ kind: "paragraph", text: words }]),
    );
    const settled = await settle(as, nb, source.id);
    expect(settled).toMatchObject({
      status: "Failed",
      error: { message: "Exceeds 500,000 words limit" },
    });
    const quota = await readJson<{ sources_used: number }>(
      await api.fetch(`/api/notebooks/${nb}/quota`, { as }),
    );
    expect(quota.sources_used).toBe(0);
  });
});

describe("delegated Drive import (D11, FR-SI-01)", () => {
  it("OFFICE-API-05: POST /import (drive) answers 202 {source_id, operation_id, status} and becomes Ready", async () => {
    const as = "office-5";
    const nb = await notebook(as);
    const connection = await createDelegatedConnection(api.db.pool, {
      userId: await userId(as),
      secretRef: "ref",
      scopes: ["drive.readonly"],
    });
    const res = await api.fetch(`/api/notebooks/${nb}/sources/import`, {
      method: "POST",
      as,
      json: {
        attempt_id: randomUUID(),
        kind: "drive",
        external_document_id: "1SlidesFile",
        connection_id: connection.id,
      },
    });
    expect(res.status).toBe(202);
    const accepted = SourceImportAcceptedSchema.parse(await res.json());
    const op = await readJson<{ state: string }>(
      await api.fetch(
        `/api/notebooks/${nb}/sources/${accepted.source_id}/operations/${accepted.operation_id}`,
        { as },
      ),
    );
    expect(["Queued", "Running", "Succeeded"]).toContain(op.state);
    const ready = await settle(as, nb, accepted.source_id);
    expect(ready).toMatchObject({
      status: "Ready",
      link_kind: "drive",
      title: "Steering deck",
      media_type: PPTX_MEDIA_TYPE,
    });
    expect(JSON.stringify(ready)).not.toContain("ref");
  });

  it("OFFICE-API-06: another user's or a revoked connection is 403 and reserves nothing", async () => {
    const as = "office-6";
    const nb = await notebook(as);
    await api.fetch("/api/notebooks", { as: "office-6-other" });
    const foreign = await createDelegatedConnection(api.db.pool, {
      userId: await userId("office-6-other"),
      secretRef: "ref",
      scopes: [],
    });
    const own = await createDelegatedConnection(api.db.pool, {
      userId: await userId(as),
      secretRef: "ref",
      scopes: [],
    });
    await revokeDelegatedConnection(api.db.pool, await userId(as), own.id);
    for (const connection_id of [foreign.id, own.id]) {
      const res = await api.fetch(`/api/notebooks/${nb}/sources/import`, {
        method: "POST",
        as,
        json: {
          attempt_id: randomUUID(),
          kind: "drive",
          external_document_id: "x1",
          connection_id,
        },
      });
      expect(res.status).toBe(403);
    }
    expect(
      (
        await readJson<{ sources_used: number }>(
          await api.fetch(`/api/notebooks/${nb}/quota`, { as }),
        )
      ).sources_used,
    ).toBe(0);
  });

  it("OFFICE-API-07: first-party start-ticket OAuth binds browser nonce cookie, single-use state and PKCE", async () => {
    const as = "office-7";
    await api.fetch("/api/notebooks", { as });
    const authRes = await api.fetch("/api/connections/google-drive/authorize", {
      method: "POST",
      as,
      json: { return_to: "/notebook/office?drive=connected" },
    });
    expect(authRes.status).toBe(201);
    const { start_url, start_ticket } = await readJson<{ start_url: string; start_ticket: string }>(
      authRes,
    );
    const parsedStart = new URL(start_url);
    expect(parsedStart.pathname).toBe("/api/connections/google-drive/start");
    expect(parsedStart.search).toBe("");
    expect(start_ticket).toBeTruthy();
    expect((await fetch(start_url, { redirect: "manual" })).headers.get("set-cookie")).toBeNull();
    const start = (url: string, ticket: string, origin = "https://app.example.test") =>
      fetch(url, {
        method: "POST",
        redirect: "manual",
        headers: { origin, "x-forwarded-proto": "https" },
        body: new URLSearchParams({ ticket }),
      });
    expect((await start(start_url, start_ticket, "https://other.example.test")).status).toBe(401);
    const startRes = await start(start_url, start_ticket);
    expect(startRes.status).toBe(303);
    expect((await start(start_url, start_ticket)).status).toBe(401);

    const setCookie = startRes.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^everlast_oauth_nonce=[A-Za-z0-9_-]{32,};/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\/api\/connections\/google-drive/);
    expect(setCookie).toMatch(/; Secure$/);
    const cookie = setCookie.split(";")[0]!;
    const authUrl = new URL(startRes.headers.get("location")!);
    const state = authUrl.searchParams.get("state")!;
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    const challenge = authUrl.searchParams.get("code_challenge")!;

    const cb = (st: string, headers: Record<string, string> = {}) =>
      api.fetch(
        `/api/connections/google-drive/callback?code=good-code&state=${encodeURIComponent(st)}`,
        {
          redirect: "manual",
          headers,
        },
      );

    // Tampered state, missing cookie (CSRF / login confusion) and a foreign nonce cookie are all refused.
    expect((await cb(`${state}x`, { cookie })).status).toBe(400);
    expect((await cb(state)).status).toBe(400);
    expect(
      (
        await cb(state, {
          cookie: "everlast_oauth_nonce=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        })
      ).status,
    ).toBe(400);

    // Another user's state presented with this browser's cookie is refused as well.
    const otherAuth = await api.fetch("/api/connections/google-drive/authorize", {
      method: "POST",
      as: "office-7-attacker",
      json: {},
    });
    const other = await readJson<{ start_url: string; start_ticket: string }>(otherAuth);
    const otherStart = await start(other.start_url, other.start_ticket);
    const attackerState = new URL(otherStart.headers.get("location")!).searchParams.get("state")!;
    expect((await cb(attackerState, { cookie })).status).toBe(400);
    const otherCookie = otherStart.headers.get("set-cookie")!.split(";")[0]!;
    const callback = "/api/connections/google-drive/callback";
    const query = new URLSearchParams({ error: "access_denied", state: attackerState });
    const denied = await api.fetch(`${callback}?${query}`, {
      redirect: "manual",
      headers: { cookie: otherCookie },
    });
    expect(denied.status).toBe(302);
    expect(denied.headers.get("location")).toBe("https://app.example.test/?drive=cancelled");
    expect((await cb(attackerState, { cookie: otherCookie })).status).toBe(400);

    const duplicate = new URLSearchParams({ code: "fixture-code", state });
    duplicate.append("state", state);
    expect((await api.fetch(`${callback}?${duplicate}`, { headers: { cookie } })).status).toBe(400);

    const ok = await cb(state, { cookie, "x-forwarded-proto": "https" });
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toBe(
      "https://app.example.test/notebook/office?drive=connected",
    );
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(ok.headers.get("set-cookie")).toBe(
      "everlast_oauth_nonce=; HttpOnly; SameSite=Lax; Path=/api/connections/google-drive; Max-Age=0; Secure",
    );
    expect(lastVerifier && createHash("sha256").update(lastVerifier).digest("base64url")).toBe(
      challenge,
    );
    // Single use: the same state + cookie cannot be replayed.
    expect((await cb(state, { cookie })).status).toBe(400);

    // A second configured origin may start OAuth and receives the callback redirect back to itself.
    const customAuth = await api.fetch("/api/connections/google-drive/authorize", {
      method: "POST",
      as,
      json: { return_to: "/notebook/custom?drive=connected" },
    });
    const custom = await readJson<{ start_url: string; start_ticket: string }>(customAuth);
    const customStart = await start(
      custom.start_url,
      custom.start_ticket,
      "https://custom.example.test",
    );
    expect(customStart.status).toBe(303);
    const customState = new URL(customStart.headers.get("location")!).searchParams.get("state")!;
    const customCookie = customStart.headers.get("set-cookie")!.split(";")[0]!;
    const customCallback = await cb(customState, {
      cookie: customCookie,
      "x-forwarded-proto": "https",
    });
    expect(customCallback.status).toBe(302);
    expect(customCallback.headers.get("location")).toBe(
      "https://custom.example.test/notebook/custom?drive=connected",
    );

    const list = await readJson<{ connections: ConnectionView[] }>(
      await api.fetch("/api/connections/google-drive", { as }),
    );
    expect(list.connections).toHaveLength(2);
    expect(list.connections[0]).toMatchObject({
      provider: "google",
      account_label: "owner@example.test",
    });
    expect(JSON.stringify(list)).not.toContain("secret-for");
    expect(
      (
        await readJson<{ connections: ConnectionView[] }>(
          await api.fetch("/api/connections/google-drive", { as: "office-7-attacker" }),
        )
      ).connections,
    ).toEqual([]);

    for (const connection of list.connections) {
      const del = await api.fetch(`/api/connections/google-drive/${connection.id}`, {
        method: "DELETE",
        as,
      });
      expect(del.status).toBe(204);
    }
    expect(
      (
        await readJson<{ connections: ConnectionView[] }>(
          await api.fetch("/api/connections/google-drive", { as }),
        )
      ).connections,
    ).toEqual([]);
  });

  it("OFFICE-API-08 (T055, FR-002): the picker is offered only when configured and exposes public identifiers only", async () => {
    const as = "office-8";
    await api.fetch("/api/notebooks", { as });
    const off = await readJson<{ picker: Record<string, string> | null }>(
      await api.fetch("/api/connections/google-drive", { as }),
    );
    expect(off.picker).toBeNull();
    broker.pickerConfig = {
      developerKey: "public-browser-key",
      appId: "123456789",
      clientId: "client.apps.example.test",
    };
    const on = await readJson<{ picker: Record<string, string> | null }>(
      await api.fetch("/api/connections/google-drive", { as }),
    );
    expect(on.picker).toEqual({
      developer_key: "public-browser-key",
      app_id: "123456789",
      client_id: "client.apps.example.test",
      scope: "https://www.googleapis.com/auth/drive.file",
    });
    expect(JSON.stringify(on)).not.toMatch(/secret|refresh|secret_ref/i);
    expect((await api.fetch("/api/connections/google-drive")).status).toBe(401);
    broker.pickerConfig = null;
  });
});
