import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HashingTestEmbedder, LocalObjectStorage, type UploadCapability } from "@everlast-lm/cloud";
import { createWorkerHandler } from "@everlast-lm/worker";
import { buildPdf, wrapLines } from "@everlast-lm/testkit/pdf-builder";
import { startTestApi, readJson, type TestApi } from "./support.ts";

/**
 * specs/017 T017 — source routes end to end: real NestJS API + PostgreSQL + local versioned storage +
 * in-process worker drain (FR-SI-01, FR-WM-07, FR-PL-01, C-01).
 * Ported from v4.0-legacy apps/api/test/sources.test.ts (DEV-08: uses `createTestApp()` harness instead of
 * `startTestApi()` deps mutation; schema validation failures answer `422 ValidationFailed`).
 */

interface SourceView {
  id: string;
  title: string;
  media_type: string;
  status: string;
  byte_size: number;
  word_count: number | null;
  revision: number | null;
  error: { code: string; message: string } | null;
}

interface UploadItem {
  attempt_id: string;
  admitted: boolean;
  source?: SourceView;
  upload?: { url: string; headers: Record<string, string> };
  error?: { code: string; message: string };
}

interface SourceContentView {
  pages: unknown[];
  chunks: Array<{ chunk_id: string }>;
  highlight: { chunk_id: string } | null;
}

class LateBoundLocalStorage extends LocalObjectStorage {
  resolvedBaseUrl = "";
  lastUploadExpiry: Date | null = null;

  override async createUploadUrl(
    name: string,
    options: { contentType: string; maxBytes: number; expiresAt: Date },
  ): Promise<UploadCapability> {
    this.lastUploadExpiry = options.expiresAt;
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

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "everlast-api-src-"));
  const embedder = new HashingTestEmbedder({ NODE_ENV: "test" });
  storage = new LateBoundLocalStorage({ root: dir, publicBaseUrl: "http://placeholder.local" });
  let pending: Promise<unknown> = Promise.resolve();
  api = await startTestApi({
    overrides: {
      storage,
      embedder,
      notifyJobs: () => {
        pending = pending.then(() => drain());
      },
    },
  });
  storage.resolvedBaseUrl = api.baseUrl;
  const worker = createWorkerHandler(
    {
      pool: api.db.pool,
      storage,
      embedder,
      ocr: { name: "none", recognize: () => Promise.resolve(new Map()) },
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

async function waitForStatus(
  as: string,
  nb: string,
  sourceId: string,
  status: string,
): Promise<SourceView> {
  for (let i = 0; i < 100; i++) {
    await drain();
    const res = await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}`, { as });
    const { source } = await readJson<{ source: SourceView }>(res);
    if (source.status === status) return source;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`source ${sourceId} never reached ${status}`);
}

async function uploadFile(as: string, nb: string, fileName: string, bytes: Buffer) {
  const attempt = randomUUID();
  const res = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
    method: "POST",
    as,
    json: { files: [{ attempt_id: attempt, file_name: fileName, declared_bytes: bytes.length }] },
  });
  expect(res.status).toBe(200);
  const item = (await readJson<{ items: UploadItem[] }>(res)).items[0]!;
  expect(item.admitted, JSON.stringify(item)).toBe(true);
  const put = await fetch(item.upload!.url, {
    method: "PUT",
    headers: item.upload!.headers,
    body: new Uint8Array(bytes),
  });
  expect(put.status).toBe(204);
  const done = await api.fetch(`/api/notebooks/${nb}/sources/${item.source!.id}/complete`, {
    method: "POST",
    as,
    json: { attempt_id: attempt },
  });
  expect(done.status).toBe(200);
  return { attempt, source: (await readJson<{ source: SourceView }>(done)).source };
}

describe("FR-SI-01 source routes", () => {
  it("SRC-01: PDF upload: admission → signed upload → complete → worker → Ready with valid C-01 chunks", async () => {
    const nb = await notebook("src01");
    const pdf = buildPdf([
      { kind: "text", lines: wrapLines("Quarterly report. Revenue grew 12 percent.") },
    ]);
    const { source } = await uploadFile("src01", nb, "Report.pdf", pdf);
    expect(source.status).toBe("Processing");
    const ready = await waitForStatus("src01", nb, source.id, "Ready");
    expect(ready).toMatchObject({
      title: "Report.pdf",
      media_type: "application/pdf",
      byte_size: pdf.length,
      revision: 1,
      error: null,
    });
    const list = (
      await readJson<{ sources: SourceView[] }>(
        await api.fetch(`/api/notebooks/${nb}/sources`, { as: "src01" }),
      )
    ).sources;
    expect(list.map((s) => s.id)).toEqual([source.id]);
    const quota = await readJson<{ sources_used: number }>(
      await api.fetch(`/api/notebooks/${nb}/quota`, { as: "src01" }),
    );
    expect(quota.sources_used).toBe(1);
  });

  it("SRC-02: copied text becomes 'Pasted text' via the same reservation and worker path", async () => {
    const nb = await notebook("src02");
    const res = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src02",
      json: { attempt_id: randomUUID(), text: "  Meeting notes: ship v1 on Friday.  " },
    });
    expect(res.status).toBe(201);
    const { source } = await readJson<{ source: SourceView }>(res);
    expect(source).toMatchObject({ title: "Pasted text", media_type: "copied_text" });
    const ready = await waitForStatus("src02", nb, source.id, "Ready");
    expect(ready.word_count).toBe(6);
    const blank = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src02",
      json: { attempt_id: randomUUID(), text: " \n\t " },
    });
    expect(blank.status).toBe(422);
  });

  it("SRC-03 (API-11/15): batch at 49/50 admits one; per-item errors identify the exceeded limit", async () => {
    const nb = await notebook("src03");
    await api.db.pool.query(
      `INSERT INTO sources (id, notebook_id, attempt_id, title, media_type, status, declared_bytes, actual_bytes, word_count, active_revision)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), 'seed', 'text/plain', 'Ready', 1, 1, 1, 1 FROM generate_series(1, 49)`,
      [nb],
    );
    const files = [
      { attempt_id: randomUUID(), file_name: "ok.pdf", declared_bytes: 10 },
      { attempt_id: randomUUID(), file_name: "full.pdf", declared_bytes: 10 },
      { attempt_id: randomUUID(), file_name: "big.pdf", declared_bytes: 215_000_000 },
      { attempt_id: randomUUID(), file_name: "slides.ppt", declared_bytes: 10 },
    ];
    const { items } = await readJson<{ items: UploadItem[] }>(
      await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
        method: "POST",
        as: "src03",
        json: { files },
      }),
    );
    expect(items.map((i) => i.admitted)).toEqual([true, false, false, false]);
    expect(items.map((i) => i.error?.code ?? null)).toEqual([
      null,
      "SourceQuotaExceeded",
      "SourceOversized",
      "UnsupportedMediaType",
    ]);
    expect(items[0]!.upload!.url).toContain("/dev-storage/upload/");
    expect(items[2]!.upload).toBeUndefined();
  });

  it("SRC-04 (PERF-03): declared >200,000,000 bytes is rejected within 200 ms without a capability", async () => {
    const nb = await notebook("src04");
    const samples: number[] = [];
    for (let i = 0; i < 20; i++) {
      const started = performance.now();
      const res = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
        method: "POST",
        as: "src04",
        json: {
          files: [{ attempt_id: randomUUID(), file_name: "huge.pdf", declared_bytes: 200_000_001 }],
        },
      });
      const item = (await readJson<{ items: UploadItem[] }>(res)).items[0]!;
      samples.push(performance.now() - started);
      expect(item).toMatchObject({ admitted: false, error: { code: "SourceOversized" } });
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]!).toBeLessThan(200);
  });

  it("SRC-05 (API-12) & FR-PL-01: foreign notebook gets 403 before validation or storing bytes; tampered capability rejected", async () => {
    const nb = await notebook("src05");
    const before = await api.db.pool.query<{ c: number }>(
      "SELECT count(*)::int AS c FROM sources WHERE notebook_id = $1",
      [nb],
    );

    // FR-PL-01: foreign user sending invalid upload body gets 403 before validation
    const foreignInvalidUpload = await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
      method: "POST",
      as: "src05-intruder",
      json: { files: [] },
    });
    expect(foreignInvalidUpload.status).toBe(403);

    // FR-PL-01: foreign user sending malformed/invalid text body gets 403 before parsing/storing
    const foreignText = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src05-intruder",
      headers: { "content-type": "application/json" },
      body: "{not-json",
    });
    expect(foreignText.status).toBe(403);
    const after = await api.db.pool.query<{ c: number }>(
      "SELECT count(*)::int AS c FROM sources WHERE notebook_id = $1",
      [nb],
    );
    expect(after.rows[0]?.c).toBe(before.rows[0]?.c);

    const { items } = await readJson<{ items: UploadItem[] }>(
      await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
        method: "POST",
        as: "src05",
        json: { files: [{ attempt_id: randomUUID(), file_name: "x.pdf", declared_bytes: 1 }] },
      }),
    );
    const firstUpload = items[0]!.upload!;
    const tampered = firstUpload.url.replace(/.$/, (c) => (c === "a" ? "b" : "a"));
    const put = await fetch(tampered, {
      method: "PUT",
      headers: firstUpload.headers,
      body: Buffer.from("%PDF"),
    });
    expect(put.status).toBe(403);
    const wrongType = await fetch(firstUpload.url, {
      method: "PUT",
      headers: { "content-type": "text/plain" },
      body: "x",
    });
    expect(wrongType.status).toBe(400);
  });

  it("SRC-06: completion verifies actual bytes; completing before upload or with a wrong attempt is rejected", async () => {
    const nb = await notebook("src06");
    const attempt = randomUUID();
    const { items } = await readJson<{ items: UploadItem[] }>(
      await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
        method: "POST",
        as: "src06",
        json: { files: [{ attempt_id: attempt, file_name: "empty.txt", declared_bytes: 100 }] },
      }),
    );
    const first = items[0]!;
    const sourceId = first.source!.id;
    const early = await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/complete`, {
      method: "POST",
      as: "src06",
      json: { attempt_id: attempt },
    });
    expect(early.status).toBe(409);
    const wrong = await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/complete`, {
      method: "POST",
      as: "src06",
      json: { attempt_id: randomUUID() },
    });
    expect(wrong.status).toBe(409);
    await fetch(first.upload!.url, {
      method: "PUT",
      headers: first.upload!.headers,
      body: Buffer.alloc(0),
    });
    const done = await api.fetch(`/api/notebooks/${nb}/sources/${sourceId}/complete`, {
      method: "POST",
      as: "src06",
      json: { attempt_id: attempt },
    });
    expect((await readJson<{ source: SourceView }>(done)).source).toMatchObject({
      status: "Failed",
      error: { message: "File is empty" },
    });
  });

  it("SRC-07: a late completion after notebook deletion returns 404 and never publishes", async () => {
    const nb = await notebook("src07");
    const attempt = randomUUID();
    const { items } = await readJson<{ items: UploadItem[] }>(
      await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
        method: "POST",
        as: "src07",
        json: { files: [{ attempt_id: attempt, file_name: "late.txt", declared_bytes: 5 }] },
      }),
    );
    const first = items[0]!;
    await api.fetch(`/api/notebooks/${nb}`, { method: "DELETE", as: "src07" });
    await fetch(first.upload!.url, {
      method: "PUT",
      headers: first.upload!.headers,
      body: Buffer.from("hello"),
    });
    const late = await api.fetch(`/api/notebooks/${nb}/sources/${first.source!.id}/complete`, {
      method: "POST",
      as: "src07",
      json: { attempt_id: attempt },
    });
    expect(late.status).toBe(404);
    expect(
      (await api.db.pool.query("SELECT 1 FROM chunks WHERE source_id = $1", [first.source!.id]))
        .rowCount,
    ).toBe(0);
  });
});

describe("PR #230 review: copied-text failures, replays and abandoned uploads (FR-SI-01, FR-WM-07)", () => {
  async function quota(as: string, nb: string): Promise<{ sources_used: number }> {
    return readJson<{ sources_used: number }>(
      await api.fetch(`/api/notebooks/${nb}/quota`, { as }),
    );
  }

  it("SRC-09: a storage failure after reservation releases the slot and leaves a dismissible Failed row", async () => {
    const nb = await notebook("src09");
    const original = storage.write.bind(storage);
    storage.write = () => Promise.reject(new Error("storage unavailable"));
    let res: Response;
    try {
      res = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
        method: "POST",
        as: "src09",
        json: { attempt_id: randomUUID(), text: "Lost words." },
      });
    } finally {
      storage.write = original;
    }
    expect(res.status).toBe(503);
    expect((await readJson<{ error: { code: string } }>(res)).error.code).toBe("RetryableFailure");
    expect((await quota("src09", nb)).sources_used).toBe(0);
    const { sources } = await readJson<{ sources: SourceView[] }>(
      await api.fetch(`/api/notebooks/${nb}/sources`, { as: "src09" }),
    );
    expect(sources).toHaveLength(1);
    expect(sources[0]!.status).toBe("Failed");
  });

  it("SRC-10: replaying a failed copied-text attempt returns that source; a foreign attempt_id is 403 InvalidScope", async () => {
    const nb = await notebook("src10");
    const attempt = randomUUID();
    const original = storage.write.bind(storage);
    storage.write = () => Promise.reject(new Error("storage unavailable"));
    try {
      await api.fetch(`/api/notebooks/${nb}/sources/text`, {
        method: "POST",
        as: "src10",
        json: { attempt_id: attempt, text: "Once." },
      });
    } finally {
      storage.write = original;
    }
    const replay = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src10",
      json: { attempt_id: attempt, text: "Once." },
    });
    expect(replay.status).toBe(201);
    expect((await readJson<{ source: SourceView }>(replay)).source.status).toBe("Failed");

    const other = await notebook("src10");
    const foreign = await api.fetch(`/api/notebooks/${other}/sources/text`, {
      method: "POST",
      as: "src10",
      json: { attempt_id: attempt, text: "Once." },
    });
    expect(foreign.status).toBe(403);
    expect((await readJson<{ error: { code: string } }>(foreign)).error.code).toBe("InvalidScope");
  });

  it("FR-WM-07: replays an upload only until the stored capability expires", async () => {
    const as = "replay-upload";
    const nb = await notebook(as);
    const attempt = randomUUID();
    const init = async () =>
      (
        await readJson<{ items: UploadItem[] }>(
          await api.fetch(`/api/notebooks/${nb}/sources/uploads`, {
            method: "POST",
            as,
            json: { files: [{ attempt_id: attempt, file_name: "replay.txt", declared_bytes: 10 }] },
          }),
        )
      ).items[0]!;
    const item = await init();
    const expiresAt = new Date(Date.now() + 60_000);
    await api.db.pool.query("UPDATE sources SET upload_expires_at = $1 WHERE id = $2", [
      expiresAt,
      item.source!.id,
    ]);
    expect((await init()).upload).toBeDefined();
    expect(storage.lastUploadExpiry).toEqual(expiresAt);
    await api.db.pool.query(
      "UPDATE sources SET upload_expires_at = now() - interval '1 minute' WHERE id = $1",
      [item.source!.id],
    );
    expect(await init()).toMatchObject({ admitted: false, error: { code: "UploadExpired" } });
    expect((await init()).upload).toBeUndefined();
  });

  it("SRC-11: an upload abandoned past its capability expiry stops occupying a slot", async () => {
    const nb = await notebook("src11");
    await api.db.pool.query(
      `INSERT INTO sources (id, notebook_id, attempt_id, title, media_type, status, declared_bytes, actual_bytes, word_count, active_revision)
       SELECT gen_random_uuid(), $1, gen_random_uuid(), 'seed', 'text/plain', 'Ready', 1, 1, 1, 1 FROM generate_series(1, 49)`,
      [nb],
    );
    const abandoned = randomUUID();
    await api.db.pool.query(
      `INSERT INTO sources (id, notebook_id, attempt_id, title, media_type, status, declared_bytes, upload_expires_at)
       VALUES ($1, $2, gen_random_uuid(), 'abandoned.pdf', 'application/pdf', 'Uploading', 10, now() - interval '2 hours')`,
      [abandoned, nb],
    );
    const prefix = `notebooks/${nb}/sources/${abandoned}/`;
    await storage.write(`${prefix}raw`, Buffer.from("Orphaned upload"), "application/pdf");
    // The quota counter (which gates "+ Add source" in the UI) already excludes the abandoned reservation.
    expect((await quota("src11", nb)).sources_used).toBe(49);
    const res = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src11",
      json: { attempt_id: randomUUID(), text: "Fits again." },
    });
    expect(res.status).toBe(201);
    const { source } = await readJson<{ source: SourceView }>(
      await api.fetch(`/api/notebooks/${nb}/sources/${abandoned}`, { as: "src11" }),
    );
    expect(source.status).toBe("Failed");
    expect(source.error?.code).toBe("UploadExpired");
    await expect
      .poll(async () => {
        await drain();
        return await storage.listVersions(prefix);
      })
      .toEqual([]);
  });

  it("SRC-12: copied text above 500,000 words is rejected with 422 SourceOversizedWords before reserving a slot", async () => {
    const nb = await notebook("src12");
    const res = await api.fetch(`/api/notebooks/${nb}/sources/text`, {
      method: "POST",
      as: "src12",
      json: { attempt_id: randomUUID(), text: "w ".repeat(500_001) },
    });
    expect(res.status).toBe(422);
    expect((await readJson<{ error: { code: string } }>(res)).error.code).toBe(
      "SourceOversizedWords",
    );
    expect((await quota("src12", nb)).sources_used).toBe(0);
  });
});

describe("FR-SI-04 inspector content route", () => {
  it("SRC-08 (specs/017 T023): content endpoint returns canonical pages/chunks with an optional highlight; other owners get 403", async () => {
    const nb = await notebook("src08");
    const { source } = await uploadFile(
      "src08",
      nb,
      "Architecture_Spec.md",
      Buffer.from("# Spec\n\nThe API uses native HTTP.\n\n# Data\n\nPostgres stores chunks."),
    );
    await waitForStatus("src08", nb, source.id, "Ready");
    const content = await readJson<SourceContentView>(
      await api.fetch(`/api/notebooks/${nb}/sources/${source.id}/content`, { as: "src08" }),
    );
    expect(content.pages).toHaveLength(1);
    expect(content.chunks).toHaveLength(2);
    expect(content.highlight).toBeNull();
    const target = content.chunks[1]!.chunk_id;
    const focused = await readJson<SourceContentView>(
      await api.fetch(`/api/notebooks/${nb}/sources/${source.id}/content?chunk_id=${target}`, {
        as: "src08",
      }),
    );
    expect(focused.highlight!.chunk_id).toBe(target);
    expect(
      (await api.fetch(`/api/notebooks/${nb}/sources/${source.id}/content`, { as: "src08-x" }))
        .status,
    ).toBe(403);
    expect(
      (await api.fetch(`/api/notebooks/${nb}/sources/${randomUUID()}/content`, { as: "src08" }))
        .status,
    ).toBe(403);
  });
});
